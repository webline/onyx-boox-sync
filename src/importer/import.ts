/*
 * Onyx Boox Sync — write parsed exports into the vault.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import { App, normalizePath, Notice, TFile } from "obsidian";
import { BooxSyncSettings } from "../settings";
import { parseBooxExport } from "../parser/parse-boox-export";
import { BooxExport, BooxHighlight } from "../parser/types";
import { renderBookNote, sanitizeFileName } from "./render-note";
import { t } from "../i18n";

/** Cheap, dependency-free 32-bit content hash (djb2). Good enough for dedup. */
export function hashContent(content: string): string {
	let hash = 5381;
	for (let i = 0; i < content.length; i++) {
		hash = (hash * 33) ^ content.charCodeAt(i);
	}
	return (hash >>> 0).toString(16);
}

export interface ImportResult {
	created: string[];
	skipped: boolean;
	reason?: string;
}

export async function ensureFolder(app: App, folder: string): Promise<void> {
	const path = normalizePath(folder);
	if (path === "" || path === "/") return;
	if (!app.vault.getAbstractFileByPath(path)) {
		await app.vault.createFolder(path).catch(() => {
			/* races with another import — folder already exists, ignore */
		});
	}
}

/** Write `content` to `folder/base.<ext>`, appending 1, 2… if the name is taken. */
export async function writeUnique(
	app: App,
	folder: string,
	base: string,
	content: string,
	ext = "md"
): Promise<string> {
	const dir = normalizePath(folder);
	for (let i = 0; ; i++) {
		const name = i === 0 ? base : `${base} ${i}`;
		const path = normalizePath(dir ? `${dir}/${name}.${ext}` : `${name}.${ext}`);
		const existing = app.vault.getAbstractFileByPath(path);
		if (!existing) {
			await app.vault.create(path, content);
			return path;
		}
		if (existing instanceof TFile) continue;
	}
}

/** Write binary `data` to `folder/base.<ext>`, appending 1, 2… if the name is taken. */
export async function writeUniqueBinary(
	app: App,
	folder: string,
	base: string,
	data: ArrayBuffer,
	ext: string
): Promise<string> {
	const dir = normalizePath(folder);
	for (let i = 0; ; i++) {
		const name = i === 0 ? base : `${base} ${i}`;
		const path = normalizePath(dir ? `${dir}/${name}.${ext}` : `${name}.${ext}`);
		if (!app.vault.getAbstractFileByPath(path)) {
			await app.vault.createBinary(path, data);
			return path;
		}
	}
}

/** A plain Boox text note (device OCR), when there is no V1/V2 highlight structure. */
function renderPlainNote(title: string, sourceLabel: string, body: string): string {
	const fm = [
		"---",
		`title: "${title.replace(/"/g, "'")}"`,
		"source: Onyx Boox (text note)",
		`source_file: "${sourceLabel.replace(/"/g, "'")}"`,
		"---",
		"",
	];
	return fm.join("\n") + `# ${title}\n\n${body.trim()}\n`;
}

/**
 * Parse one raw export and create the corresponding note(s).
 * Returns which files were created, or why nothing happened.
 */
export async function importRawExport(
	app: App,
	settings: BooxSyncSettings,
	raw: string,
	persistHashes: () => Promise<void>,
	sourceLabel = "Boox export"
): Promise<ImportResult> {
	const hash = hashContent(raw);
	if (settings.skipAlreadyImported && settings.processedHashes.includes(hash)) {
		return { created: [], skipped: true, reason: t("reason.alreadyImported") };
	}

	let exp: BooxExport;
	try {
		exp = parseBooxExport(raw);
	} catch (e) {
		return { created: [], skipped: true, reason: t("reason.parseError", { msg: (e as Error).message }) };
	}

	if (exp.highlights.length === 0) {
		// Not a reading-notes highlight export. A plain on-device OCR / text note still
		// has content worth keeping — import it as a simple note (opt-out in settings).
		if (settings.importPlainTextNotes && raw.trim().length > 0) {
			await ensureFolder(app, settings.importFolder);
			const title = sanitizeFileName(sourceLabel.replace(/\.[^.]+$/, "").replace(/\u00A0/g, " "));
			const path = await writeUnique(
				app,
				settings.importFolder,
				title,
				renderPlainNote(title, sourceLabel, raw)
			);
			settings.processedHashes.push(hash);
			await persistHashes();
			return { created: [path], skipped: false };
		}
		return { created: [], skipped: true, reason: t("reason.noHighlights") };
	}

	await ensureFolder(app, settings.importFolder);
	const created: string[] = [];

	if (settings.oneNotePerBook) {
		const note = renderBookNote(exp, settings.highlightTemplate);
		created.push(await writeUnique(app, settings.importFolder, note.fileName, note.content));
	} else {
		// One note per book page, grouped in a per-book subfolder. Highlights with no
		// page number fall into a single "no page" note.
		const bookFolder = `${settings.importFolder}/${sanitizeFileName(exp.title)}`;
		await ensureFolder(app, bookFolder);

		const byPage = new Map<number, BooxHighlight[]>();
		for (const h of exp.highlights) {
			const key = h.page ?? 0;
			const list = byPage.get(key) ?? [];
			list.push(h);
			byPage.set(key, list);
		}

		for (const [page, hs] of [...byPage.entries()].sort((a, b) => a[0] - b[0])) {
			const note = renderBookNote({ ...exp, highlights: hs }, settings.highlightTemplate);
			const label = page > 0 ? t("note.pageHeading", { n: page }) : t("note.noPage");
			created.push(await writeUnique(app, bookFolder, `${note.fileName} - ${label}`, note.content));
		}
	}

	settings.processedHashes.push(hash);
	await persistHashes();

	return { created, skipped: false };
}

/** Convenience wrapper with a user-facing Notice. */
export async function importRawWithNotice(
	app: App,
	settings: BooxSyncSettings,
	raw: string,
	sourceLabel: string,
	persistHashes: () => Promise<void>
): Promise<ImportResult> {
	const result = await importRawExport(app, settings, raw, persistHashes, sourceLabel);
	if (result.skipped) {
		new Notice(t("notice.skipped", { label: sourceLabel, reason: result.reason ?? "" }));
	} else {
		new Notice(t("notice.importedNotes", { count: result.created.length, label: sourceLabel }));
	}
	return result;
}
