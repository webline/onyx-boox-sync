/*
 * Onyx Boox Sync — Obsidian plugin entry point.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import {
	App,
	Notice,
	Platform,
	Plugin,
	PluginSettingTab,
	Setting,
	SettingDefinitionItem,
	TFile,
} from "obsidian";
import { BooxSyncSettings, DEFAULT_SETTINGS, watchFolders } from "./settings";
import { ImportResult, importRawWithNotice } from "./importer/import";
import { importBooxPdfWithNotice, retranscribeActiveNote } from "./importer/import-pdf";
// Type-only: the watcher pulls in Node's fs, which Obsidian mobile does not have, so
// the module itself is loaded on demand (desktop only) — see loadWatcherModule().
import type { FolderWatcher, NodeApis } from "./watcher/folder-watcher";
import { pdf2macmdApi } from "./transcribe/transcribe-handwriting";
import { exportNoteToEpub, noteOutline, noteTitle } from "./export/note-to-epub";
import { EpubExportModal } from "./export/export-modal";
import { StaleOutlineError } from "./export/outline";
import { t, setLanguage } from "./i18n";
import { LOGO_DATA_URI } from "./logo";

/**
 * External folders need Node's fs: desktop app only. `isMobile` is checked as well
 * because Obsidian's mobile emulation keeps `isDesktopApp` true while stubbing fs.
 */
const canWatchFolders = (): boolean => Platform.isDesktopApp && !Platform.isMobile;

type WatcherModule = typeof import("./watcher/folder-watcher") & { node: NodeApis };

/** Load the fs-based watcher module; null on mobile, where Node's fs does not exist. */
async function loadWatcherModule(): Promise<WatcherModule | null> {
	if (!canWatchFolders()) return null;
	const mod = await import("./watcher/folder-watcher");
	const node = mod.loadNodeApis();
	return node && { ...mod, node };
}

export default class OnyxBooxSyncPlugin extends Plugin {
	settings!: BooxSyncSettings;
	private watchers: FolderWatcher[] = [];

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addRibbonIcon("book-open", t("ribbon.scan"), () => {
			void this.scanWatchFolder();
		});

		this.addCommand({
			id: "scan-watch-folder",
			name: t("cmd.scanNow"),
			callback: () => void this.scanWatchFolder(),
		});

		this.addCommand({
			id: "import-active-file",
			name: t("cmd.importActive"),
			checkCallback: (checking: boolean) => {
				const file = this.app.workspace.getActiveFile();
				if (!file) return false;
				if (!checking) void this.importFile(file);
				return true;
			},
		});

		// Re-run transcription on the open note in place — e.g. the first attempt
		// fell back to the OCR draft because the model was unreachable.
		this.addCommand({
			id: "retranscribe-active-note",
			name: t("cmd.retranscribe"),
			checkCallback: (checking: boolean) => {
				const file = this.app.workspace.getActiveFile();
				if (!file || file.extension.toLowerCase() !== "md") return false;
				if (!checking) void this.retranscribeActive(file);
				return true;
			},
		});

		this.addCommand({
			id: "export-active-note-epub",
			name: t("cmd.exportEpub"),
			checkCallback: (checking: boolean) => {
				const file = this.app.workspace.getActiveFile();
				if (!file || file.extension.toLowerCase() !== "md") return false;
				if (!checking) void this.exportEpub(file);
				return true;
			},
		});

