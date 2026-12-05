/*
 * Onyx Boox Sync — import a BOOX PDF into the vault.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Two shapes, auto-classified (see docs/pdf-behavior.md):
 *
 *   - Type 1 "notepad" — only #ONYX-STROKE handwriting, no highlights. One note
 *     with the handwriting as SVG per page + transcription; the PDF is a throwaway
 *     container and is NOT copied into the vault.
 *   - Type 2 "annotated document" — a printed page that was marked up: it carries
 *     /Highlight annotations, or pen strokes on top of printed text (a filled-in form).
 *     The PDF is the source: it is copied into the vault and a companion note links
 *     back into it with #page=N deep-links, quoting each highlight as real
 *     (searchable) text. Its handwriting is transcribed from the rendered page, so the
 *     model sees what each mark refers to. See src/parser/classify.ts.
 *
 * Handwriting SVGs go to `<import folder>/handwriting/<document>/`, one folder per
 * source, so a multi-page notepad does not scatter its pages among everything else.
 *
 * Transcription (opt-in, vision model) runs in the BACKGROUND: the note + SVG are
 * written immediately with a placeholder per page, and each page's transcript is
 * patched in when it returns. That keeps a slow model from stalling the folder
 * scan (which imports files one after another).
 *
 * Parsing goes through the pdf.js + pdf-lib engine when it can be loaded (desktop), falling
 * back to the dependency-free regex parser (handwriting only) otherwise.
 */

import { App, Notice, TFile } from "obsidian";
import { BooxSyncSettings } from "../settings";
import { BooxPage } from "../parser/boox-pdf-types";
import { parseBooxPdf } from "../parser/parse-boox-pdf";
import { classifyBooxPdf, isPrintedPage } from "../parser/classify";
import { loadPdfEngine } from "../parser/load-pdf-engine";
import { renderStrokesSvg } from "./render-svg";
import {
	ensureFolder,
	writeUnique,
	writeUniqueBinary,
	hashContent,
	ImportResult,
	fileNameOf,
	reportImport,
	skip,
} from "./import";
import { sanitizeFileName } from "./render-note";
import { TxSource, transcribeHandwriting, transcriptionModelLabel } from "../transcribe/transcribe-handwriting";
import { t } from "../i18n";

/** Strip a file extension and the Boox non-breaking space from a display name. */
function baseName(sourceLabel: string): string {
	return sanitizeFileName(sourceLabel.replace(/\.[^.]+$/, "").replace(/ /g, " "));
}

// ---------------------------------------------------------------------------
// Per-page handwriting block (patchable in place by the background transcriber)
// ---------------------------------------------------------------------------

// Invisible Obsidian comments delimit each page's block so the background job can
// find and replace exactly that page's content once transcription returns.
const txStart = (i: number): string => `%%boox-tx:${i}%%`;
const txEnd = (i: number): string => `%%/boox-tx:${i}%%`;

interface BlockState {
	transcript?: string;
	model?: string;
	recognizedText?: string;
	pending?: boolean;
	failed?: string;
}

/** Render one handwriting page's block, wrapped in the patch anchors. */
function pageBlock(index: number, svgFileName: string, s: BlockState): string {
	const out = [txStart(index)];
	if (s.transcript) {
		// Transcription is the readable body; the SVG is evidence below it.
		out.push(
			s.transcript,
			"",
			`> [!quote]- ${t("note.txQuote", { model: s.model ?? "" })}`,
			`> ![[${svgFileName}]]`
		);
	} else {
		out.push(`![[${svgFileName}]]`, "");
		if (s.pending) {
			out.push(`> [!note]- ${t("note.txPending")}`, `> ${t("note.txPendingBody")}`);
		} else if (s.failed) {
			out.push(`> [!warning]- ${t("note.txFailed", { error: s.failed })}`, `> ${t("note.txFailedBody")}`);
		} else if (s.recognizedText) {
			out.push(
				`> [!note]- ${t("note.ocrDraft")}`,
				`> ${t("note.ocrDraftBody")}`,
				">",
				...s.recognizedText.split("\n").map((l) => `> ${l}`)
			);
		}
	}
	out.push(txEnd(index));
	return out.join("\n");
}

/** Replace page `index`'s block in an already-written note. No-op if it's gone. */
async function patchPage(app: App, notePath: string, index: number, block: string): Promise<void> {
	const file = app.vault.getAbstractFileByPath(notePath);
	if (!(file instanceof TFile)) return;
	const content = await app.vault.read(file);
	const start = content.indexOf(txStart(index));
	const endTok = content.indexOf(txEnd(index));
	if (start === -1 || endTok === -1) return;
	const end = endTok + txEnd(index).length;
	await app.vault.modify(file, content.slice(0, start) + block + content.slice(end));
}

