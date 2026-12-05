/*
 * Onyx Boox Sync — permissive PDF backend (pdf-lib + pdf.js) for BOOX PDFs.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Replaces the former mupdf backend. Two permissive libraries, split by strength:
 *
 *   - pdf-lib (MIT) does all the STRUCTURE: pages, media box, and every annotation
 *     via the raw object model — `/Ink` paths, `#ONYX-STROKE` stamp appearance
 *     streams, and `/Highlight` QuadPoints + colour.
 *   - pdf.js (Apache-2.0) does only POSITIONED TEXT: the page text layer, which
 *     gives the page's recognized text and the exact text under each highlight
 *     (QuadPoints ∩ glyph positions).
 *
 * Both are plain JS, so this bundles straight into main.js — no WASM, no ESM
 * sidecar. Everything stays in PDF-native space (bottom-left origin), which is what
 * the stroke model and SVG renderer expect, so no Y-flipping is needed: pdf-lib's
 * raw InkList, the stamp appearance streams, and pdf.js text positions all agree.
 *
 * Two handwriting formats: older Boox exports use `#ONYX-STROKE` stamps (strokes in
 * the appearance stream); newer exports use standard `/Ink` annotations (an InkList
 * of point paths). Both become strokes here.
 */

import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFRawStream,
	decodePDFRawStream,
} from "pdf-lib";
import { BooxPage, BooxPdfDocument, BooxPdfHighlight, BooxStroke, StrokeSegment } from "./boox-pdf-types";
import { parseStrokeAppearance, classifyStroke } from "./stroke-appearance";

const latin1 = new TextDecoder("latin1");

/**
 * Point pdf.js at its worker as a URL. The test harness uses this with the worker
 * file path; the plugin uses `setPdfWorkerPort` instead (see below).
 */
export function setPdfWorkerSrc(src: string): void {
	(pdfjs.GlobalWorkerOptions as { workerSrc: string }).workerSrc = src;
}

/**
 * Hand pdf.js a ready-made worker port. The plugin builds a blob module worker
 * from the worker code inlined into main.js and passes it here, so nothing has to
 * be located on disk (Obsidian never ships extra release assets to users).
 */
export function setPdfWorkerPort(port: Worker): void {
	(pdfjs.GlobalWorkerOptions as { workerPort: Worker }).workerPort = port;
}

/** A text run from pdf.js, reduced to its centre in bottom-left page space. */
interface TextRun {
	str: string;
	cx: number;
	cy: number;
	y: number;
}

// ---------------------------------------------------------------------------
// Colour helpers — a PDF colour array (1 or 3 components, 0..1) → hex / rgb.
// ---------------------------------------------------------------------------

function rgbTriple(c: number[] | null): [number, number, number] {
	if (!c || c.length === 0) return [0, 0, 0];
	if (c.length === 1) return [c[0], c[0], c[0]];
	if (c.length >= 3) return [c[0], c[1], c[2]];
	return [0, 0, 0];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
	return (
		"#" +
		[r, g, b]
			.map((v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, "0"))
			.join("")
	);
}

// ---------------------------------------------------------------------------
// pdf-lib object-model access
// ---------------------------------------------------------------------------

/** Numbers of a (possibly indirect) PDF array, or []. */
function numArray(dict: PDFDict, key: string): number[] {
	const arr = dict.lookupMaybe(PDFName.of(key), PDFArray);
	if (!arr) return [];
	return arr.asArray().map((o) => (o instanceof PDFNumber ? o.asNumber() : NaN)).filter((n) => !Number.isNaN(n));
}