		// Right-click any file → import it as a Boox export; markdown notes also
		// get re-transcribe and ePub export actions.
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				if (!(file instanceof TFile)) return;
				menu.addItem((item) =>
					item
						.setTitle(t("menu.import"))
						.setIcon("book-open")
						.onClick(() => void this.importFile(file))
				);
				if (file.extension.toLowerCase() === "md") {
					menu.addItem((item) =>
						item
							.setTitle(t("menu.retranscribe"))
							.setIcon("refresh-cw")
							.onClick(() => void this.retranscribeActive(file))
					);
					menu.addItem((item) =>
						item
							.setTitle(t("menu.exportEpub"))
							.setIcon("book-down")
							.onClick(() => void this.exportEpub(file))
					);
				}
			})
		);

		// Auto-import when a matching file lands in the watched vault subfolder.
		this.registerEvent(
			this.app.vault.on("create", (file) => {
				if (!this.settings.autoImport) return;
				if (!(file instanceof TFile)) return;
				if (!this.isInVaultWatchFolder(file)) return;
				void this.importFile(file, true);
			})
		);

		this.addSettingTab(new BooxSyncSettingTab(this.app, this));

		// Start the external folder watcher after the workspace is ready, so an
		// initial scan doesn't race Obsidian's own start-up file indexing.
		this.app.workspace.onLayoutReady(() => void this.startWatcher());
	}

	onunload(): void {
		this.stopWatchers();
	}

	private stopWatchers(): void {
		for (const w of this.watchers) w.stop();
		this.watchers = [];
	}

	private isInVaultWatchFolder(file: TFile): boolean {
		const folder = this.settings.watchVaultSubfolder.replace(/^\/+|\/+$/g, "");
		if (!folder) return false;
		if (!this.settings.watchedExtensions.includes(file.extension)) return false;
		return file.path === `${folder}/${file.name}` || file.path.startsWith(`${folder}/`);
	}

	private persistHashes = async (): Promise<void> => {
		await this.saveSettings();
	};

	/**
	 * Import a vault file. `quietIfAlreadyImported` is true for the automatic
	 * vault-subfolder path and false for the manual command / file menu.
	 */
	async importFile(file: TFile, quietIfAlreadyImported = false): Promise<void> {
		if (file.extension.toLowerCase() === "pdf") {
			const bytes = new Uint8Array(await this.app.vault.readBinary(file));
			await importBooxPdfWithNotice(
				this.app,
				this.settings,
				bytes,
				file.name,
				this.persistHashes,
				this.manifest.dir,
				quietIfAlreadyImported
			);
			return;
		}
		const raw = await this.app.vault.cachedRead(file);
		await importRawWithNotice(this.app, this.settings, raw, file.name, this.persistHashes, quietIfAlreadyImported);
	}

	async retranscribeActive(file: TFile): Promise<void> {
		const count = await retranscribeActiveNote(this.app, this.settings, file);
		if (count === 0) {
			new Notice(t("notice.retxNoBlocks"));
			return;
		}
		new Notice(t("notice.retxStarted", { count }));
	}

	/** Export a note as an ePub; the external copy is desktop-only and best effort. */
	async exportEpub(file: TFile): Promise<void> {
		let title: string | undefined;
		if (this.settings.epubShowDialog) {
			try {
				const choice = await this.askForEpubOptions(file);
				if (!choice) return;
				title = choice.title;
			} catch (e) {
				new Notice(this.epubErrorText(e));
				return;
			}
		}
		new Notice(t("notice.epubExporting", { name: file.basename }));
		const mod = await loadWatcherModule();
		let externalError: string | null = null;
		const writeExternal = mod
			? async (folder: string, name: string, data: Uint8Array): Promise<string> => {
					try {
						return await mod.writeExternalFile(mod.node, folder, name, data);
					} catch (e) {
						// The vault copy already exists, so this must not fail the export.
						externalError = e instanceof Error ? e.message : String(e);
						return "";
					}
				}
			: undefined;
		try {
			const result = await exportNoteToEpub(this.app, this.settings, file, { title, writeExternal });
			if (externalError) new Notice(t("notice.epubExternalFailed", { error: externalError }));
			else if (result.externalPath)
				new Notice(t("notice.epubDoneExternal", { path: result.vaultPath, external: result.externalPath }));
			else new Notice(t("notice.epubDone", { path: result.vaultPath }));
			if (result.skippedImages > 0) new Notice(t("notice.epubSkippedImages", { count: result.skippedImages }));
		} catch (e) {
			console.error("Booxidian: ePub export failed", e);
			new Notice(this.epubErrorText(e));
		}
	}

	private epubErrorText(e: unknown): string {
		if (e instanceof StaleOutlineError) return t("notice.epubStale");
		return t("notice.epubFailed", { error: e instanceof Error ? e.message : String(e) });
	}

	/** Show the export dialog and remember its answers for the next export. */
	private async askForEpubOptions(file: TFile): Promise<{ title: string } | null> {
		const s = this.settings;
		const choice = await new EpubExportModal(this.app, await noteOutline(this.app, file), {
			title: noteTitle(this.app, file),
			toc: s.epubToc,
			sectionPages: s.epubSectionPages,
			stackWideTables: s.epubStackWideTables,
			excluded: s.epubExcludedSections[file.path] ?? [],
		}).ask();
		if (!choice) return null;
		s.epubToc = choice.toc;
		s.epubSectionPages = choice.sectionPages;
		s.epubStackWideTables = choice.stackWideTables;
		// A fresh object: the default one is shared with DEFAULT_SETTINGS.
		const { [file.path]: _previous, ...others } = s.epubExcludedSections;
		s.epubExcludedSections = choice.excluded.length ? { ...others, [file.path]: choice.excluded } : others;
		await this.saveSettings();
		return { title: choice.title };
	}

	/**
	 * Route a raw file from an external watch folder by type. Always an automatic
	 * path, so a file that is already in the vault is skipped without a notice.
	 * With archiving on, a file that is now in the vault leaves the watch folder.
	 */
	private async importBuffer(watcher: FolderWatcher, filePath: string, content: Uint8Array): Promise<ImportResult> {
		const name = filePath.split("/").pop() ?? filePath;
		const result = name.toLowerCase().endsWith(".pdf")
			? await importBooxPdfWithNotice(
					this.app,
					this.settings,
					new Uint8Array(content),
					name,
					this.persistHashes,
					this.manifest.dir,
					true
				)
			: await importRawWithNotice(
					this.app,
					this.settings,
					new TextDecoder().decode(content),
					name,
					this.persistHashes,
					true
				);

		const inVault =
			!result.skipped || !!result.merged || result.code === "alreadyImported" || result.code === "nothingNew";
		if (this.settings.archiveAfterImport && inVault) {
			try {
				await watcher.archive(filePath, this.settings.archiveSubfolder);
			} catch (e) {
				console.error(`Boox: could not archive ${filePath}`, e);
			}
		}
		return result;
	}

	async startWatcher(): Promise<void> {
		this.stopWatchers();

		const folders = watchFolders(this.settings);
		if (folders.length === 0) return;
		const mod = await loadWatcherModule();
		if (!mod) return;

		for (const folder of folders) {
			const watcher: FolderWatcher = new mod.FolderWatcher(
				mod.node,
				folder,
				this.settings.watchedExtensions,
				async (filePath, content) => {
					if (!this.settings.autoImport) return;
					await this.importBuffer(watcher, filePath, content);
				}
			);
			const started = watcher.start();
			if (!started.ok) {
				new Notice(t("notice.watchInactive", { error: `${folder}: ${started.error ?? ""}` }));
				continue;
			}
			// Polling fallback for deliveries fs.watch misses (e.g. Syncthing).
			watcher.startPolling(Math.max(0, this.settings.pollIntervalSeconds) * 1000);
			this.watchers.push(watcher);
		}
	}

	/** Manual scan of every watch folder, closed by one summary instead of a notice per file. */
	async scanWatchFolder(): Promise<void> {
		const folders = watchFolders(this.settings);
		const mod = await loadWatcherModule();
		if (folders.length === 0 || !mod) {
			new Notice(t("notice.noWatchFolder"));
			return;
		}
		if (this.watchers.length === 0) await this.startWatcher();

		new Notice(t("notice.scanning"));
		const tally = { imported: 0, known: 0, other: 0 };
		for (const folder of folders) {
			const scanner: FolderWatcher = new mod.FolderWatcher(
				mod.node,
				folder,
				this.settings.watchedExtensions,
				async (filePath, content) => {
					const r = await this.importBuffer(scanner, filePath, content);
					if (!r.skipped) tally.imported++;
					else if (r.code === "alreadyImported" || r.code === "nothingNew") tally.known++;
					else tally.other++;
				}
			);
			await scanner.scanExisting();
		}
		new Notice(t("notice.scanDone", tally));
	}

	async loadSettings(): Promise<void> {
		const saved = (await this.loadData()) as Partial<BooxSyncSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
		setLanguage(this.settings.language);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}

