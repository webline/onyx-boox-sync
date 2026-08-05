/*
 * Tests for reflowTranscript — turning per-line handwriting transcription into
 * flowing paragraphs. Run with: npm test
 *
 * reflow.ts is a pure, dependency-free util; we bundle it with esbuild and import
 * the function.
 */

import assert from "node:assert";
import { test } from "node:test";
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function loadReflow() {
	const result = await build({
		entryPoints: ["src/transcribe/reflow.ts"],
		bundle: true,
		format: "esm",
		write: false,
		platform: "node",
	});
	const dir = mkdtempSync(join(tmpdir(), "reflow-"));
	const file = join(dir, "mod.mjs");
	writeFileSync(file, result.outputFiles[0].text);
	const mod = await import(pathToFileURL(file).href);
	return mod.reflowTranscript;
}

const reflow = await loadReflow();

test("joins soft-wrapped lines within a paragraph into flowing text", () => {
	const input = "Die Handschrift auf dem\nTablett braucht viel\nPlatz.";
	assert.strictEqual(reflow(input), "Die Handschrift auf dem Tablett braucht viel Platz.");
});

test("keeps real paragraphs separated by a blank line", () => {
	const input = "Erster Absatz der\nhier umbricht.\n\nZweiter Absatz mit\neigener Zeile.";
	assert.strictEqual(
		reflow(input),
		"Erster Absatz der hier umbricht.\n\nZweiter Absatz mit eigener Zeile."
	);
});

test("preserves list items on their own lines", () => {
	const input = "Einkauf:\n- Milch\n- Brot\n- Käse";
	assert.strictEqual(reflow(input), "Einkauf:\n- Milch\n- Brot\n- Käse");
});

test("preserves numbered lists", () => {
	const input = "1. Erstens\n2. Zweitens\n3. Drittens";
	assert.strictEqual(reflow(input), "1. Erstens\n2. Zweitens\n3. Drittens");
});

test("preserves headings and quotes as structural lines", () => {
	const input = "# Titel\nEin Satz der\numbricht.\n> ein Zitat";
	assert.strictEqual(reflow(input), "# Titel\nEin Satz der umbricht.\n> ein Zitat");
});

test("collapses excess blank lines to a single separator", () => {
	const input = "Absatz eins.\n\n\n\nAbsatz zwei.";
	assert.strictEqual(reflow(input), "Absatz eins.\n\nAbsatz zwei.");
});

test("normalizes CRLF and trims surrounding whitespace", () => {
	const input = "\r\n  Hallo\r\nWelt  \r\n";
	assert.strictEqual(reflow(input), "Hallo Welt");
});

test("leaves an already-flowing paragraph unchanged", () => {
	const input = "Ein bereits zusammenhängender Satz ohne harte Umbrüche.";
	assert.strictEqual(reflow(input), input);
});