interface TxJob {
	index: number;
	source: TxSource;
	svgFileName: string;
	recognizedText?: string;
}

/**
 * Transcribe each page in the background and patch its block in. Fire-and-forget:
 * the caller has already written the note and returned, so the scan is not blocked.
 */
function scheduleTranscription(app: App, settings: BooxSyncSettings, notePath: string, jobs: TxJob[]): void {
	void (async () => {
		let anyOk = false;
		for (const job of jobs) {
			try {
				const transcript = await transcribeHandwriting(job.source, settings, app);
				await patchPage(
					app,
					notePath,
					job.index,
					pageBlock(job.index, job.svgFileName, { transcript, model: transcriptionModelLabel(settings) })
				);
				anyOk = true;
			} catch (e) {
				// Downgrade to the device OCR draft + a visible failure marker.
				await patchPage(
					app,
					notePath,
					job.index,
					pageBlock(job.index, job.svgFileName, {
						recognizedText: job.recognizedText,
						failed: (e as Error).message,
					})
				);
			}
		}
		new Notice(t(anyOk ? "notice.txDone" : "notice.txFailed", { name: fileNameOf(notePath) }));
	})();
}

// ---------------------------------------------------------------------------
// Re-transcribe an already-imported note in place (no source PDF needed)
// ---------------------------------------------------------------------------

interface RetxJob {
	index: number;
	source: TxSource;
	svgFileName: string;
}

/**
 * The source PDF an annotated-document note links to in its `pdf:` frontmatter, or
 * null (notepads keep no PDF; the user may also have moved or deleted it).
 */
async function linkedPdf(app: App, file: TFile): Promise<Uint8Array | null> {
	const fm = app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | undefined;
	const raw = typeof fm?.pdf === "string" ? fm.pdf : "";
	const link = raw.replace(/^\[\[|\]\]$/g, "").split("|")[0].trim();
	if (!link) return null;
	const pdf = app.metadataCache.getFirstLinkpathDest(link, file.path);
	if (!(pdf instanceof TFile)) return null;
	return new Uint8Array(await app.vault.readBinary(pdf));
}

/**
 * Rebuild the transcription jobs from an existing note. Each page's block still
 * embeds its SVG, so a notepad can be re-run straight from the vault — its throwaway
 * source PDF is not needed. An annotated-document note links its copied PDF, so its
 * pages are re-rendered with the printed context, exactly as on import.
 */
async function collectRetxJobs(app: App, file: TFile): Promise<RetxJob[]> {
	const content = await app.vault.read(file);
	const pdf = await linkedPdf(app, file);
	const jobs: RetxJob[] = [];
	const seen = new Set<number>();
	const re = /%%boox-tx:(\d+)%%/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(content))) {
		const index = Number(m[1]);
		if (seen.has(index)) continue;
		seen.add(index);

		const start = content.indexOf(txStart(index));
		const end = content.indexOf(txEnd(index));
		if (start === -1 || end === -1) continue;
		const block = content.slice(start, end);

		const svgMatch = block.match(/!\[\[([^\]]+?\.svg)\]\]/);
		if (!svgMatch) continue;
		const svgFile = app.metadataCache.getFirstLinkpathDest(svgMatch[1], file.path);
		if (!(svgFile instanceof TFile)) continue;

		const svg = await app.vault.read(svgFile);
		const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
		if (!vb) continue;
		const mediaBox = { width: Number(vb[1]), height: Number(vb[2]) };
		jobs.push({
			index,
			source: pdf ? { kind: "page", pdf, pageIndex: index, svg, mediaBox } : { kind: "ink", svg, mediaBox },
			svgFileName: svgFile.name,
		});
	}
	return jobs;
}

/**
 * Re-transcribe every handwriting page in an existing note, in place. Runs in the
 * background and patches each page's block as its transcript returns. A page that
 * fails is left exactly as it was — never overwritten with an error. Returns the
 * number of pages queued (0 if the note has no handwriting blocks).
 */
