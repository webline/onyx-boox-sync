/*
 * Bundle project source for tests: `obsidian` → the stub, the pdf.js engine loader
 * → a Node-friendly version pointing pdf.js at its worker file.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = process.cwd();
const STUB = join(ROOT, "tests/helpers/obsidian-stub.js");
const ENGINE = join(ROOT, "tests/helpers/engine-stub.ts");

const testAliases = {
	name: "test-aliases",
	setup(b) {
		b.onResolve({ filter: /^obsidian$/ }, () => ({ path: STUB }));
		b.onResolve({ filter: /load-pdf-engine$/ }, () => ({ path: ENGINE }));
	},
};

/** Bundle `exports` (TS source text) from the project root and import it. */
export async function bundleFromSource(exports, prefix = "boox-test-") {
	const result = await build({
		stdin: { contents: exports, resolveDir: ROOT, sourcefile: "entry.ts", loader: "ts" },
		bundle: true,
		format: "esm",
		platform: "node",
		write: false,
		plugins: [testAliases],
	});
	const dir = mkdtempSync(join(tmpdir(), prefix));
	const file = join(dir, "mod.mjs");
	writeFileSync(file, result.outputFiles[0].text);
	return import(pathToFileURL(file).href);
}