class BooxSyncSettingTab extends PluginSettingTab {
	/** Collapsed by default; a session-only toggle (never persisted). */
	private showAdvancedTx = false;

	constructor(app: App, private readonly plugin: OnyxBooxSyncPlugin) {
		super(app, plugin);
	}

	/**
	 * Declarative settings (Obsidian 1.13+). Returning a non-empty array makes the
	 * host render the tab and index every row for settings search; display() is not
	 * called. Custom chrome (branding, password masking, the live Apple-Vision
	 * status, the support link) rides in via `render` rows.
	 */
	getSettingDefinitions(): SettingDefinitionItem[] {
		const s = this.plugin.settings;
		const whenProvider = (p: BooxSyncSettings["transcriptionProvider"]) => () =>
			s.transcriptionProvider === p;
		// External folders need Node's fs — desktop only.
		const desktop = canWatchFolders;

		const providerOptions: Record<string, string> = {
			anthropic: t("set.provider.anthropic"),
			openai: t("set.provider.openai"),
			local: t("set.provider.local"),
		};
		// Apple Vision only when the PDF2MACMD plugin is present (macOS). Keep the option
		// if it was previously selected, so the choice isn't silently lost when that
		// plugin is temporarily disabled.
		if (pdf2macmdApi(this.app) || s.transcriptionProvider === "apple-vision") {
			providerOptions["apple-vision"] = t("set.provider.appleVision");
		}

		return [
			{ name: "Booxidian", searchable: false, render: (setting) => this.renderHeader(setting) },

			{ name: t("set.language.name"), desc: t("set.language.desc"),
				control: { type: "dropdown", key: "language",
					options: { auto: t("set.language.auto"), de: "Deutsch", en: "English" } } },
			{ name: t("set.watchFolder.name"), desc: t("set.watchFolder.desc"), visible: desktop,
				control: { type: "textarea", key: "watchFolderPath", rows: 2, placeholder: "/Users/you/BooxDrop" } },
			{ name: t("set.archive.name"), desc: t("set.archive.desc"), visible: desktop,
				control: { type: "toggle", key: "archiveAfterImport" } },
			{ name: t("set.archiveFolder.name"), desc: t("set.archiveFolder.desc"),
				visible: () => canWatchFolders() && s.archiveAfterImport,
				control: { type: "text", key: "archiveSubfolder", placeholder: "imported" } },
			{ name: t("set.vaultSubfolder.name"), desc: t("set.vaultSubfolder.desc"),
				control: { type: "text", key: "watchVaultSubfolder", placeholder: "Inbox/Boox" } },
			{ name: t("set.autoImport.name"), desc: t("set.autoImport.desc"),
				control: { type: "toggle", key: "autoImport" } },
			{ name: t("set.pollInterval.name"), desc: t("set.pollInterval.desc"), visible: desktop,
				control: { type: "number", key: "pollIntervalSeconds", min: 0, placeholder: "60" } },
			{ name: t("set.importFolder.name"), desc: t("set.importFolder.desc"),
				control: { type: "text", key: "importFolder", placeholder: "Boox" } },
			{ name: t("set.pdfFolder.name"), desc: t("set.pdfFolder.desc"),
				control: { type: "text", key: "pdfAttachmentFolder", placeholder: "Anhänge/Boox" } },
			{ name: t("set.plainText.name"), desc: t("set.plainText.desc"),
				control: { type: "toggle", key: "importPlainTextNotes" } },
			{ name: t("set.oneNote.name"), desc: t("set.oneNote.desc"),
				control: { type: "toggle", key: "oneNotePerBook" } },
			{ name: t("set.merge.name"), desc: t("set.merge.desc"), visible: () => s.oneNotePerBook,
				control: { type: "toggle", key: "mergeIntoExistingNote" } },
			{ name: t("set.dataview.name"), desc: t("set.dataview.desc"),
				control: { type: "toggle", key: "dataviewFields" } },
			{ name: t("set.extraFm.name"), desc: t("set.extraFm.desc"),
				control: { type: "textarea", key: "extraFrontmatter", rows: 3, placeholder: "tags: [reading]" } },
			{ name: t("set.skipImported.name"), desc: t("set.skipImported.desc"),
				control: { type: "toggle", key: "skipAlreadyImported" } },
			{ name: t("set.template.name"), desc: t("set.template.desc"),
				control: { type: "textarea", key: "highlightTemplate", rows: 6 } },

			{ name: t("set.section.handwriting"),
				render: (setting) => { setting.setName(t("set.section.handwriting")).setHeading(); } },

			{ name: t("set.transcribe.name"), desc: t("set.transcribe.desc"),
				control: { type: "toggle", key: "transcribeHandwriting" } },
			{ name: t("set.provider.name"), desc: t("set.provider.desc"),
				control: { type: "dropdown", key: "transcriptionProvider", options: providerOptions } },

			// Anthropic
			{ name: t("set.apiKey.name"), desc: t("set.apiKey.desc"), visible: whenProvider("anthropic"),
				render: (setting) => this.renderSecret(setting, "anthropicApiKey", "sk-ant-...") },
			{ name: t("set.anthropicModel.name"), desc: t("set.anthropicModel.desc"), visible: whenProvider("anthropic"),
				control: { type: "text", key: "transcriptionModel", placeholder: "claude-opus-5" } },

			// Apple Vision — no key/model/URL; show a live availability status instead.
			{ name: t("set.appleVision.name"), visible: whenProvider("apple-vision"),
				render: (setting) => this.renderAppleVisionStatus(setting) },

			// OpenAI-compatible cloud
			{ name: t("set.openaiKey.name"), desc: t("set.openaiKey.desc"), visible: whenProvider("openai"),
				render: (setting) => this.renderSecret(setting, "openaiApiKey", "sk-...") },
			{ name: t("set.openaiModel.name"), desc: t("set.openaiModel.desc"), visible: whenProvider("openai"),
				control: { type: "text", key: "openaiModel", placeholder: "gpt-4o" } },
			{ name: t("set.openaiUrl.name"), desc: t("set.openaiUrl.desc"), visible: whenProvider("openai"),
				control: { type: "text", key: "openaiBaseUrl", placeholder: "https://api.openai.com/v1" } },

			// Local server
			{ name: t("set.localUrl.name"), desc: t("set.localUrl.desc"), visible: whenProvider("local"),
				control: { type: "text", key: "localBaseUrl", placeholder: "http://localhost:1234/v1" } },
			{ name: t("set.localModel.name"), desc: t("set.localModel.desc"), visible: whenProvider("local"),
				control: { type: "text", key: "localModel", placeholder: "qwen2.5-vl-7b-instruct" } },
			{ name: t("set.localKey.name"), desc: t("set.localKey.desc"), visible: whenProvider("local"),
				render: (setting) => this.renderSecret(setting, "localApiKey", "") },

			// Collapsible "Advanced" group — defaults are good, so it stays folded until
			// the user opts in. showAdvancedTx is session-only; update() re-runs this
			// builder so the rows below flip visibility with it.
			{ name: t("set.advanced.name"), desc: t("set.advanced.desc"), searchable: false,
				render: (setting) => this.renderAdvancedToggle(setting) },

			{ name: t("set.maxEdge.name"), desc: t("set.maxEdge.desc"),
				visible: () => this.showAdvancedTx,
				control: { type: "number", key: "transcriptionMaxEdge", min: 512, max: 4096, placeholder: "2048" } },
			{ name: t("set.suppressThinking.name"), desc: t("set.suppressThinking.desc"),
				visible: () => this.showAdvancedTx && s.transcriptionProvider === "local",
				control: { type: "toggle", key: "localSuppressThinking" } },
			{ name: t("set.txTimeout.name"), desc: t("set.txTimeout.desc"),
				visible: () => this.showAdvancedTx,
				control: { type: "number", key: "transcriptionTimeoutSec", min: 30, max: 1800, placeholder: "300" } },

			{ name: t("set.section.epub"),
				render: (setting) => { setting.setName(t("set.section.epub")).setHeading(); } },
			{ name: t("set.epubFolder.name"), desc: t("set.epubFolder.desc"),
				control: { type: "text", key: "epubExportFolder", placeholder: "Boox/ePub" } },
			{ name: t("set.epubExternal.name"), desc: t("set.epubExternal.desc"), visible: desktop,
				control: { type: "text", key: "epubExternalFolder", placeholder: "/Users/you/Sync/Boox/Books" } },
			{ name: t("set.epubRemote.name"), desc: t("set.epubRemote.desc"),
				control: { type: "toggle", key: "epubIncludeRemoteImages" } },
			{ name: t("set.epubTables.name"), desc: t("set.epubTables.desc"),
				control: { type: "toggle", key: "epubStackWideTables" } },
			{ name: t("epubDialog.toc.name"), desc: t("epubDialog.toc.desc"),
				control: { type: "toggle", key: "epubToc" } },
			{ name: t("epubDialog.sectionPages.name"), desc: t("epubDialog.sectionPages.desc"),
				control: { type: "toggle", key: "epubSectionPages" } },
			{ name: t("set.epubDialog.name"), desc: t("set.epubDialog.desc"),
				control: { type: "toggle", key: "epubShowDialog" } },

			{ name: t("set.reset.name"), desc: t("set.reset.desc", { count: s.processedHashes.length }),
				render: (setting) => this.renderReset(setting) },

			{ name: "Buy me a coffee", searchable: false, render: (setting) => this.renderSupport(setting) },
		];
	}