/** A name value, leading slash stripped and `#xx` escapes decoded, or "". */
function decodeName(dict: PDFDict, key: string): string {
	const s = dict.lookupMaybe(PDFName.of(key), PDFName);
	if (!s) return "";
	return s
		.asString()
		.replace(/^\//, "")
		.replace(/#([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
}

/** Annotation border width: `/BS<</W n>>`, else `/Border[_,_,w]`, else fallback. */
function borderWidth(dict: PDFDict, fallback = 2): number {
	const bs = dict.lookupMaybe(PDFName.of("BS"), PDFDict);
	if (bs) {
		const w = bs.lookupMaybe(PDFName.of("W"), PDFNumber);
		if (w) return w.asNumber();
	}
	const border = numArray(dict, "Border");
	if (border.length >= 3) return border[2];
	return fallback;
}

/** A standard `/Ink` annotation → one stroke. InkList is raw bottom-left already. */
function inkAnnotToStroke(dict: PDFDict, offset: { x: number; y: number }): BooxStroke | null {
	const inkList = dict.lookupMaybe(PDFName.of("InkList"), PDFArray);
	if (!inkList) return null;

	const segments: StrokeSegment[] = [];
	for (let p = 0; p < inkList.size(); p++) {
		const path = inkList.lookup(p);
		if (!(path instanceof PDFArray)) continue;
		const pts = path.asArray().map((o) => (o instanceof PDFNumber ? o.asNumber() : NaN));
		for (let i = 2; i + 1 < pts.length; i += 2) {
			const [ax, ay, bx, by] = [pts[i - 2], pts[i - 1], pts[i], pts[i + 1]];
			if ([ax, ay, bx, by].some(Number.isNaN)) continue;
			segments.push({ x1: ax - offset.x, y1: ay - offset.y, x2: bx - offset.x, y2: by - offset.y });
		}
	}
	if (segments.length === 0) return null;

	const rgb = rgbTriple(numArray(dict, "C"));
	return {
		segments,
		color: rgbToHex(rgb),
		width: borderWidth(dict) || 2,
		kind: classifyStroke(...rgb),
	};
}

/** The `/AP /N` appearance stream of an annotation, inflated to a latin1 string, or "". */
function appearanceStream(dict: PDFDict): string {
	try {
		const ap = dict.lookupMaybe(PDFName.of("AP"), PDFDict);
		if (!ap) return "";
		const n = ap.lookup(PDFName.of("N"));
		if (!(n instanceof PDFRawStream)) return "";
		return latin1.decode(decodePDFRawStream(n).decode());
	} catch {
		return "";
	}
}

// ---------------------------------------------------------------------------
// Highlight text — QuadPoints ∩ the pdf.js text layer
// ---------------------------------------------------------------------------

/** True if (cx,cy) falls in the union bbox of a highlight's quads (flat 8-number groups). */
function inQuads(cx: number, cy: number, quads: number[][]): boolean {
	for (const q of quads) {
		const xs = [q[0], q[2], q[4], q[6]];
		const ys = [q[1], q[3], q[5], q[7]];
		if (cx >= Math.min(...xs) && cx <= Math.max(...xs) && cy >= Math.min(...ys) && cy <= Math.max(...ys)) {
			return true;
		}
	}
	return false;
}

/**
 * Undo soft hyphenation from PDF line wraps. A word split as "poli-⏎tisches"
 * surfaces here as "poli- tisches"; join it when the continuation is lowercase (a
 * single wrapped word). When the continuation is uppercase we keep the hyphen — it
 * is almost certainly a real compound like "Nord-Süd" — but drop the wrap space.
 * The pattern only fires on `letter-‹space›letter`, so punctuation dashes ("a - b"),
 * number ranges ("10-20") and inline compounds ("E-Mail") are left untouched.
 */
export function dehyphenate(s: string): string {
	return s
		.replace(/(\p{L})-\s+(\p{Ll})/gu, "$1$2")
		.replace(/(\p{L})-\s+(\p{Lu})/gu, "$1-$2");
}

/** Text under a highlight, in reading order, with a space inserted at line wraps. */
function highlightText(runs: TextRun[], quads: number[][]): string {
	let out = "";
	let prevY: number | null = null;
	for (const r of runs) {
		if (!inQuads(r.cx, r.cy, quads)) continue;
		if (prevY !== null && Math.abs(r.y - prevY) > 4 && !/\s$/.test(out)) out += " ";
		out += r.str;
		prevY = r.y;
	}
	return dehyphenate(out.replace(/\s+/g, " ").trim());
}

/** Extract each page's text runs (centre in bottom-left space) via pdf.js. */
async function pageTextRuns(data: Uint8Array): Promise<TextRun[][]> {
	// pdf.js v6 dropped the `isEvalSupported` option (it no longer evals); we only
	// read text positions with font rendering disabled, so there is nothing to guard.
	const loadingTask = pdfjs.getDocument({
		data,
		useSystemFonts: false,
		// Fonts are irrelevant to positions; skip the (blocked) network fetch.
		disableFontFace: true,
	});
	const doc = await loadingTask.promise;
	try {
		const perPage: TextRun[][] = [];
		for (let i = 1; i <= doc.numPages; i++) {
			const page = await doc.getPage(i);
			const tc = await page.getTextContent();
			const runs: TextRun[] = [];
			for (const item of tc.items) {
				const it = item as { str?: string; transform?: number[]; width?: number; height?: number };
				if (!it.str || !it.transform) continue;
				const x = it.transform[4];
				const y = it.transform[5];
				runs.push({ str: it.str, cx: x + (it.width ?? 0) / 2, cy: y + (it.height ?? 0) / 2, y });
			}
			perPage.push(runs);
			page.cleanup();
		}
		return perPage;
	} finally {
		// v6: tear down via the loading task; PDFDocumentProxy.destroy() was removed.
		await loadingTask.destroy();
	}
}

// ---------------------------------------------------------------------------
// Printed text vs. device OCR
// ---------------------------------------------------------------------------

/**
 * Count the non-whitespace characters of text runs whose centre lies outside every
 * stroke's (padded) bounding box. A notepad's OCR layer is placed right over the
 * handwriting it transcribes, so it scores ~0; a printed form or handout scores in
 * the hundreds per page. Padding scales with the page because notepad exports use
 * device-pixel page sizes (≈1860×2480) while documents use points (595×842).
 */
export function countPrintedChars(
	runs: { str: string; cx: number; cy: number }[],
	strokes: BooxStroke[],
	mediaBox: { width: number; height: number }
): number {
	const pad = 0.015 * Math.max(mediaBox.width, mediaBox.height);
	const boxes = strokes.map((s) => {
		let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
		for (const g of s.segments) {
			x0 = Math.min(x0, g.x1, g.x2);
			y0 = Math.min(y0, g.y1, g.y2);
			x1 = Math.max(x1, g.x1, g.x2);
			y1 = Math.max(y1, g.y1, g.y2);
		}
		return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
	});
	let n = 0;
	for (const r of runs) {
		const onInk = boxes.some(([x0, y0, x1, y1]) => r.cx >= x0 && r.cx <= x1 && r.cy >= y0 && r.cy <= y1);
		if (!onInk) n += r.str.replace(/\s+/g, "").length;
	}
	return n;
}

// ---------------------------------------------------------------------------

/**
 * Parse a BOOX PDF into the per-page document model using pdf-lib (structure) and
 * pdf.js (text). Mirrors the former mupdf engine's output exactly.
 */
export async function parseBooxPdfLib(bytes: Uint8Array): Promise<BooxPdfDocument> {
	// pdf.js may detach its input buffer, so hand each library its own copy.
	const textRuns = await pageTextRuns(new Uint8Array(bytes));
	const doc = await PDFDocument.load(new Uint8Array(bytes), { updateMetadata: false });

	const pages: BooxPage[] = [];
	doc.getPages().forEach((page, index) => {
		const box = page.getMediaBox();
		const offset = { x: box.x, y: box.y };
		const mediaBox = { width: box.width, height: box.height };

		const strokes: BooxStroke[] = [];
		const highlights: BooxPdfHighlight[] = [];

		const annots = page.node.Annots();
		for (let a = 0; annots && a < annots.size(); a++) {
			const obj = annots.lookup(a);
			if (!(obj instanceof PDFDict)) continue;
			const dict = obj;
			const type = decodeName(dict, "Subtype");

			if (type === "Ink") {
				const stroke = inkAnnotToStroke(dict, offset);
				if (stroke) strokes.push(stroke);
			} else if (type === "Stamp") {
				// Onyx handwriting stamps carry /Name /#ONYX-STROKE (raw: /#23ONYX-STROKE).
				if (decodeName(dict, "Name") !== "#ONYX-STROKE") continue;
				const stroke = parseStrokeAppearance(appearanceStream(dict));
				if (stroke) strokes.push(stroke);
			} else if (type === "Highlight") {
				const flat = numArray(dict, "QuadPoints");
				if (flat.length < 8) continue;
				const quads: number[][] = [];
				for (let i = 0; i + 8 <= flat.length; i += 8) {
					quads.push(flat.slice(i, i + 8).map((v, k) => (k % 2 === 0 ? v - offset.x : v - offset.y)));
				}
				highlights.push({
					text: highlightText(textRuns[index] ?? [], quads),
					color: rgbToHex(rgbTriple(numArray(dict, "C"))),
					quads,
				});
			}
		}

		const recognizedText = dehyphenate(
			(textRuns[index] ?? [])
				.map((r) => r.str)
				.join(" ")
				.replace(/\s+/g, " ")
				.trim()
		);

		// Text runs are in raw page space; strokes have the media-box offset removed.
		const shifted = (textRuns[index] ?? []).map((r) => ({ str: r.str, cx: r.cx - offset.x, cy: r.cy - offset.y }));
		const printedTextChars = countPrintedChars(shifted, strokes, mediaBox);

		pages.push({ index, mediaBox, strokes, highlights, recognizedText, printedTextChars });
	});

	return { pages, pageCount: pages.length };
}

// ---------------------------------------------------------------------------
// Page rendering — the printed page WITH its annotations, for transcription
// ---------------------------------------------------------------------------

/** Minimal canvas surface pdf.js draws on (a DOM canvas, or @napi-rs/canvas in tests). */
export interface RenderCanvas {
	width: number;
	height: number;
	getContext(type: "2d"): unknown;
}

/**
 * Render page `pageIndex` (0-based) of `bytes` — printed content plus every
 * annotation appearance (Boox strokes, ticks, highlights) — onto a canvas whose
 * longer edge is `maxEdge` px. Used for annotated documents: a tick only means
 * something next to the option it ticks, so the model must see the page, not just
 * the ink. `makeCanvas` keeps this environment-neutral.
 */
export async function renderPdfPage<C extends RenderCanvas>(
	bytes: Uint8Array,
	pageIndex: number,
	maxEdge: number,
	makeCanvas: (width: number, height: number) => C
): Promise<C> {
	const loadingTask = pdfjs.getDocument({
		data: new Uint8Array(bytes),
		// Unlike the text pass, rendering needs real glyphs; fall back to system fonts
		// for non-embedded standard fonts (we ship no font data files).
		useSystemFonts: true,
	});
	try {
		const doc = await loadingTask.promise;
		const page = await doc.getPage(pageIndex + 1);
		const unit = page.getViewport({ scale: 1 });
		const viewport = page.getViewport({ scale: maxEdge / Math.max(unit.width, unit.height) });
		const canvas = makeCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
		const ctx = canvas.getContext("2d");
		await page.render({
			canvas: canvas as unknown as HTMLCanvasElement,
			canvasContext: ctx as CanvasRenderingContext2D,
			viewport,
			annotationMode: pdfjs.AnnotationMode.ENABLE,
		}).promise;
		page.cleanup();
		return canvas;
	} finally {
		await loadingTask.destroy();
	}
}