export async function retranscribeActiveNote(
	app: App,
	settings: BooxSyncSettings,
	file: TFile
): Promise<number> {
	const jobs = await collectRetxJobs(app, file);
	if (jobs.length === 0) return 0;

	const notePath = file.path;
	void (async () => {
		let anyOk = false;
		for (const job of jobs) {
			// Snapshot the current block so a failure restores it byte-for-byte.
			const original = await readBlock(app, notePath, job.index);
			await patchPage(app, notePath, job.index, pageBlock(job.index, job.svgFileName, { pending: true }));
			try {
				const transcript = await transcribeHandwriting(job.source, settings, app);
				await patchPage(
					app,
					notePath,
					job.index,
					pageBlock(job.index, job.svgFileName, { transcript, model: transcriptionModelLabel(settings) })
				);
				anyOk = true;
			} catch (e) {
				if (original !== null) await patchPage(app, notePath, job.index, original);
				else
					await patchPage(
						app,
						notePath,
						job.index,
						pageBlock(job.index, job.svgFileName, { failed: (e as Error).message })
					);
			}
		}
		new Notice(t(anyOk ? "notice.txDone" : "notice.txFailed", { name: fileNameOf(notePath) }));
	})();
	return jobs.length;
}

/** Read one page block (anchors included) so it can be restored verbatim on failure. */
async function readBlock(app: App, notePath: string, index: number): Promise<string | null> {
	const file = app.vault.getAbstractFileByPath(notePath);
	if (!(file instanceof TFile)) return null;
	const content = await app.vault.read(file);
	const start = content.indexOf(txStart(index));
	const endTok = content.indexOf(txEnd(index));
	if (start === -1 || endTok === -1) return null;
	return content.slice(start, endTok + txEnd(index).length);
}

/**
 * Build a page block for immediate writing + (if enabled) queue its transcription.
 * `pdf` is the source document for an annotated-document page: then the page is
 * transcribed from its rendering, and its text layer is NOT offered as an "OCR draft
 * of the handwriting" — on a printed page that layer is the print, not the ink.
 */
function preparePage(
	settings: BooxSyncSettings,
	page: BooxPage,
	svg: string,
	svgFileName: string,
	jobs: TxJob[],
	pdf?: Uint8Array
): string {
	const draft = pdf || isPrintedPage(page) ? undefined : page.recognizedText || undefined;
	if (settings.transcribeHandwriting) {
		const source: TxSource = pdf
			? { kind: "page", pdf, pageIndex: page.index, svg, mediaBox: page.mediaBox }
			: { kind: "ink", svg, mediaBox: page.mediaBox };
		jobs.push({ index: page.index, source, svgFileName, recognizedText: draft });
		return pageBlock(page.index, svgFileName, { pending: true });
	}
	return pageBlock(page.index, svgFileName, { recognizedText: draft });
}

/** Per-source SVG folder: `<import folder>/handwriting/<document>`. */
function svgFolderFor(settings: BooxSyncSettings, base: string): string {
	return `${settings.importFolder}/handwriting/${base}`;
}

// ---------------------------------------------------------------------------
// Type 1 — handwriting notepad (SVG per page, PDF discarded)
// ---------------------------------------------------------------------------

async function importNotepad(
	app: App,
	settings: BooxSyncSettings,
	inkPages: BooxPage[],
	base: string,
	sourceLabel: string,
	pageCount: number
): Promise<string[]> {
	const svgFolder = svgFolderFor(settings, base);
	await ensureFolder(app, svgFolder);

	const multi = inkPages.length > 1;
	const created: string[] = [];
	const jobs: TxJob[] = [];
	const body = [`# ${base}`, ""];

	for (const page of inkPages) {
		const svg = renderStrokesSvg(page);
		const svgPath = await writeUnique(app, svgFolder, multi ? `${base}-p${page.index + 1}` : base, svg, "svg");
		created.push(svgPath);
		if (multi) body.push(`## ${t("note.pageHeading", { n: page.index + 1 })}`, "");
		body.push(preparePage(settings, page, svg, fileNameOf(svgPath), jobs), "");
	}

	const fm = [
		"---",
		`title: "${base.replace(/"/g, "'")}"`,
		"source: Onyx Boox (handwriting)",
		`source_file: "${sourceLabel.replace(/"/g, "'")}"`,
		`strokes: ${inkPages.reduce((n, p) => n + p.strokes.length, 0)}`,
		`pages: ${pageCount}`,
		"---",
		"",
	];

	const notePath = await writeUnique(app, settings.importFolder, base, fm.join("\n") + body.join("\n"), "md");
	created.unshift(notePath);
	if (jobs.length) scheduleTranscription(app, settings, notePath, jobs);
	return created;
}

// ---------------------------------------------------------------------------
// Type 2 — annotated document (PDF copied in, companion note deep-links to it)
// ---------------------------------------------------------------------------