	/**
	 * Persist a control's new value and run the side effect tied to that key
	 * (relabel on language change, restart the watcher, re-render on provider
	 * switch, clamp/normalize text and numeric inputs). Replaces the default
	 * PluginSettingTab write, so it mutates and saves here too.
	 */
	async setControlValue(key: string, value: unknown): Promise<void> {
		const s = this.plugin.settings;
		switch (key) {
			case "language":
				s.language = value as BooxSyncSettings["language"];
				await this.plugin.saveSettings();
				setLanguage(s.language);
				this.update();
				return;
			case "watchFolderPath":
				s.watchFolderPath = String(value).trim();
				await this.plugin.saveSettings();
				await this.plugin.startWatcher();
				return;
			case "pollIntervalSeconds": {
				const n = Number(value);
				s.pollIntervalSeconds = Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
				await this.plugin.saveSettings();
				await this.plugin.startWatcher();
				return;
			}
			case "archiveAfterImport":
			case "oneNotePerBook":
				(s as unknown as Record<string, unknown>)[key] = value;
				await this.plugin.saveSettings();
				this.update(); // dependent rows appear/disappear
				return;
			case "archiveSubfolder":
				// A single folder name; separators would escape the watch folder.
				s.archiveSubfolder = String(value).replace(/[\\/:]+/g, "").trim() || "imported";
				await this.plugin.saveSettings();
				return;
			case "transcriptionProvider":
				s.transcriptionProvider = value as BooxSyncSettings["transcriptionProvider"];
				await this.plugin.saveSettings();
				this.update();
				return;
			case "transcriptionTimeoutSec": {
				const n = Math.round(Number(value));
				s.transcriptionTimeoutSec = Number.isFinite(n) ? Math.min(1800, Math.max(30, n)) : 300;
				await this.plugin.saveSettings();
				return;
			}
			case "transcriptionMaxEdge": {
				const n = Math.round(Number(value));
				s.transcriptionMaxEdge = Number.isFinite(n) ? Math.min(4096, Math.max(512, n)) : 2048;
				await this.plugin.saveSettings();
				return;
			}
			case "importFolder":
				s.importFolder = String(value).trim() || "Boox";
				await this.plugin.saveSettings();
				return;
			case "epubExportFolder":
				s.epubExportFolder = String(value).trim() || "Boox/ePub";
				await this.plugin.saveSettings();
				return;
			case "epubExternalFolder":
				s.epubExternalFolder = String(value).trim();
				await this.plugin.saveSettings();
				return;
			case "pdfAttachmentFolder":
				s.pdfAttachmentFolder = String(value).trim() || "Anhänge/Boox";
				await this.plugin.saveSettings();
				return;
			case "transcriptionModel":
				s.transcriptionModel = String(value).trim() || "claude-opus-5";
				await this.plugin.saveSettings();
				return;
			case "openaiModel":
				s.openaiModel = String(value).trim() || "gpt-4o";
				await this.plugin.saveSettings();
				return;
			case "localBaseUrl":
				s.localBaseUrl = String(value).trim() || "http://localhost:1234/v1";
				await this.plugin.saveSettings();
				return;
			case "watchVaultSubfolder":
			case "anthropicApiKey":
			case "openaiApiKey":
			case "openaiBaseUrl":
			case "localApiKey":
			case "localModel":
				(s as unknown as Record<string, unknown>)[key] = String(value).trim();
				await this.plugin.saveSettings();
				return;
			default:
				(s as unknown as Record<string, unknown>)[key] = value;
				await this.plugin.saveSettings();
		}
	}

