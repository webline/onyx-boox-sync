/*
 * Onyx Boox Sync — import a BOOX PDF into the vault.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Two shapes, auto-classified (see docs/pdf-behavior.md):
 *
 *   - Type 1 "notepad" — only #ONYX-STROKE handwriting, no highlights. One note
 *     with the handwriting as SVG per page + transcription; the PDF is a throwaway
 *     container and is NOT copied into the vault.
 *   - Type 2 "annotated document" — carries /Highlight annotations. The PDF is the
 *     source: it is copied into the vault and a companion note links back into it
 *     with #page=N deep-links, quoting each highlight as real (searchable) text.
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
import { basename } from "path";
import { BooxSyncSettings } from "../settings";
import { BooxPage } from "../parser/boox-pdf-types";
import { parseBooxPdf } from "../parser/parse-boox-pdf";
import { loadPdfEngine } from "../parser/load-pdf-engine";
import { renderStrokesSvg } from "./render-svg";
import { ensureFolder, writeUnique, writeUniqueBinary, hashContent, ImportResult } from "./import";
import { sanitizeFileName } from "./render-note";
import { transcribeHandwriting, transcriptionModelLabel } from "../transcribe/transcribe-handwriting";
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
	svg: string;
	mediaBox: { width: number; height: number };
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
				const transcript = await transcribeHandwriting(job.svg, job.mediaBox, settings, app);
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
		new Notice(t(anyOk ? "notice.txDone" : "notice.txFailed", { name: basename(notePath) }));
	})();
}

/** Build a page block for immediate writing + (if enabled) queue its transcription. */
function preparePage(
	settings: BooxSyncSettings,
	page: BooxPage,
	svg: string,
	svgFileName: string,
	jobs: TxJob[]
): string {
	if (settings.transcribeHandwriting) {
		jobs.push({
			index: page.index,
			svg,
			mediaBox: page.mediaBox,
			svgFileName,
			recognizedText: page.recognizedText || undefined,
		});
		return pageBlock(page.index, svgFileName, { pending: true });
	}
	return pageBlock(page.index, svgFileName, { recognizedText: page.recognizedText || undefined });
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
	const svgFolder = `${settings.importFolder}/handwriting`;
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
		body.push(preparePage(settings, page, svg, basename(svgPath), jobs), "");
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
	const pdfName = basename(pdfPath);
	const created: string[] = [pdfPath];

	const svgFolder = `${settings.importFolder}/handwriting`;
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
		if (page.highlights.length > 0) {
			// Native Obsidian PDF page deep-link — jumps to the page in the copied PDF.
			body.push(`[[${pdfName}#page=${n}|${t("note.pdfLink", { n })}]]`, "");
		}

		if (page.strokes.length > 0) {
			const svg = renderStrokesSvg(page);
			const svgPath = await writeUnique(app, svgFolder, `${base}-p${n}`, svg, "svg");
			created.push(svgPath);
			body.push(preparePage(settings, page, svg, basename(svgPath), jobs), "");
		}
	}

	const fm = [
		"---",
		`title: "${base.replace(/"/g, "'")}"`,
		"source: Onyx Boox (annotated document)",
		`source_file: "${sourceLabel.replace(/"/g, "'")}"`,
		`pdf: "[[${pdfName}]]"`,
		`highlights: ${highlightCount}`,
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
		return { created: [], skipped: true, reason: t("reason.alreadyImported") };
	}

	const engine = await loadPdfEngine(app, manifestDir);
	const doc = await parseBooxPdf(bytes, { engine });

	const hasHighlights = doc.pages.some((p) => p.highlights.length > 0);
	const inkPages = doc.pages.filter((p) => p.strokes.length > 0);

	if (!hasHighlights && inkPages.length === 0) {
		return { created: [], skipped: true, reason: t("reason.noAnnotations") };
	}

	await ensureFolder(app, settings.importFolder);
	const base = baseName(sourceLabel);

	let created: string[];
	if (hasHighlights) {
		const annotatedPages = doc.pages.filter((p) => p.highlights.length > 0 || p.strokes.length > 0);
		created = await importAnnotatedDocument(app, settings, bytes, annotatedPages, base, sourceLabel, doc.pageCount);
	} else {
		created = await importNotepad(app, settings, inkPages, base, sourceLabel, doc.pageCount);
	}

	settings.processedHashes.push(hash);
	await persistHashes();
	return { created, skipped: false };
}

/** Convenience wrapper with a user-facing Notice. */
export async function importBooxPdfWithNotice(
	app: App,
	settings: BooxSyncSettings,
	bytes: Uint8Array,
	sourceLabel: string,
	persistHashes: () => Promise<void>,
	manifestDir?: string
): Promise<ImportResult> {
	const result = await importBooxPdf(app, settings, bytes, sourceLabel, persistHashes, manifestDir);
	if (result.skipped) {
		new Notice(t("notice.skipped", { label: sourceLabel, reason: result.reason ?? "" }));
	} else {
		new Notice(t("notice.importedPdf", { label: sourceLabel, count: result.created.length }));
	}
	return result;
}