async function importAnnotatedDocument(
	app: App,
	settings: BooxSyncSettings,
	bytes: Uint8Array,
	annotatedPages: BooxPage[],
	base: string,
	sourceLabel: string,
	pageCount: number
): Promise<string[]> {
	// Copy the source PDF into the vault so the deep-links resolve.
	await ensureFolder(app, settings.pdfAttachmentFolder);
	const pdfPath = await writeUniqueBinary(app, settings.pdfAttachmentFolder, base, bytes.slice().buffer, "pdf");
	const pdfName = fileNameOf(pdfPath);
	const created: string[] = [pdfPath];

	const svgFolder = svgFolderFor(settings, base);
	if (annotatedPages.some((p) => p.strokes.length > 0)) await ensureFolder(app, svgFolder);

	const highlightCount = annotatedPages.reduce((n, p) => n + p.highlights.length, 0);
	const multi = annotatedPages.length > 1;
	const jobs: TxJob[] = [];

	const body = [`# ${base}`, ""];
	for (const page of annotatedPages) {
		const n = page.index + 1;
		if (multi) body.push(`## ${t("note.pageHeading", { n })}`, "");

		for (const h of page.highlights) {
			body.push(...h.text.split("\n").map((l) => `> ${l}`), "");
		}
		if (page.strokes.length > 0) {
			const svg = renderStrokesSvg(page);
			const svgPath = await writeUnique(app, svgFolder, `${base}-p${n}`, svg, "svg");
			created.push(svgPath);
			body.push(preparePage(settings, page, svg, fileNameOf(svgPath), jobs, bytes), "");
		}

		// Native Obsidian PDF page deep-link — jumps to the page in the copied PDF. Every
		// annotated page gets one: handwriting on a form only makes sense beside the form.
		body.push(`[[${pdfName}#page=${n}|${t("note.pdfLink", { n })}]]`, "");
	}

	const fm = [
		"---",
		`title: "${base.replace(/"/g, "'")}"`,
		"source: Onyx Boox (annotated document)",
		`source_file: "${sourceLabel.replace(/"/g, "'")}"`,
		`pdf: "[[${pdfName}]]"`,
		`highlights: ${highlightCount}`,
		`strokes: ${annotatedPages.reduce((k, p) => k + p.strokes.length, 0)}`,
		`pages: ${pageCount}`,
		"---",
		"",
	];

	const notePath = await writeUnique(app, settings.importFolder, base, fm.join("\n") + body.join("\n"), "md");
	created.unshift(notePath);
	if (jobs.length) scheduleTranscription(app, settings, notePath, jobs);
	return created;
}

// ---------------------------------------------------------------------------

/** Parse a BOOX PDF, classify it, and write the matching note(s). */
export async function importBooxPdf(
	app: App,
	settings: BooxSyncSettings,
	bytes: Uint8Array,
	sourceLabel: string,
	persistHashes: () => Promise<void>,
	manifestDir?: string
): Promise<ImportResult> {
	const hash = hashContent(new TextDecoder("latin1").decode(bytes));
	if (settings.skipAlreadyImported && settings.processedHashes.includes(hash)) {
		return skip("alreadyImported");
	}

	const engine = await loadPdfEngine(app, manifestDir);
	const doc = await parseBooxPdf(bytes, { engine });

	const kind = classifyBooxPdf(doc);
	if (kind === "empty") return skip("noAnnotations");

	await ensureFolder(app, settings.importFolder);
	const base = baseName(sourceLabel);

	let created: string[];
	if (kind === "document") {
		const annotatedPages = doc.pages.filter((p) => p.highlights.length > 0 || p.strokes.length > 0);
		created = await importAnnotatedDocument(app, settings, bytes, annotatedPages, base, sourceLabel, doc.pageCount);
	} else {
		const inkPages = doc.pages.filter((p) => p.strokes.length > 0);
		created = await importNotepad(app, settings, inkPages, base, sourceLabel, doc.pageCount);
	}

	settings.processedHashes.push(hash);
	await persistHashes();
	return { created, skipped: false };
}

/**
 * Convenience wrapper with a user-facing Notice. `quietIfAlreadyImported` is set by
 * the automatic paths (watcher, poll, scan): after every Obsidian start the first
 * poll touches each file in the watch folder again, and the hash dedup correctly
 * skips them — announcing that for every old file was pure noise. Manual imports
 * (command, file menu) keep reporting it; other skip reasons are always reported.
 */
export async function importBooxPdfWithNotice(
	app: App,
	settings: BooxSyncSettings,
	bytes: Uint8Array,
	sourceLabel: string,
	persistHashes: () => Promise<void>,
	manifestDir?: string,
	quietIfAlreadyImported = false
): Promise<ImportResult> {
	const result = await importBooxPdf(app, settings, bytes, sourceLabel, persistHashes, manifestDir);
	reportImport(result, sourceLabel, "pdf", quietIfAlreadyImported);
	return result;
}