	/** Branding header — logo + name, version badge on the right. */
	private renderHeader(setting: Setting): void {
		const el = setting.settingEl;
		el.empty();
		el.addClass("booxidian-header");
		const logo = el.createEl("img", { cls: "booxidian-logo" });
		logo.src = LOGO_DATA_URI;
		logo.setAttribute("alt", "Booxidian");
		const titleBox = el.createDiv();
		titleBox.createDiv({ text: "Booxidian", cls: "booxidian-brand" });
		titleBox.createDiv({ text: "Onyx Boox → Obsidian", cls: "booxidian-sub" });
		el.createDiv({ text: `v${this.plugin.manifest.version}`, cls: "booxidian-version" });
	}

	/** A masked API-key field. Declarative text controls can't mask, so render it. */
	private renderSecret(setting: Setting, key: "anthropicApiKey" | "openaiApiKey" | "localApiKey", placeholder: string): void {
		setting.addText((text) => {
			text
				.setPlaceholder(placeholder)
				.setValue(this.plugin.settings[key])
				.onChange((value) => void this.setControlValue(key, value));
			text.inputEl.type = "password";
		});
	}

	/** Live availability of the on-device Apple Vision engine (PDF2MACMD plugin). */
	private renderAppleVisionStatus(setting: Setting): void {
		setting.setName(t("set.appleVision.name")).setDesc(t("set.appleVision.checking"));
		void (async () => {
			const api = pdf2macmdApi(this.app);
			if (!api) {
				setting.setDesc(t("set.appleVision.missing"));
				return;
			}
			try {
				const ok = await api.isAvailable();
				setting.setDesc(ok ? t("set.appleVision.ready") : t("set.appleVision.noBinary"));
			} catch {
				setting.setDesc(t("set.appleVision.noBinary"));
			}
		})();
	}

