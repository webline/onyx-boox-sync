/*
 * Tests for the ePub writer: ZIP container layout, package documents, navigation.
 * Run with: npm test
 *
 * The packaging code is DOM-free, so it runs under Node. The archive is read back
 * with zlib to prove it is a real ZIP, not just bytes that look plausible.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import assert from "node:assert";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import { bundleFromSource } from "./helpers/bundle.js";

const mod = await bundleFromSource(
	`export { buildEpub, nestToc, stableUuid, escapeXml, frontmatterString, EPUB_CSS } from "./src/export/epub-package";
	 export { buildZip, crc32 } from "./src/export/zip";`,
	"epub-"
);

/** Minimal ZIP reader over the central directory. */
function readZip(buf) {
	const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	const eocd = buf.length - 22;
	assert.strictEqual(view.getUint32(eocd, true), 0x06054b50, "end of central directory");
	const count = view.getUint16(eocd + 10, true);
	let p = view.getUint32(eocd + 16, true);
	const entries = [];
	for (let i = 0; i < count; i++) {
		assert.strictEqual(view.getUint32(p, true), 0x02014b50);
		const method = view.getUint16(p + 10, true);
		const crc = view.getUint32(p + 16, true);
		const csize = view.getUint32(p + 20, true);
		const size = view.getUint32(p + 24, true);
		const nlen = view.getUint16(p + 28, true);
		const offset = view.getUint32(p + 42, true);
		const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nlen));
		const lnlen = view.getUint16(offset + 26, true);
		const lextra = view.getUint16(offset + 28, true);
		const start = offset + 30 + lnlen + lextra;
		const raw = buf.subarray(start, start + csize);
		const data = method === 8 ? new Uint8Array(inflateRawSync(raw)) : raw;
		assert.strictEqual(data.length, size, `${name} size`);
		assert.strictEqual(mod.crc32(data), crc, `${name} crc`);
		entries.push({ name, method, offset, extra: lextra, data });
		p += 46 + nlen;
	}
	return entries;
}

const text = (e) => new TextDecoder().decode(e.data);

