/*
 * Onyx Boox Sync — Obsidian plugin entry point.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import {
	App,
	Notice,
	Plugin,
	PluginSettingTab,
	Setting,
	TAbstractFile,
	TFile,
} from "obsidian";
import { BooxSyncSettings, DEFAULT_SETTINGS } from "./settings";
import { importRawWithNotice } from "./importer/import";
import { importBooxPdfWithNotice } from "./importer/import-pdf";
import { FolderWatcher } from "./watcher/folder-watcher";
import { pdf2macmdApi } from "./transcribe/transcribe-handwriting";
import { t, setLanguage } from "./i18n";
import { LOGO_DATA_URI } from "./logo";

export default class OnyxBooxSyncPlugin extends Plugin {
	settings!: BooxSyncSettings;
	private watcher: FolderWatcher | null = null;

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

		// Right-click any file → import it as a Boox export.
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				if (!(file instanceof TFile)) return;
				menu.addItem((item) =>
					item
						.setTitle(t("menu.import"))
						.setIcon("book-open")
						.onClick(() => void this.importFile(file))
				);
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
		this.app.workspace.onLayoutReady(() => this.startWatcher());
	}

	onunload(): void {
		this.watcher?.stop();
		this.watcher = null;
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

	async importFile(file: TFile, _silentIfSkipped = false): Promise<void> {
		if (file.extension.toLowerCase() === "pdf") {
			const bytes = new Uint8Array(await this.app.vault.readBinary(file));
			await importBooxPdfWithNotice(this.app, this.settings, bytes, file.name, this.persistHashes, this.manifest.dir);
			return;
		}
		const raw = await this.app.vault.cachedRead(file);
		await importRawWithNotice(this.app, this.settings, raw, file.name, this.persistHashes);
	}

	/** Route a raw file (from the external watcher) by type. */
	private async importBuffer(filePath: string, content: Buffer): Promise<void> {
		const name = filePath.split("/").pop() ?? filePath;
		if (name.toLowerCase().endsWith(".pdf")) {
			await importBooxPdfWithNotice(this.app, this.settings, new Uint8Array(content), name, this.persistHashes, this.manifest.dir);
		} else {
			await importRawWithNotice(this.app, this.settings, content.toString("utf8"), name, this.persistHashes);
		}
	}

	startWatcher(): void {
		this.watcher?.stop();
		this.watcher = null;

		const folder = this.settings.watchFolderPath.trim();
		if (!folder) return;

		this.watcher = new FolderWatcher(
			folder,
			this.settings.watchedExtensions,
			async (filePath, content) => {
				if (!this.settings.autoImport) return;
				await this.importBuffer(filePath, content);
			}
		);

		const started = this.watcher.start();
		if (!started.ok) {
			new Notice(t("notice.watchInactive", { error: started.error ?? "" }));
			this.watcher = null;
			return;
		}
		// Polling fallback for deliveries fs.watch misses (e.g. Syncthing).
		this.watcher.startPolling(Math.max(0, this.settings.pollIntervalSeconds) * 1000);
	}

	async scanWatchFolder(): Promise<void> {
		const folder = this.settings.watchFolderPath.trim();
		if (!folder) {
			new Notice(t("notice.noWatchFolder"));
			return;
		}
		if (!this.watcher) this.startWatcher();
		const scanner = new FolderWatcher(
			folder,
			this.settings.watchedExtensions,
			async (filePath, content) => this.importBuffer(filePath, content)
		);
		new Notice(t("notice.scanning"));
		await scanner.scanExisting();
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		setLanguage(this.settings.language);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}

class BooxSyncSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: OnyxBooxSyncPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		const s = this.plugin.settings;
		const save = () => this.plugin.saveSettings();
		containerEl.empty();

		// Branding header — logo + name, version badge on the right.
		const header = containerEl.createDiv({ cls: "booxidian-header" });
		const logo = header.createEl("img", { cls: "booxidian-logo" });
		logo.src = LOGO_DATA_URI;
		logo.setAttribute("alt", "Booxidian");
		const titleBox = header.createDiv();
		titleBox.createEl("div", { text: "Booxidian", cls: "booxidian-brand" });
		titleBox.createEl("div", { text: "Onyx Boox → Obsidian", cls: "booxidian-sub" });
		header.createEl("div", { text: `v${this.plugin.manifest.version}`, cls: "booxidian-version" });

		new Setting(containerEl)
			.setName(t("set.language.name"))
			.setDesc(t("set.language.desc"))
			.addDropdown((d) =>
				d
					.addOption("auto", t("set.language.auto"))
					.addOption("de", "Deutsch")
					.addOption("en", "English")
					.setValue(s.language)
					.onChange(async (value) => {
						s.language = value as "auto" | "en" | "de";
						await save();
						setLanguage(s.language);
						this.display();
					})
			);

		new Setting(containerEl)
			.setName(t("set.watchFolder.name"))
			.setDesc(t("set.watchFolder.desc"))
			.addText((text) =>
				text
					.setPlaceholder("/Users/you/BooxDrop")
					.setValue(s.watchFolderPath)
					.onChange(async (value) => {
						s.watchFolderPath = value.trim();
						await save();
						this.plugin.startWatcher();
					})
			);

		new Setting(containerEl)
			.setName(t("set.vaultSubfolder.name"))
			.setDesc(t("set.vaultSubfolder.desc"))
			.addText((text) =>
				text
					.setPlaceholder("Inbox/Boox")
					.setValue(s.watchVaultSubfolder)
					.onChange(async (value) => {
						s.watchVaultSubfolder = value.trim();
						await save();
					})
			);

		new Setting(containerEl)
			.setName(t("set.autoImport.name"))
			.setDesc(t("set.autoImport.desc"))
			.addToggle((tog) =>
				tog.setValue(s.autoImport).onChange(async (value) => {
					s.autoImport = value;
					await save();
				})
			);

		new Setting(containerEl)
			.setName(t("set.pollInterval.name"))
			.setDesc(t("set.pollInterval.desc"))
			.addText((text) =>
				text
					.setPlaceholder("60")
					.setValue(String(s.pollIntervalSeconds))
					.onChange(async (value) => {
						const n = parseInt(value.trim(), 10);
						s.pollIntervalSeconds = Number.isFinite(n) && n >= 0 ? n : 0;
						await save();
						this.plugin.startWatcher();
					})
			);

		new Setting(containerEl)
			.setName(t("set.importFolder.name"))
			.setDesc(t("set.importFolder.desc"))
			.addText((text) =>
				text
					.setPlaceholder("Boox")
					.setValue(s.importFolder)
					.onChange(async (value) => {
						s.importFolder = value.trim() || "Boox";
						await save();
					})
			);

		new Setting(containerEl)
			.setName(t("set.pdfFolder.name"))
			.setDesc(t("set.pdfFolder.desc"))
			.addText((text) =>
				text
					.setPlaceholder("Anhänge/Boox")
					.setValue(s.pdfAttachmentFolder)
					.onChange(async (value) => {
						s.pdfAttachmentFolder = value.trim() || "Anhänge/Boox";
						await save();
					})
			);

		new Setting(containerEl)
			.setName(t("set.plainText.name"))
			.setDesc(t("set.plainText.desc"))
			.addToggle((tog) =>
				tog.setValue(s.importPlainTextNotes).onChange(async (value) => {
					s.importPlainTextNotes = value;
					await save();
				})
			);

		new Setting(containerEl)
			.setName(t("set.oneNote.name"))
			.setDesc(t("set.oneNote.desc"))
			.addToggle((tog) =>
				tog.setValue(s.oneNotePerBook).onChange(async (value) => {
					s.oneNotePerBook = value;
					await save();
				})
			);

		new Setting(containerEl)
			.setName(t("set.skipImported.name"))
			.setDesc(t("set.skipImported.desc"))
			.addToggle((tog) =>
				tog.setValue(s.skipAlreadyImported).onChange(async (value) => {
					s.skipAlreadyImported = value;
					await save();
				})
			);

		new Setting(containerEl)
			.setName(t("set.template.name"))
			.setDesc(t("set.template.desc"))
			.addTextArea((ta) => {
				ta.setValue(s.highlightTemplate).onChange(async (value) => {
					s.highlightTemplate = value;
					await save();
				});
				ta.inputEl.rows = 6;
				ta.inputEl.style.width = "100%";
			});

		new Setting(containerEl).setName(t("set.section.handwriting")).setHeading();

		new Setting(containerEl)
			.setName(t("set.transcribe.name"))
			.setDesc(t("set.transcribe.desc"))
			.addToggle((tog) =>
				tog.setValue(s.transcribeHandwriting).onChange(async (value) => {
					s.transcribeHandwriting = value;
					await save();
					this.display();
				})
			);

		new Setting(containerEl)
			.setName(t("set.provider.name"))
			.setDesc(t("set.provider.desc"))
			.addDropdown((d) => {
				d.addOption("anthropic", t("set.provider.anthropic"))
					.addOption("openai", t("set.provider.openai"))
					.addOption("local", t("set.provider.local"));
				// Apple Vision only when the PDF2MACMD plugin is present (macOS). Keep the
				// option visible if it was previously selected, so the choice isn't silently
				// lost when that plugin is temporarily disabled.
				if (pdf2macmdApi(this.app) || s.transcriptionProvider === "apple-vision") {
					d.addOption("apple-vision", t("set.provider.appleVision"));
				}
				d.setValue(s.transcriptionProvider).onChange(async (value) => {
					s.transcriptionProvider = value as BooxSyncSettings["transcriptionProvider"];
					await save();
					this.display();
				});
			});

		if (s.transcriptionProvider === "anthropic") {
			new Setting(containerEl)
				.setName(t("set.apiKey.name"))
				.setDesc(t("set.apiKey.desc"))
				.addText((text) => {
					text
						.setPlaceholder("sk-ant-...")
						.setValue(s.anthropicApiKey)
						.onChange(async (value) => {
							s.anthropicApiKey = value.trim();
							await save();
						});
					text.inputEl.type = "password";
				});

			new Setting(containerEl)
				.setName(t("set.anthropicModel.name"))
				.setDesc(t("set.anthropicModel.desc"))
				.addText((text) =>
					text
						.setPlaceholder("claude-opus-5")
						.setValue(s.transcriptionModel)
						.onChange(async (value) => {
							s.transcriptionModel = value.trim() || "claude-opus-5";
							await save();
						})
				);
		} else if (s.transcriptionProvider === "apple-vision") {
			// No key, no model, no URL — the engine is the PDF2MACMD plugin's Vision binary.
			// Show a live availability status so the user knows whether it will actually run.
			const status = new Setting(containerEl)
				.setName(t("set.appleVision.name"))
				.setDesc(t("set.appleVision.checking"));
			void (async () => {
				const api = pdf2macmdApi(this.app);
				if (!api) {
					status.setDesc(t("set.appleVision.missing"));
					return;
				}
				try {
					const ok = await api.isAvailable();
					status.setDesc(ok ? t("set.appleVision.ready") : t("set.appleVision.noBinary"));
				} catch {
					status.setDesc(t("set.appleVision.noBinary"));
				}
			})();
		} else if (s.transcriptionProvider === "openai") {
			new Setting(containerEl)
				.setName(t("set.openaiKey.name"))
				.setDesc(t("set.openaiKey.desc"))
				.addText((text) => {
					text
						.setPlaceholder("sk-...")
						.setValue(s.openaiApiKey)
						.onChange(async (value) => {
							s.openaiApiKey = value.trim();
							await save();
						});
					text.inputEl.type = "password";
				});

			new Setting(containerEl)
				.setName(t("set.openaiModel.name"))
				.setDesc(t("set.openaiModel.desc"))
				.addText((text) =>
					text
						.setPlaceholder("gpt-4o")
						.setValue(s.openaiModel)
						.onChange(async (value) => {
							s.openaiModel = value.trim() || "gpt-4o";
							await save();
						})
				);

			new Setting(containerEl)
				.setName(t("set.openaiUrl.name"))
				.setDesc(t("set.openaiUrl.desc"))
				.addText((text) =>
					text
						.setPlaceholder("https://api.openai.com/v1")
						.setValue(s.openaiBaseUrl)
						.onChange(async (value) => {
							s.openaiBaseUrl = value.trim();
							await save();
						})
				);
		} else {
			new Setting(containerEl)
				.setName(t("set.localUrl.name"))
				.setDesc(t("set.localUrl.desc"))
				.addText((text) =>
					text
						.setPlaceholder("http://localhost:1234/v1")
						.setValue(s.localBaseUrl)
						.onChange(async (value) => {
							s.localBaseUrl = value.trim() || "http://localhost:1234/v1";
							await save();
						})
				);

			new Setting(containerEl)
				.setName(t("set.localModel.name"))
				.setDesc(t("set.localModel.desc"))
				.addText((text) =>
					text
						.setPlaceholder("qwen2.5-vl-7b-instruct")
						.setValue(s.localModel)
						.onChange(async (value) => {
							s.localModel = value.trim();
							await save();
						})
				);

			new Setting(containerEl)
				.setName(t("set.localKey.name"))
				.setDesc(t("set.localKey.desc"))
				.addText((text) => {
					text
						.setPlaceholder("")
						.setValue(s.localApiKey)
						.onChange(async (value) => {
							s.localApiKey = value.trim();
							await save();
						});
					text.inputEl.type = "password";
				});
		}

		new Setting(containerEl)
			.setName(t("set.txTimeout.name"))
			.setDesc(t("set.txTimeout.desc"))
			.addText((text) => {
				text.inputEl.type = "number";
				text.inputEl.min = "30";
				text.inputEl.max = "1800";
				text
					.setPlaceholder("300")
					.setValue(String(s.transcriptionTimeoutSec))
					.onChange(async (value) => {
						const n = Math.round(Number(value));
						s.transcriptionTimeoutSec = Number.isFinite(n) ? Math.min(1800, Math.max(30, n)) : 300;
						await save();
					});
			});

		new Setting(containerEl)
			.setName(t("set.reset.name"))
			.setDesc(t("set.reset.desc", { count: s.processedHashes.length }))
			.addButton((b) =>
				b.setButtonText(t("set.reset.button")).onClick(async () => {
					s.processedHashes = [];
					await save();
					new Notice(t("notice.historyCleared"));
					this.display();
				})
			);

		// Support button, at the very bottom of the settings screen.
		const bmc = containerEl.createEl("a", {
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
