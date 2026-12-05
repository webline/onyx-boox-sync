/*
 * What the vision model gets to see: document classification, the printed-text
 * measure, the ink crop for notepads, and the rendered page for documents.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import assert from "node:assert";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { bundleFromSource } from "./helpers/bundle.js";

const fixture = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const has = (name) => existsSync(fixture(name));
const bytesOf = (name) => new Uint8Array(readFileSync(fixture(name)));
const skipUnless = (name) => ({ skip: has(name) ? false : `no local fixture ${name}` });

const mod = await bundleFromSource(
	`export { classifyBooxPdf, PRINTED_PAGE_MIN_CHARS } from "./src/parser/classify";
	 export { countPrintedChars, renderPdfPage } from "./src/parser/pdfjs-engine";
	 export { cropSvgToInk } from "./src/transcribe/crop";
	 export { renderStrokesSvg } from "./src/importer/render-svg";
	 export { loadPdfEngine } from "./src/parser/load-pdf-engine";`,
	"boox-ocr-"
);
const parse = async (bytes) => (await mod.loadPdfEngine())(bytes);

const page = (o = {}) => ({
	index: 0,
	mediaBox: { width: 595, height: 842 },
	strokes: [],
	highlights: [],
	recognizedText: "",
	printedTextChars: 0,
	...o,
});
const stroke = (x, y) => ({ segments: [{ x1: x, y1: y, x2: x + 20, y2: y + 5 }], color: "#000000", width: 2, kind: "handwriting" });

test("classify: highlights → document, ink on print → document, ink on blank → notepad", () => {
	const { classifyBooxPdf, PRINTED_PAGE_MIN_CHARS } = mod;
	const doc = (pages) => ({ pages, pageCount: pages.length });
	assert.equal(classifyBooxPdf(doc([page({ highlights: [{ text: "x", color: "#ff0", quads: [] }] })])), "document");
	assert.equal(classifyBooxPdf(doc([page({ strokes: [stroke(1, 1)], printedTextChars: PRINTED_PAGE_MIN_CHARS })])), "document");
	assert.equal(classifyBooxPdf(doc([page({ strokes: [stroke(1, 1)], printedTextChars: 12 })])), "notepad");
	assert.equal(classifyBooxPdf(doc([page({ printedTextChars: 5000 })])), "empty", "print without marks is nothing to import");
});

test("countPrintedChars: text on the ink is OCR, text elsewhere is print", () => {
	const strokes = [stroke(100, 100)];
	const box = { width: 1000, height: 1000 };
	const runs = [
		{ str: "ocr of ink", cx: 110, cy: 102 }, // on the stroke
		{ str: "Printed  question", cx: 600, cy: 800 }, // far away
	];
	assert.equal(mod.countPrintedChars(runs, strokes, box), "Printedquestion".length);
});

test("engine measures real exports: notepads ≈ 0, form pages in the hundreds", skipUnless("merkzettel.pdf"), async () => {
	const notepad = await parse(bytesOf("merkzettel.pdf"));
	assert.equal(notepad.pages[0].printedTextChars, 0, "device OCR lies on the strokes");
	assert.equal(mod.classifyBooxPdf(notepad), "notepad");

	if (has("form.pdf")) {
		const form = await parse(bytesOf("form.pdf"));
		const inked = form.pages.filter((p) => p.strokes.length > 0);
		assert.equal(inked.length, 9);
		assert.ok(inked.every((p) => p.printedTextChars > 400), "every marked form page carries print");
		assert.ok(inked.every((p) => p.strokes.every((s) => s.kind === "penMark")), "orange pen = pen mark, not handwriting ink");
		assert.equal(mod.classifyBooxPdf(form), "document");
	}
});

test("cropSvgToInk: narrows the viewBox to the strokes plus a margin", () => {
	const svg = mod.renderStrokesSvg(page({ mediaBox: { width: 1000, height: 2000 }, strokes: [stroke(100, 1800)] }));
	const c = mod.cropSvgToInk(svg);
	// stroke spans x 100..120, SVG y = 2000-1805..2000-1800 = 195..200; margin 3 % of 2000 = 60
	assert.match(c.svg, /viewBox="40\.0 135\.0 140\.0 125\.0"/);
	assert.equal(c.width, 140);
	assert.equal(c.height, 125);
	assert.match(c.svg, /<rect x="40\.0" y="135\.0" width="140\.0" height="125\.0"/, "background follows the crop");
	assert.equal((c.svg.match(/<path /g) ?? []).length, 1, "strokes untouched");
});

test("cropSvgToInk: no strokes or no viewBox → page unchanged", () => {
	const empty = mod.renderStrokesSvg(page());
	assert.deepEqual(mod.cropSvgToInk(empty), { svg: empty, width: 595, height: 842 });
	assert.equal(mod.cropSvgToInk("<svg/>").svg, "<svg/>");
});

test("cropSvgToInk on a real short note gains resolution", skipUnless("notepad-multipage.pdf"), async () => {
	const doc = await parse(bytesOf("notepad-multipage.pdf"));
	const last = doc.pages[5]; // a few lines at the top of the page
	const c = mod.cropSvgToInk(mod.renderStrokesSvg(last));
	const gain = Math.max(last.mediaBox.width, last.mediaBox.height) / Math.max(c.width, c.height);
	assert.ok(gain > 1.3, `short note rendered ${gain.toFixed(2)}× larger at the same pixel budget`);
});

// The page render needs a canvas implementation; pdfjs-dist pulls @napi-rs/canvas in
// as an optional dependency. Skip if this platform did not get it.
let napiCanvas = null;
try {
	napiCanvas = createRequire(import.meta.url)("@napi-rs/canvas");
} catch {
	/* optional */
}

test(
	"renderPdfPage: form page rendered with print AND the orange pen marks",
	{ skip: !has("form.pdf") ? "no local fixture form.pdf" : !napiCanvas ? "no canvas implementation" : false },
	async () => {
		await mod.loadPdfEngine(); // points pdf.js at its worker
		// pdf.js expects the browser's canvas globals; Node gets them from @napi-rs/canvas.
		for (const k of ["Path2D", "DOMMatrix", "ImageData"]) globalThis[k] ??= napiCanvas[k];
		const canvas = await mod.renderPdfPage(bytesOf("form.pdf"), 1, 1024, (w, h) => napiCanvas.createCanvas(w, h));
		assert.equal(Math.max(canvas.width, canvas.height), 1024);
		const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
		let dark = 0;
		let orange = 0;
		for (let i = 0; i < data.length; i += 4) {
			const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
			if (r < 80 && g < 80 && b < 80) dark++;
			if (r > 200 && g > 30 && g < 140 && b < 60) orange++;
		}
		assert.ok(dark > 5000, `printed text rendered (${dark} dark px)`);
		assert.ok(orange > 500, `annotation appearances rendered (${orange} orange px)`);
	}
);