test("crc32 matches the reference value", () => {
	assert.strictEqual(mod.crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

test("frontmatterString reduces links to their visible text", () => {
	const f = mod.frontmatterString;
	assert.strictEqual(f(["[[Miko Craft]]"]), "Miko Craft");
	assert.strictEqual(f([["Miko Craft"]]), "Miko Craft", "unquoted [[…]] in YAML");
	assert.strictEqual(f(["[[People/Ann Lee]]", "[[bob|Bob B.]]", "Cy"]), "Ann Lee, Bob B., Cy");
	assert.strictEqual(f("[[Notes/A.md#Part 1]]"), "A");
	assert.strictEqual(f("[Ann](https://example.com)"), "Ann");
	assert.strictEqual(f(" Title [draft] "), "Title [draft]");
	assert.strictEqual(f("  "), undefined);
	assert.strictEqual(f([]), undefined);
	assert.strictEqual(f(undefined), undefined);
});

test("stylesheet leaves line spacing to the reader", () => {
	assert.doesNotMatch(mod.EPUB_CSS, /line-height/);
});

test("stableUuid is deterministic and RFC 4122 v5-shaped", async () => {
	const a = await mod.stableUuid("booxidian:Notes/A.md");
	assert.strictEqual(a, await mod.stableUuid("booxidian:Notes/A.md"));
	assert.notStrictEqual(a, await mod.stableUuid("booxidian:Notes/B.md"));
	assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("nestToc nests by level and tolerates level jumps", () => {
	const tree = mod.nestToc([
		{ title: "A", href: "c1#a", level: 1 },
		{ title: "A.1", href: "c1#b", level: 3 },
		{ title: "A.2", href: "c1#c", level: 2 },
		{ title: "B", href: "c2#d", level: 1 },
	]);
	assert.deepStrictEqual(
		tree.map((n) => [n.entry.title, n.children.map((c) => c.entry.title)]),
		[["A", ["A.1", "A.2"]], ["B", []]]
	);
});

test("ePub container: mimetype first, stored, no extra field", async () => {
	const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
	const epub = await mod.buildEpub({
		title: "Notiz & <Test>",
		author: "Detlef",
		language: "de",
		identifier: await mod.stableUuid("x"),
		modified: new Date("2026-12-15T10:00:00Z"),
		chapters: [
			{ href: "chapter-1.xhtml", title: "Eins", body: '<h1 id="h-1">Eins</h1><p>Hallo ä</p>' },
			{ href: "chapter-2.xhtml", title: "Zwei", body: '<h1 id="h-2">Zwei</h1><svg xmlns="http://www.w3.org/2000/svg"></svg>' },
		],
		toc: [
			{ title: "Eins", href: "chapter-1.xhtml#h-1", level: 1 },
			{ title: "Zwei", href: "chapter-2.xhtml#h-2", level: 1 },
		],
		resources: [{ href: "images/img-1.png", mediaType: "image/png", data: png }],
	});
	const entries = readZip(epub);
	assert.strictEqual(entries[0].name, "mimetype");
	assert.strictEqual(entries[0].method, 0);
	assert.strictEqual(entries[0].offset, 0);
	assert.strictEqual(entries[0].extra, 0);
	assert.strictEqual(text(entries[0]), "application/epub+zip");
	// The literal bytes readers sniff for at offset 30.
	assert.strictEqual(new TextDecoder().decode(epub.subarray(30, 58)), "mimetypeapplication/epub+zip");

	const byName = Object.fromEntries(entries.map((e) => [e.name, e]));
	assert.match(text(byName["META-INF/container.xml"]), /full-path="OEBPS\/content.opf"/);

	const opf = text(byName["OEBPS/content.opf"]);
	assert.match(opf, /<dc:title>Notiz &amp; &lt;Test&gt;<\/dc:title>/);
	assert.match(opf, /<dc:language>de<\/dc:language>/);
	assert.match(opf, /<meta property="dcterms:modified">2026-12-15T10:00:00Z<\/meta>/);
	assert.match(opf, /href="chapter-2.xhtml" media-type="application\/xhtml\+xml" properties="svg"/);
	assert.doesNotMatch(opf, /href="chapter-1.xhtml"[^>]*properties/);
	assert.match(opf, /href="images\/img-1.png" media-type="image\/png"/);
	assert.match(opf, /<itemref idref="titlepage"\/>\s*<itemref idref="chap-1"\/>\s*<itemref idref="chap-2"\/>/);

	assert.match(text(byName["OEBPS/nav.xhtml"]), /<a href="chapter-2.xhtml#h-2">Zwei<\/a>/);
	assert.match(text(byName["OEBPS/toc.ncx"]), /<content src="chapter-1.xhtml#h-1"\/>/);
	assert.match(text(byName["OEBPS/chapter-1.xhtml"]), /<p>Hallo ä<\/p>/);
	assert.deepStrictEqual(Array.from(byName["OEBPS/images/img-1.png"].data), Array.from(png));
});

test("invertLightness mirrors lightness and keeps hue", async () => {
	const { invertLightness } = await bundleFromSource(`export { invertLightness } from "./src/export/color";`, "color-");
	assert.strictEqual(invertLightness("rgb(40, 40, 40)"), "rgb(215, 215, 215)");
	assert.strictEqual(invertLightness("rgb(255, 255, 255)"), "rgb(0, 0, 0)");
	assert.strictEqual(invertLightness("rgba(0, 0, 0, 0.5)"), "rgba(255, 255, 255, 0.5)");
	// Dark blue becomes light blue, not grey or orange.
	const [r, g, b] = invertLightness("rgb(20, 40, 120)").match(/\d+/g).map(Number);
	assert.ok(b > r && b > g && r > 100, `got ${r},${g},${b}`);
	assert.strictEqual(invertLightness("none"), "none");
});

test("luminance tells light ink from dark", async () => {
	const { luminance } = await bundleFromSource(`export { luminance } from "./src/export/color";`, "lum-");
	assert.strictEqual(luminance("rgb(0, 0, 0)"), 0);
	assert.strictEqual(luminance("rgb(255, 255, 255)"), 1);
	assert.ok(luminance("rgb(218, 218, 218)") > 0.6, "dark-mode text counts as light");
	assert.ok(luminance("rgb(30, 30, 30)") < 0.1);
	assert.strictEqual(luminance("none"), null);
});

test("lightVariant asks PlantUML for the light SVG and leaves other URLs alone", async () => {
	const { lightVariant } = await bundleFromSource(`export { lightVariant } from "./src/export/remote";`, "remote-");
	assert.strictEqual(lightVariant("https://www.plantuml.com/plantuml/dpng/ABC"), "https://www.plantuml.com/plantuml/svg/ABC");
	assert.strictEqual(lightVariant("https://www.plantuml.com/plantuml/png/ABC"), "https://www.plantuml.com/plantuml/svg/ABC");
	assert.strictEqual(lightVariant("https://www.plantuml.com/plantuml/dsvg/ABC"), "https://www.plantuml.com/plantuml/svg/ABC");
	assert.strictEqual(lightVariant("https://example.com/dpng/x.png"), "https://example.com/dpng/x.png");
});

test("typography protects titles and numbers from justification", async () => {
	const { fixedSpaces, keepNumbersTogether, keepUnitsTogether } = await bundleFromSource(`export * from "./src/export/typography";`, "typo-");
	assert.strictEqual(fixedSpaces("Gezeiten in Perros"), "Gezeiten\u2005in\u2005Perros");
	assert.strictEqual(keepNumbersTogether("Mairie: 02 96 49 20 20."), "Mairie: 02\u00a096\u00a049\u00a020\u00a020.");
	assert.strictEqual(keepNumbersTogether("am 24. und 31.12. um 14 Uhr"), "am 24. und 31.12. um 14 Uhr");
	const list = "10 20 30 40 50 60 70 80 90";
	assert.strictEqual(keepNumbersTogether(list), list);

	const u = (s) => keepUnitsTogether(s).replace(/\u202f/g, "_");
	assert.strictEqual(u("Schraube 1 in der Achse: 50 Nm, 6× im Wechsel"), "Schraube 1 in der Achse: 50_Nm, 6× im Wechsel");
	assert.strictEqual(u("ca. 8 h 15 min, 7,50 €, 6–10 °C"), "ca. 8_h 15_min, 7,50_€, 6–10_°C");
	assert.strictEqual(u("Vorderrad (S. 214–217), M6 × 12"), "Vorderrad (S._214–217), M6_×_12");
	assert.strictEqual(u("2 mehr, 3 lange, 4 möglich, 5 Sterne"), "2 mehr, 3 lange, 4 möglich, 5 Sterne");
	assert.strictEqual(u("Auf der Seite 5 Uhren"), "Auf der Seite_5 Uhren");
	assert.strictEqual(fixedSpaces("a 02\u00a096"), "a\u200502\u202f96");
});

test("needsStacking splits prose tables and keeps tables of short values", async () => {
	const { needsStacking } = await bundleFromSource(`export { needsStacking } from "./src/export/table-layout";`, "tables-");
	const tides = [
		["Tag", "Niedrigwasser", "Hochwasser", "Koeff."],
		["So 20.12.", "08:43 · 21:19", "02:21 · 14:52", "51/55"],
		["Fr 25.12.", "00:57 · 13:23", "06:55 · 19:23", "97/99"],
	];
	assert.strictEqual(needsStacking(tides), false);
	const places = [
		["Ort", "Was", "km", "Winter-Hinweis"],
		[
			"Plougrescant – Le Gouffre & Castel Meur",
			"Das berühmte Haus zwischen zwei Felsen, daneben eine Felsschlucht, in die bei Sturm die See hineinkracht.",
			"25",
			"Top-Motiv. Das Haus ist privat, also nur vom Weg aus fotografieren.",
		],
	];
	assert.strictEqual(needsStacking(places), true);
	const manyColumns = [Array.from({ length: 9 }, (_, i) => `Spalte${i}`), Array(9).fill("1")];
	assert.strictEqual(needsStacking(manyColumns), true);
	assert.strictEqual(needsStacking([["Nur Kopf", "x".repeat(99)]]), false, "header without rows");
	assert.strictEqual(needsStacking([["", ""], ["", ""]]), false);
	const wide = ["x".repeat(16), "y".repeat(16)];
	assert.strictEqual(needsStacking([["A", "B", "Tel"], [...wide, "02 96 55 18 55"]]), false);
	assert.strictEqual(needsStacking([["A", "B", "Tel"], [...wide, "02\u00a096\u00a055\u00a018\u00a055"]]), true, "no-break group");
});

test("outline: sections are listed and cut with everything below them", async () => {
	const o = await bundleFromSource(`export * from "./src/export/outline";`, "outline-");
	const raw = [
		"---", "a: 1", "---", "# Titel", "Vorspann[^1]", "## A", "Text A", "### A1", "Text A1",
		"## **B** [[X|Tiden]]", "Text B", "```", "# kein Titel", "```", "[^1]: Fußnote", "    weiter", "## A", "Text A zwei", "",
	].join("\n");
	const at = (line, n = 0) => {
		let i = -1;
		for (let k = 0; k <= n; k++) i = raw.indexOf("\n" + line + "\n", i + 1);
		return { start: { offset: i + 1 } };
	};
	const headings = [
		{ heading: "Titel", level: 1, position: at("# Titel") },
		{ heading: "A", level: 2, position: at("## A") },
		{ heading: "A1", level: 3, position: at("### A1") },
		{ heading: "**B** [[X|Tiden]]", level: 2, position: at("## **B** [[X|Tiden]]") },
		{ heading: "A", level: 2, position: at("## A", 1) },
	];
	const outline = o.buildOutline(raw, headings);
	assert.deepStrictEqual(outline.map((h) => h.key), ["1|Titel", "2|A", "3|A1", "2|B Tiden", "2|A|2"]);
	assert.deepStrictEqual(o.listedHeadings(outline).map((h) => h.text), ["A", "A1", "B Tiden", "A"], "title is not a section");

	const noA = o.removeSections(raw, outline, ["2|A", "3|A1"]);
	assert.doesNotMatch(noA, /Text A\n|Text A1/);
	assert.match(noA, /Vorspann[^]*Text B[^]*Text A zwei/);
	const noB = o.removeSections(raw, outline, ["2|B Tiden"]);
	assert.doesNotMatch(noB, /Text B|kein Titel/);
	assert.match(noB, /\[\^1\]: Fußnote\n {4}weiter/, "footnote used elsewhere survives");
	assert.strictEqual(o.removeSections(raw, outline, ["2|gibt es nicht"]), raw);

	assert.throws(() => o.buildOutline("neu\n" + raw, headings), o.StaleOutlineError);
	assert.strictEqual(o.mainLevel([1, 2, 3]), 2);
	assert.strictEqual(o.mainLevel([1, 2, 1]), 1);
	assert.strictEqual(o.mainLevel([]), 1);
});

test("contents page follows the title page and links into the chapters", async () => {
	const base = {
		title: "T", language: "de", identifier: "x", modified: new Date("2026-12-16T10:00:00Z"), resources: [],
		chapters: [{ href: "chapter-1.xhtml", title: "A", body: '<h2 id="h-1">A B</h2>' }],
		toc: [{ title: "A B", href: "chapter-1.xhtml#h-1", level: 2 }],
	};
	const files = async (book) => Object.fromEntries(readZip(await mod.buildEpub(book)).map((e) => [e.name, text(e)]));
	const withToc = await files({ ...base, contents: { heading: "Inhalt", entries: base.toc } });
	assert.match(withToc["OEBPS/content.opf"], /idref="titlepage"\/>\s*<itemref idref="contents"\/>\s*<itemref idref="chap-1"/);
	assert.match(withToc["OEBPS/contents.xhtml"], /<a href="chapter-1.xhtml#h-1">A\u2005B<\/a>/);
	assert.match(withToc["OEBPS/nav.xhtml"], />A B<\/a>/);
	const without = await files(base);
	assert.strictEqual(without["OEBPS/contents.xhtml"], undefined);
	assert.doesNotMatch(without["OEBPS/content.opf"], /contents/);
});
