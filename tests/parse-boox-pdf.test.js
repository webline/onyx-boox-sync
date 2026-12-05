/*
 * BOOX handwriting PDF parser tests.
 *
 * Runs against a real device export kept locally at tests/fixtures/merkzettel.pdf
 * (gitignored — personal content). Tests skip cleanly when the fixture is absent,
 * so CI / a fresh clone still passes.
 *
 * Two backends are covered:
 *  - the dependency-free regex fallback (bundled from source, always runnable), and
 *  - the pdf.js + pdf-lib engine (bundled from source; pdf.js runs on its worker,
 *    pointed at the copy in node_modules).
 */

import assert from "node:assert";
import { test } from "node:test";
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import { writeFileSync, mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FIXTURE = new URL("./fixtures/merkzettel.pdf", import.meta.url);
const hasFixture = existsSync(FIXTURE);
const ANNOTATED = new URL("./fixtures/annotated.pdf", import.meta.url);
const hasAnnotated = existsSync(ANNOTATED);
const PDFJS_WORKER = join(process.cwd(), "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs");

/** Bundle the given source exports from the project and import the result. */
async function bundleFromSource(exports, prefix) {
	const result = await build({
		stdin: { contents: exports, resolveDir: process.cwd(), sourcefile: "entry.ts", loader: "ts" },
		bundle: true,
		format: "esm",
		platform: "node",
		write: false,
	});
	const dir = mkdtempSync(join(tmpdir(), prefix));
	const file = join(dir, "mod.mjs");
	writeFileSync(file, result.outputFiles[0].text);
	return import(pathToFileURL(file).href);
}

/** Bundle the pdf.js + pdf-lib engine from source and point pdf.js at its worker. */
async function loadEngine() {
	const mod = await bundleFromSource(
		`export { parseBooxPdfLib, setPdfWorkerSrc, dehyphenate } from "./src/parser/pdfjs-engine";`,
		"boox-engine-"
	);
	mod.setPdfWorkerSrc(pathToFileURL(PDFJS_WORKER).href);
	return mod;
}

/** Bundle the pure-JS (regex + render) surface from source and import it. */
function loadFallback() {
	return bundleFromSource(
		`export { isBooxPdf, parseBooxPdf, parseBooxPdfRegex } from "./src/parser/parse-boox-pdf";
		 export { renderStrokesSvg } from "./src/importer/render-svg";`,
		"boox-pdf-"
	);
}

function readFixture() {
	return new Uint8Array(readFileSync(FIXTURE));
}

test("regex fallback: strokes → SVG + partial OCR", { skip: hasFixture ? false : "no local fixture" }, async () => {
	const { isBooxPdf, parseBooxPdfRegex, renderStrokesSvg } = await loadFallback();
	const bytes = readFixture();

	assert.equal(isBooxPdf(bytes), true, "recognized as BOOX PDF");

	const doc = await parseBooxPdfRegex(bytes);
	assert.equal(doc.pageCount, 1);
	const page = doc.pages[0];
	assert.equal(page.mediaBox.width, 1650);
	assert.equal(page.mediaBox.height, 2200);
	assert.equal(page.strokes.length, 109, "all 109 handwriting strokes extracted");
	assert.ok(page.strokes.every((s) => s.segments.length > 0), "every stroke has segments");
	assert.deepEqual(page.highlights, [], "regex fallback exposes no highlights");
	assert.match(page.recognizedText, /Codebook/, "partial OCR recovered");

	const svg = renderStrokesSvg(page);
	assert.match(svg, /viewBox="0 0 1650 2200"/);
	assert.equal((svg.match(/<path /g) ?? []).length, 109);
});

test("router falls back to regex when no engine is given", { skip: hasFixture ? false : "no local fixture" }, async () => {
	const { parseBooxPdf } = await loadFallback();
	const doc = await parseBooxPdf(readFixture());
	assert.equal(doc.pages[0].strokes.length, 109);
});

test(
	"pdf.js/pdf-lib engine: per-page model matches the fixture",
	{ skip: hasFixture ? false : "no local fixture" },
	async () => {
		const { parseBooxPdfLib } = await loadEngine();
		const { renderStrokesSvg } = await loadFallback();
		const doc = await parseBooxPdfLib(readFixture());

		assert.equal(doc.pageCount, 1);
		const page = doc.pages[0];
		assert.equal(page.mediaBox.width, 1650);
		assert.equal(page.mediaBox.height, 2200);
		assert.equal(page.strokes.length, 109, "all 109 strokes via pdf-lib");
		assert.ok(page.strokes.every((s) => s.kind === "handwriting"), "black ink classified as handwriting");
		assert.deepEqual(page.highlights, [], "notepad has no highlights");
		assert.match(page.recognizedText, /Codebook/, "text layer recovered via pdf.js");

		const svg = renderStrokesSvg(page);
		assert.equal((svg.match(/<path /g) ?? []).length, 109);
	}
);

test(
	"pdf.js/pdf-lib engine: annotated document → verbatim highlights (Type 2)",
	{ skip: hasAnnotated ? false : "no annotated fixture" },
	async () => {
		const { parseBooxPdfLib } = await loadEngine();
		const doc = await parseBooxPdfLib(new Uint8Array(readFileSync(ANNOTATED)));

		const highlights = doc.pages.flatMap((p) => p.highlights);
		const strokes = doc.pages.reduce((n, p) => n + p.strokes.length, 0);
		assert.ok(highlights.length >= 2, "recovered the document's highlights");
		assert.equal(strokes, 0, "annotated document has no handwriting strokes");

		const joined = highlights.map((h) => h.text).join(" | ");
		assert.match(joined, /FernUniversität/, "highlight text recovered verbatim (with umlaut)");
		assert.match(joined, /Abschlussarbeit/);
		assert.ok(highlights.every((h) => /^#[0-9a-f]{6}$/.test(h.color)), "each highlight carries a colour");
	}
);

test("isBooxPdf: rejects a non-PDF", async () => {
	const { isBooxPdf } = await loadFallback();
	assert.equal(isBooxPdf(new Uint8Array([0x68, 0x69])), false);
});

test("dehyphenate: joins soft hyphenation, keeps real compounds and other dashes", async () => {
	const { dehyphenate } = await loadEngine();
	// soft hyphenation (lowercase continuation) → joined
	assert.equal(
		dehyphenate("Der Nationalismus ist ein poli- tisches Programm, historisch gese- hen, jung."),
		"Der Nationalismus ist ein politisches Programm, historisch gesehen, jung."
	);
	// real compound (uppercase continuation) → hyphen kept, wrap space dropped
	assert.equal(dehyphenate("die Nord- Süd-Achse"), "die Nord-Süd-Achse");
	assert.equal(dehyphenate("per E- Mail"), "per E-Mail");
	// left untouched: punctuation dash, number range, inline compound
	assert.equal(dehyphenate("A und B - C"), "A und B - C");
	assert.equal(dehyphenate("Seiten 10-20"), "Seiten 10-20");
	assert.equal(dehyphenate("E-Mail und E-Book"), "E-Mail und E-Book");
});