	/** Expand/collapse the advanced transcription group. Session-only, not persisted. */
	private renderAdvancedToggle(setting: Setting): void {
		setting.addToggle((tg) =>
			tg.setValue(this.showAdvancedTx).onChange((v) => {
				this.showAdvancedTx = v;
				this.update();
			})
		);
	}

	/** Clear the import history (content hashes), then refresh the count in the desc. */
	private renderReset(setting: Setting): void {
		setting.addButton((b) =>
			b.setButtonText(t("set.reset.button")).onClick(async () => {
				this.plugin.settings.processedHashes = [];
				await this.plugin.saveSettings();
				new Notice(t("notice.historyCleared"));
				this.update();
			})
		);
	}

	/** Support link, at the very bottom of the settings screen. */
	private renderSupport(setting: Setting): void {
		const el = setting.settingEl;
		el.empty();
		el.addClass("booxidian-bmc-row");
		const bmc = el.createEl("a", {
			cls: "booxidian-bmc",
			href: "https://buymeacoffee.com/webline",
		});
		bmc.setAttribute("target", "_blank");
		bmc.setAttribute("rel", "noopener");
		bmc.setAttribute("aria-label", "Buy me a coffee — buymeacoffee.com/webline");
		bmc.createSpan({ text: "☕", cls: "booxidian-bmc-emoji" });
		bmc.createSpan({ text: t("bmc.label") });
	}
}
