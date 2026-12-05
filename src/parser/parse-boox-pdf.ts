/*
 * Onyx Boox Sync — BOOX (NeoPdf) PDF parser: engine router + regex fallback.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * The primary engine is pdf.js + pdf-lib (src/parser/pdfjs-engine.ts, bundled into
 * main.js) — it gives per-page annotations, exact highlight text and colour
 * classification. pdf.js needs a worker, so it is wired up on desktop only.
 *
 * This module is the environment-neutral router. It runs the injected engine when
 * one is available and falls back to a dependency-free, pure-JS regex parser
 * (raw byte scanning + the web-standard DecompressionStream — no Node zlib, so it
 * also runs on mobile) that recovers `#ONYX-STROKE` handwriting strokes
 * and the partial on-device OCR text — the path used if the engine fails to load.
 * See docs/boox-pdf-format.md for the format.
 */

import { BooxPage, BooxPdfDocument, BooxPdfEngine, BooxStroke } from "./boox-pdf-types";
import { parseStrokeAppearance } from "./stroke-appearance";

const latin1Decoder = new TextDecoder("latin1");

/** 1:1 byte↔char view so regex offsets map straight back to the buffer. */
function latin1(bytes: Uint8Array): string {
	return latin1Decoder.decode(bytes);
}

/**
 * Inflate a FlateDecode (zlib) stream with the web-standard DecompressionStream,
 * available in Electron, mobile WebViews and Node ≥ 18 alike.
 */
async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
	const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Inflate the stream body of object `num`. Returns "" if it has none / fails. */
async function inflateObject(bytes: Uint8Array, bin: string, num: number): Promise<string> {
	const objIdx = bin.search(new RegExp(`\\b${num} 0 obj`));
	if (objIdx === -1) return "";
	const streamKw = bin.indexOf("stream", objIdx);
	const endObj = bin.indexOf("endobj", objIdx);
	if (streamKw === -1 || (endObj !== -1 && streamKw > endObj)) return "";
	let start = streamKw + "stream".length;
	// Stream data follows a CR and/or LF after the keyword.
	if (bytes[start] === 0x0d) start++;
	if (bytes[start] === 0x0a) start++;
	let end = bin.indexOf("endstream", start);
	// The EOL before `endstream` is not part of the data; DecompressionStream, unlike
	// Node's zlib, rejects any trailing bytes after the compressed stream.
	while (end > start && (bytes[end - 1] === 0x0a || bytes[end - 1] === 0x0d)) end--;
	try {
		return latin1Decoder.decode(await inflate(bytes.slice(start, end)));
	} catch {
		return "";
	}
}

// ---------------------------------------------------------------------------
// OCR text layer (partial) via /ToUnicode CMaps
// ---------------------------------------------------------------------------

async function toUnicodeMap(bytes: Uint8Array, bin: string, fontObjNum: number): Promise<Map<number, string>> {
	const map = new Map<number, string>();
	const fontIdx = bin.search(new RegExp(`\\b${fontObjNum} 0 obj`));
	if (fontIdx === -1) return map;
	const dict = bin.slice(fontIdx, fontIdx + 1500);
	const tu = dict.match(/\/ToUnicode (\d+) 0 R/);
	if (!tu) return map;

	const cmap = await inflateObject(bytes, bin, +tu[1]);
	if (!cmap) return map;

	const hexToUtf16 = (hex: string): string => {
		let s = "";
		for (let i = 0; i + 4 <= hex.length; i += 4) s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
		return s;
	};

	for (const blk of cmap.match(/beginbfchar([\s\S]*?)endbfchar/g) ?? []) {
		const pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
		let p: RegExpExecArray | null;
		while ((p = pairRe.exec(blk))) map.set(parseInt(p[1], 16), hexToUtf16(p[2]));
	}
	for (const blk of cmap.match(/beginbfrange([\s\S]*?)endbfrange/g) ?? []) {
		const rngRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
		let r: RegExpExecArray | null;
		while ((r = rngRe.exec(blk))) {
			const lo = parseInt(r[1], 16);
			const hi = parseInt(r[2], 16);
			const base = parseInt(r[3], 16);
			for (let i = 0; lo + i <= hi; i++) map.set(lo + i, String.fromCharCode(base + i));
		}
	}
	return map;
}

