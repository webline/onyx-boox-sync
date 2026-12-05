/*
 * Onyx Boox Sync — write parsed exports into the vault.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import { App, normalizePath, Notice, TFile } from "obsidian";
import { BooxSyncSettings } from "../settings";
import { parseBooxExport } from "../parser/parse-boox-export";
import { BooxExport, BooxHighlight } from "../parser/types";
import { renderBookNote, renderHighlight, sanitizeFileName, highlightKey, NoteOptions } from "./render-note";
import { t } from "../i18n";

/** Cheap, dependency-free 32-bit content hash (djb2). Good enough for dedup. */
export function hashContent(content: string): string {
	let hash = 5381;
	for (let i = 0; i < content.length; i++) {
		hash = (hash * 33) ^ content.charCodeAt(i);
	}
	return (hash >>> 0).toString(16);
}

/**
 * Why an import produced nothing. A code, not the translated text, so callers can
 * branch on it (e.g. stay quiet about "alreadyImported" on automatic scans).
 */
export type SkipCode = "alreadyImported" | "noAnnotations" | "noHighlights" | "nothingNew" | "parseError";

export interface ImportResult {
	created: string[];
	skipped: boolean;
	code?: SkipCode;
	reason?: string;
	/** Set when highlights were appended to an existing book note instead. */
	merged?: { path: string; added: number };
}

/** A skipped result with its code and the localized reason. */
export function skip(code: SkipCode, msg = ""): ImportResult {
	const reason =
		code === "parseError" ? t("reason.parseError", { msg }) : t(`reason.${code}` as const);
	return { created: [], skipped: true, code, reason };
}

/** Last path segment ("a/b/c.md" → "c.md"); avoids Node's `path`, which mobile lacks. */
export function fileNameOf(path: string): string {
	return path.split("/").pop() ?? path;
}

/**
 * Show the outcome of one import. Automatic paths pass `quietIfAlreadyImported`:
 * re-meeting a known file (every start, every poll) is expected and not news.
 */
export function reportImport(
	result: ImportResult,
	label: string,
	kind: "pdf" | "notes",
	quietIfAlreadyImported: boolean
): void {
	if (result.merged) {
		new Notice(t("notice.merged", { count: result.merged.added, name: fileNameOf(result.merged.path) }));
		return;
	}
	if (result.skipped) {
		const routine = result.code === "alreadyImported" || result.code === "nothingNew";
		if (quietIfAlreadyImported && routine) return;
		new Notice(t("notice.skipped", { label, reason: result.reason ?? "" }));
		return;
	}
	new Notice(
		kind === "pdf"
			? t("notice.importedPdf", { label, count: result.created.length })
			: t("notice.importedNotes", { count: result.created.length, label })
	);
}

/** Create `folder` and any missing parents (the handwriting folders are nested). */
export async function ensureFolder(app: App, folder: string): Promise<void> {
	const path = normalizePath(folder);
	if (path === "" || path === "/") return;
	let current = "";
	for (const part of path.split("/")) {
		current = current ? `${current}/${part}` : part;
		if (app.vault.getAbstractFileByPath(current)) continue;
		await app.vault.createFolder(current).catch(() => {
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

/** Note-rendering options taken from the settings. */
function noteOptions(settings: BooxSyncSettings): NoteOptions {
	return { extraFrontmatter: settings.extraFrontmatter, dataviewFields: settings.dataviewFields };
}

/**
 * Append the highlights of `exp` that `file` does not contain yet. Incremental Boox
 * exports repeat every earlier highlight, so a re-export used to become a second,
 * mostly duplicate note. Existing text is never rewritten — only appended to — so a
 * note the user has edited stays intact. Returns the number of highlights added.
 */
async function mergeIntoNote(app: App, file: TFile, exp: BooxExport, settings: BooxSyncSettings): Promise<number> {
	const content = await app.vault.read(file);
	const known = highlightKey(content);
	// Compare on a normalized prefix: the template may wrap the text (quote markers,
	// line breaks), and a long passage only needs its opening to be recognized.
	const fresh = exp.highlights.filter((h) => !known.includes(highlightKey(h.text || h.note || "").slice(0, 200)));
	if (fresh.length === 0) return 0;

	const block = fresh
		.map((h) => renderHighlight(h, exp, settings.highlightTemplate))
		.filter(Boolean)
		.join("\n\n");
	await app.vault.process(file, (data) => `${data.replace(/\s*$/, "")}\n\n${block}\n`);

	// Keep the counters truthful; the body was only appended to.
	await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
		const prior = typeof fm.highlights === "number" ? fm.highlights : 0;
		fm.highlights = prior + fresh.length;
		if (settings.dataviewFields) {
			const pages = new Set<number>(Array.isArray(fm.pages) ? (fm.pages as number[]) : []);
			for (const h of fresh) if (h.page != null) pages.add(h.page);
			fm.pages = [...pages].sort((a, b) => a - b);
			const sections = Array.isArray(fm.sections) ? (fm.sections as string[]) : [];
			for (const h of fresh) if (h.section && !sections.includes(h.section)) sections.push(h.section);
			if (sections.length) fm.sections = sections;
		}
	});
	return fresh.length;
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
		return skip("alreadyImported");
	}

	let exp: BooxExport;
	try {
		exp = parseBooxExport(raw);
	} catch (e) {
		return skip("parseError", (e as Error).message);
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
		return skip("noHighlights");
	}

	await ensureFolder(app, settings.importFolder);
	const created: string[] = [];

	if (settings.oneNotePerBook) {
		const note = renderBookNote(exp, settings.highlightTemplate, noteOptions(settings));
		const existing = app.vault.getAbstractFileByPath(
			normalizePath(`${settings.importFolder}/${note.fileName}.md`)
		);
		if (settings.mergeIntoExistingNote && existing instanceof TFile) {
			const added = await mergeIntoNote(app, existing, exp, settings);
			settings.processedHashes.push(hash);
			await persistHashes();
			if (added === 0) return skip("nothingNew");
			return { created: [], skipped: false, merged: { path: existing.path, added } };
		}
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
			const note = renderBookNote({ ...exp, highlights: hs }, settings.highlightTemplate, noteOptions(settings));
			const label = page > 0 ? t("note.pageHeading", { n: page }) : t("note.noPage");
			created.push(await writeUnique(app, bookFolder, `${note.fileName} - ${label}`, note.content));
		}
	}

	settings.processedHashes.push(hash);
	await persistHashes();

	return { created, skipped: false };
}

/** Convenience wrapper with a user-facing Notice (see reportImport for `quiet…`). */
export async function importRawWithNotice(
	app: App,
	settings: BooxSyncSettings,
	raw: string,
	sourceLabel: string,
	persistHashes: () => Promise<void>,
	quietIfAlreadyImported = false
): Promise<ImportResult> {
	const result = await importRawExport(app, settings, raw, persistHashes, sourceLabel);
	reportImport(result, sourceLabel, "notes", quietIfAlreadyImported);
	return result;
}
