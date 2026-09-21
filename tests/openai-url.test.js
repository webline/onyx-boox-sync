/*
 * Tests for missingV1Hint — the "/v1 may be missing" diagnostic appended to
 * local transcription errors. Run with: npm test
 *
 * openai-url.ts is a pure, dependency-free util; we bundle it with esbuild and
 * import the function (same pattern as reflow-transcript.test.js).
 */

import assert from "node:assert";
import { test } from "node:test";
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function loadHint() {
	const result = await build({
		entryPoints: ["src/transcribe/openai-url.ts"],
		bundle: true,
		format: "esm",
		write: false,
		platform: "node",
	});
	const dir = mkdtempSync(join(tmpdir(), "openai-url-"));
	const file = join(dir, "mod.mjs");
	writeFileSync(file, result.outputFiles[0].text);
	const mod = await import(pathToFileURL(file).href);
	return mod.missingV1Hint;
}

const missingV1Hint = await loadHint();

test("hints when the base URL has no /v1 segment", () => {
	const hint = missingV1Hint("http://localhost:1234");
	assert.match(hint, /missing "\/v1"/);
	assert.match(hint, /try http:\/\/localhost:1234\/v1/);
});

test("no hint when the URL already ends in /v1", () => {
	assert.strictEqual(missingV1Hint("http://localhost:1234/v1"), "");
});

test("no hint for other version segments (/v2, /v1beta-less numbering)", () => {
	assert.strictEqual(missingV1Hint("https://api.example.com/v2"), "");
});

test("hints for Ollama's default port when /v1 is missing", () => {
	assert.match(missingV1Hint("http://localhost:11434"), /try http:\/\/localhost:11434\/v1/);
});

test("hints when a version-like segment is not at the end", () => {
	// /v1 mid-path but the request path would still miss it at the tail.
	assert.match(missingV1Hint("https://proxy.example.com/v1/openai"), /missing "\/v1"/);
});

test("no hint for an empty base URL (a different error already fired)", () => {
	assert.strictEqual(missingV1Hint(""), "");
});