async function decodeTextLayer(bytes: Uint8Array, bin: string): Promise<string> {
	// Font resource name (/FXF1...) → font object number, from the page resources.
	const fonts = new Map<string, number>();
	const fontRefRe = /\/(FXF1\w+)\s+(\d+)\s+0\s+R/g;
	let fr: RegExpExecArray | null;
	while ((fr = fontRefRe.exec(bin))) fonts.set(fr[1], +fr[2]);
	if (fonts.size === 0) return "";

	const cmapCache = new Map<string, Map<number, string>>();
	const pieces: string[] = [];

	// Each invisible-text annotation is its own object with a `<hex> Tj` show op.
	const objRe = /\b(\d+) 0 obj/g;
	const seen = new Set<number>();
	let om: RegExpExecArray | null;
	while ((om = objRe.exec(bin))) {
		const num = +om[1];
		if (seen.has(num)) continue;
		seen.add(num);
		const content = await inflateObject(bytes, bin, num);
		if (!content || !content.includes(" Tj")) continue;
		const fontName = content.match(/\/(FXF1\w+)/);
		if (!fontName || !fonts.has(fontName[1])) continue;

		if (!cmapCache.has(fontName[1])) {
			cmapCache.set(fontName[1], await toUnicodeMap(bytes, bin, fonts.get(fontName[1])!));
		}
		const cmap = cmapCache.get(fontName[1])!;

		const tjRe = /<([0-9A-Fa-f]+)>\s*Tj/g;
		let t: RegExpExecArray | null;
		while ((t = tjRe.exec(content))) {
			const hex = t[1];
			let s = "";
			for (let i = 0; i + 4 <= hex.length; i += 4) s += cmap.get(parseInt(hex.slice(i, i + 4), 16)) ?? "";
			if (s) pieces.push(s);
		}
	}
	return pieces.join("").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------

/** Heuristic: is this a BOOX (NeoPdf) handwriting PDF we know how to parse? */
export function isBooxPdf(bytes: Uint8Array): boolean {
	const head = latin1(bytes.slice(0, 4));
	if (head !== "%PDF") return false;
	const bin = latin1(bytes);
	return bin.includes("ONYX-STROKE") || bin.includes("NeoPdf") || bin.includes("com.onyx");
}

/**
 * Dependency-free fallback parser: `#ONYX-STROKE` strokes + partial OCR only, no
 * highlights, no `/Ink`, no per-page split (all strokes collapse onto one page).
 * Used only when the pdf.js/pdf-lib engine fails to load.
 */
export async function parseBooxPdfRegex(bytes: Uint8Array): Promise<BooxPdfDocument> {
	const bin = latin1(bytes);

	const mb = bin.match(/\/MediaBox\[\s*[\d.]+\s+[\d.]+\s+([\d.]+)\s+([\d.]+)/);
	const mediaBox = { width: mb ? +mb[1] : 0, height: mb ? +mb[2] : 0 };

	// Every ONYX-STROKE stamp → its /AP /N appearance object number.
	const strokes: BooxStroke[] = [];
	// The /AP ref precedes /Name within the same annotation dict; bound the gap so
	// the match can't run into the next annotation. (A plain [^)]*? breaks on the
	// ')' inside the /M(D:...) date that sits between them.)
	const apRe = /\/AP<<\/N (\d+) 0 R >>[\s\S]{0,300}?\/Name\/#23ONYX-STROKE/g;
	let a: RegExpExecArray | null;
	const seen = new Set<number>();
	while ((a = apRe.exec(bin))) {
		const num = +a[1];
		if (seen.has(num)) continue;
		seen.add(num);
		const stroke = parseStrokeAppearance(await inflateObject(bytes, bin, num));
		if (stroke) strokes.push(stroke);
	}

	const page: BooxPage = {
		index: 0,
		mediaBox,
		strokes,
		highlights: [],
		recognizedText: await decodeTextLayer(bytes, bin),
		// The fallback has no glyph positions, so it cannot tell print from OCR.
		printedTextChars: 0,
	};
	return { pages: [page], pageCount: 1 };
}

/**
 * Parse a BOOX PDF. Runs the injected engine (pdf.js/pdf-lib) when provided and
 * falls back to the pure-JS regex parser on absence or failure.
 */
export async function parseBooxPdf(
	bytes: Uint8Array,
	opts: { engine?: BooxPdfEngine } = {}
): Promise<BooxPdfDocument> {
	if (opts.engine) {
		try {
			return await opts.engine(bytes);
		} catch {
			// Fall through to the dependency-free parser.
		}
	}
	return parseBooxPdfRegex(bytes);
}
