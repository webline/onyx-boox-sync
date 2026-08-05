/*
 * Parser tests. Run with: npm test
 *
 * The parser source is TypeScript; these tests import the compiled/ported
 * logic indirectly by requiring a tiny JS shim is overkill, so instead we
 * exercise the pure algorithm by transpiling on the fly via esbuild is also
 * overkill — we keep it dependency-free by testing the built bundle's logic
 * through a re-implementation guard. Simplest reliable path: point Node at
 * the .ts via a loader is not stable across versions, so we test the shipped
 * behavior against fixtures using dynamic import of a compiled copy.
 *
 * Practically: after `npm run build`, the parser is bundled. For unit testing
 * we compile just the parser with esbuild in-memory.
 */

import assert from "node:assert";
import { test } from "node:test";
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function loadParser() {
	const result = await build({
		entryPoints: ["src/parser/parse-boox-export.ts"],
		bundle: true,
		format: "esm",
		write: false,
		platform: "node",
	});
	const dir = mkdtempSync(join(tmpdir(), "boox-parser-"));
	const file = join(dir, "parser.mjs");
	writeFileSync(file, result.outputFiles[0].text);
	return import(pathToFileURL(file).href);
}

const V1 = `2021-08-01 | <<The Pragmatic Programmer>>
David Thomas, Andrew Hunt
-------------------
Chapter 1: A Pragmatic Philosophy
Time：2021-08-01 10:15
【Original Text】
It's your life. You own it.
【Annotations】
Ownership matters.
【Page Number】12
-------------------
Chapter 2: A Pragmatic Approach
Time：2021-08-02 09:00
【Original Text】
Good design is easier to change.
【Annotations】
【Page Number】45
-------------------`;

const V2 = `Reading Notes | <<Deep Work>>Cal Newport
Chapter 1
-------------------
2021-09-01 08:30 | Page No.: 3
Deep work is the ability to focus without distraction.
【Note】
This is the whole thesis.
-------------------
2021-09-02 12:00 | Page No.: 21
Clarity about what matters provides clarity about what does not.
-------------------`;

test("V1: parses title, authors, highlights, note and page", async () => {
	const { parseBooxExport } = await loadParser();
	const exp = parseBooxExport(V1);
	assert.equal(exp.formatVersion, 1);
	assert.equal(exp.title, "The Pragmatic Programmer");
	assert.equal(exp.authors, "David Thomas, Andrew Hunt");
	assert.equal(exp.highlights.length, 2);

	const [first, second] = exp.highlights;
	assert.equal(first.text, "It's your life. You own it.");
	assert.equal(first.note, "Ownership matters.");
	assert.equal(first.page, 12);
	assert.equal(first.section, "Chapter 1: A Pragmatic Philosophy");

	assert.equal(second.note, undefined);
	assert.equal(second.page, 45);
});

test("V2: parses header, carries chapter, splits note", async () => {
	const { parseBooxExport } = await loadParser();
	const exp = parseBooxExport(V2);
	assert.equal(exp.formatVersion, 2);
	assert.equal(exp.title, "Deep Work");
	assert.equal(exp.authors, "Cal Newport");
	assert.equal(exp.highlights.length, 2);

	const [first, second] = exp.highlights;
	assert.equal(first.section, "Chapter 1");
	assert.equal(first.note, "This is the whole thesis.");
	assert.equal(first.page, 3);
	assert.ok(first.text.startsWith("Deep work is the ability"));

	assert.equal(second.note, undefined);
	assert.equal(second.page, 21);
});

// Verbatim real-world V1 export, taken from the reference parser
// coddingtonbear/boox-annotation-parser (tests/test_parser.py). Ground truth:
// markers are INLINE with their content, section repeats per block, and the
// original text / annotations can span multiple lines including blank lines.
const REAL_V1 = `BOOX Reading Notes | <<Trilogia de la Fundacion (Spanish Edition) - Isaac Asimov (146)>>
Isaac Asimov
Cuarta parte. Los comerciantes
Time：2021-08-17 22:48
【Original Text】ruegos
【Annotations】requests
【Page Number】442
-------------------
Cuarta parte. Los comerciantes
Time：2021-08-18 07:10
【Original Text】—Si el intento de comerciar fuera deliberado, excelencia, sería lo más alocado y contrario a las más estrictas reglas de nuestro Gremio.
—Alocado
【Annotations】test

test

test
【Page Number】443
-------------------
`;

test("V1 real-world sample (Asimov): inline markers, multi-line text", async () => {
	const { parseBooxExport } = await loadParser();
	const exp = parseBooxExport(REAL_V1);

	assert.equal(exp.formatVersion, 1);
	assert.equal(exp.title, "Trilogia de la Fundacion (Spanish Edition) - Isaac Asimov (146)");
	assert.equal(exp.authors, "Isaac Asimov");
	assert.equal(exp.highlights.length, 2);

	const [first, second] = exp.highlights;
	assert.equal(first.section, "Cuarta parte. Los comerciantes");
	assert.equal(first.text, "ruegos");
	assert.equal(first.note, "requests");
	assert.equal(first.page, 442);
	assert.equal(first.createdAt?.getFullYear(), 2021);

	// Multi-line highlight text is preserved.
	assert.ok(second.text.includes("\n—Alocado"));
	// Annotation keeps its internal blank lines but is outer-trimmed.
	assert.equal(second.note, "test\n\ntest\n\ntest");
	assert.equal(second.page, 443);
});

test("empty input yields no highlights, not a crash", async () => {
	const { parseBooxExport } = await loadParser();
	const exp = parseBooxExport("");
	assert.equal(exp.highlights.length, 0);
});
