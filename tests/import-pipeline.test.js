/*
 * End-to-end importer tests against an in-memory vault (tests/helpers/fake-app.js).
 *
 * Covers the 1.3.0 behaviour:
 *  - notepad vs. annotated-document classification (a pen-filled form is a document),
 *  - handwriting SVGs in a per-document subfolder (nested folder creation),
 *  - "already imported" stays quiet on automatic paths, loud on manual ones,
 *  - re-exports merge into the existing book note, frontmatter extras.
 *
 * PDF fixtures are personal exports kept locally (gitignored); tests that need one
 * skip cleanly without it.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import assert from "node:assert";
import { test, beforeEach } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { bundleFromSource } from "./helpers/bundle.js";
import { makeApp as makeVault, parseFrontmatter } from "./helpers/fake-app.js";

const fixture = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const has = (name) => existsSync(fixture(name));
const bytesOf = (name) => new Uint8Array(readFileSync(fixture(name)));
const skipUnless = (name) => ({ skip: has(name) ? false : `no local fixture ${name}` });

const mod = await bundleFromSource(
	`export { importBooxPdf, importBooxPdfWithNotice } from "./src/importer/import-pdf";
	 export { importRawExport, importRawWithNotice } from "./src/importer/import";
	 export { DEFAULT_SETTINGS } from "./src/settings";
	 export { setLanguage } from "./src/i18n";
	 export { TFile, TFolder } from "obsidian";`,
	"boox-pipeline-"
);
mod.setLanguage("en");
const makeApp = () => makeVault(mod);
// Background transcription jobs (no canvas/network here) report into the console.
console.warn = () => {};

/** Notices about imports only — background transcription notices may arrive late. */
const importNotices = () => globalThis.__notices.filter((n) => /imported|skipped|added/.test(n));

function settings(overrides = {}) {
	return { ...structuredClone(mod.DEFAULT_SETTINGS), processedHashes: [], ...overrides };
}
const persist = async () => {};

beforeEach(() => {
	globalThis.__notices = [];
});

test("notepad: note + SVG in a per-document handwriting folder", skipUnless("merkzettel.pdf"), async () => {
	const app = makeApp();
	const s = settings();
	const r = await mod.importBooxPdf(app, s, bytesOf("merkzettel.pdf"), "merkzettel.pdf", persist);

	assert.equal(r.skipped, false);
	assert.deepEqual(r.created, ["Boox/merkzettel.md", "Boox/handwriting/merkzettel/merkzettel.svg"]);
	assert.ok(app.folders.has("Boox/handwriting/merkzettel"), "nested folder created step by step");
	const note = app.text("Boox/merkzettel.md");
	assert.match(note, /source: Onyx Boox \(handwriting\)/);
	assert.match(note, /!\[\[merkzettel\.svg\]\]/, "embed by file name still resolves");
	assert.match(note, /Codebook/, "device OCR draft kept for a notepad");
	assert.ok(![...app.files.keys()].some((p) => p.endsWith(".pdf")), "notepad PDF is not copied");
});

test("multi-page notepad: every page's SVG lands in the same subfolder", skipUnless("notepad-multipage.pdf"), async () => {
	const app = makeApp();
	const r = await mod.importBooxPdf(app, settings(), bytesOf("notepad-multipage.pdf"), "Notizblock-2.pdf", persist);
	const svgs = r.created.filter((p) => p.endsWith(".svg"));
	assert.equal(svgs.length, 6);
	assert.ok(svgs.every((p) => p.startsWith("Boox/handwriting/Notizblock-2/Notizblock-2-p")));
});

test("pen-filled form is an annotated document: PDF kept, deep links, no print as OCR draft", skipUnless("form.pdf"), async () => {
	const app = makeApp();
	const s = settings();
	const label = "2026-11-11 Fragenkatalog Ist-Aufnahme Richter.pdf";
	const r = await mod.importBooxPdf(app, s, bytesOf("form.pdf"), label, persist);

	const base = "2026-11-11 Fragenkatalog Ist-Aufnahme Richter";
	assert.equal(r.created[0], `Boox/${base}.md`);
	assert.ok(app.files.has(`Anhänge/Boox/${base}.pdf`), "source PDF copied for the deep links");
	const note = app.text(`Boox/${base}.md`);
	const { fm } = parseFrontmatter(note);
	assert.equal(fm.source, "Onyx Boox (annotated document)");
	assert.equal(fm.highlights, 0);
	assert.equal(fm.strokes, 316);
	for (let n = 1; n <= 9; n++) assert.ok(note.includes(`#page=${n}|`), `deep link to page ${n}`);
	assert.ok(!note.includes("#page=10|"), "pages without marks are not listed");
	assert.doesNotMatch(note, /Ist-Aufnahme Webshop · Atelier Richter/, "printed text is not offered as handwriting OCR");
	assert.equal(r.created.filter((p) => p.startsWith(`Boox/handwriting/${base}/`)).length, 9);
});

test("transcription on: a document page is queued with its PDF, a notepad page with ink only", skipUnless("form.pdf"), async () => {
	// With transcription on, the note shows the pending marker per page; the job
	// itself fails here (no canvas/network in tests) and degrades to the failure
	// callout — which must NOT contain the printed page text either.
	const app = makeApp();
	const s = settings({ transcribeHandwriting: true, transcriptionProvider: "local", localModel: "m" });
	await mod.importBooxPdf(app, s, bytesOf("form.pdf"), "form.pdf", persist);
	const note = app.text("Boox/form.md");
	assert.equal((note.match(/%%boox-tx:\d+%%/g) ?? []).length, 9, "one patchable block per marked page");
});

test("already imported: quiet on automatic paths, reported on manual ones", skipUnless("merkzettel.pdf"), async () => {
	const app = makeApp();
	const s = settings();
	const bytes = bytesOf("merkzettel.pdf");

	await mod.importBooxPdfWithNotice(app, s, bytes, "merkzettel.pdf", persist, undefined, true);
	assert.equal(importNotices().length, 1, "the real import is announced");

	globalThis.__notices = [];
	const again = await mod.importBooxPdfWithNotice(app, s, bytes, "merkzettel.pdf", persist, undefined, true);
	assert.equal(again.code, "alreadyImported");
	assert.deepEqual(importNotices(), [], "automatic re-encounter is silent");

	await mod.importBooxPdfWithNotice(app, s, bytes, "merkzettel.pdf", persist, undefined, false);
	assert.equal(importNotices().length, 1);
	assert.match(importNotices()[0], /already imported/);
});

test("other skip reasons stay loud even on automatic paths", async () => {
	const app = makeApp();
	const s = settings({ importPlainTextNotes: false });
	const r = await mod.importRawWithNotice(app, s, "just some text", "x.txt", persist, true);
	assert.equal(r.code, "noHighlights");
	assert.equal(importNotices().length, 1);
});

const V1 = (extra = "") => `2021-08-01 | <<The Pragmatic Programmer>>
David Thomas, Andrew Hunt
-------------------
Chapter 1: A Pragmatic Philosophy
Time：2021-08-01 10:15
【Original Text】
It's your life. You own it.
【Annotations】
Ownership matters.
【Page Number】12
-------------------${extra}`;

const EXTRA = `
Chapter 2: A Pragmatic Approach
Time：2021-08-02 09:00
【Original Text】
Good design is easier to change.
【Annotations】
【Page Number】45
-------------------`;

test("re-export merges new highlights into the existing book note", async () => {
	const app = makeApp();
	const s = settings();
	const first = await mod.importRawExport(app, s, V1(), persist, "book.txt");
	assert.deepEqual(first.created, ["Boox/The Pragmatic Programmer.md"]);

	const second = await mod.importRawWithNotice(app, s, V1(EXTRA), "book (2).txt", persist, true);
	assert.deepEqual(second.created, [], "no second note");
	assert.deepEqual(second.merged, { path: "Boox/The Pragmatic Programmer.md", added: 1 });
	assert.match(importNotices()[0], /added 1 new highlight/);

	const note = app.text("Boox/The Pragmatic Programmer.md");
	assert.equal((note.match(/It's your life/g) ?? []).length, 1, "known highlight not repeated");
	assert.equal((note.match(/Good design is easier/g) ?? []).length, 1, "new highlight appended once");
	const { fm } = parseFrontmatter(note);
	assert.equal(fm.highlights, 2, "counter updated");
	assert.deepEqual(fm.pages, [12, 45], "dataview page list updated");
	assert.deepEqual(fm.sections, ["Chapter 1: A Pragmatic Philosophy", "Chapter 2: A Pragmatic Approach"], "sections updated");

	// Same content again but a different file (different hash): nothing new, quietly.
	globalThis.__notices = [];
	const third = await mod.importRawWithNotice(app, s, V1(EXTRA) + "\n", "book (3).txt", persist, true);
	assert.equal(third.code, "nothingNew");
	assert.deepEqual(importNotices(), []);
});

test("merge off: a re-export still creates a separate note", async () => {
	const app = makeApp();
	const s = settings({ mergeIntoExistingNote: false });
	await mod.importRawExport(app, s, V1(), persist, "a.txt");
	const r = await mod.importRawExport(app, s, V1(EXTRA), persist, "b.txt");
	assert.deepEqual(r.created, ["Boox/The Pragmatic Programmer 1.md"]);
});

test("book note frontmatter: dataview lists and the extra-frontmatter template", async () => {
	const app = makeApp();
	const s = settings({ extraFrontmatter: "tags: [\"reading\"]\nbook: \"{{title}}\"\nauthor: {{authors}}\nempty: {{nothing}}" });
	await mod.importRawExport(app, s, V1(EXTRA), persist, "book.txt");
	const { fm } = parseFrontmatter(app.text("Boox/The Pragmatic Programmer.md"));
	assert.deepEqual(fm.pages, [12, 45]);
	assert.deepEqual(fm.sections, ["Chapter 1: A Pragmatic Philosophy", "Chapter 2: A Pragmatic Approach"]);
	assert.deepEqual(fm.tags, ["reading"]);
	assert.equal(fm.book, "The Pragmatic Programmer");
	assert.equal(fm.author, "David Thomas, Andrew Hunt");
	assert.ok(!("empty" in fm), "a line left empty by its placeholder is dropped");
});

test("dataview fields off: no lists written", async () => {
	const app = makeApp();
	await mod.importRawExport(app, settings({ dataviewFields: false }), V1(EXTRA), persist, "book.txt");
	const { fm } = parseFrontmatter(app.text("Boox/The Pragmatic Programmer.md"));
	assert.ok(!("pages" in fm) && !("sections" in fm));
});
