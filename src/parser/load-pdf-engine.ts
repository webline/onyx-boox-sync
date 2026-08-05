/*
 * Onyx Boox Sync — wire up the bundled pdf.js + pdf-lib engine.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Unlike the former mupdf backend, both libraries are plain JS and bundle straight
 * into main.js, so there is no ESM sidecar to import and no WASM to load. The one
 * runtime step is pointing pdf.js at its worker: we ship pdf.worker.min.mjs beside
 * main.js and hand pdf.js an `app://` resource URL for it (Obsidian allows those;
 * the `.mjs` extension makes pdf.js spin up a module worker). Configured once per
 * session; on any failure the caller falls back to the dependency-free regex parser.
 */

import { App, normalizePath } from "obsidian";
import { BooxPdfEngine } from "./boox-pdf-types";
import { parseBooxPdfLib, setPdfWorkerSrc } from "./pdfjs-engine";

let cached: BooxPdfEngine | null | undefined;

/**
 * Return the pdf.js/pdf-lib engine, or undefined if the pdf.js worker cannot be
 * located. Caches the outcome (including failure) so we set it up once per session.
 */
export async function loadPdfEngine(app: App, manifestDir: string | undefined): Promise<BooxPdfEngine | undefined> {
	if (cached !== undefined) return cached ?? undefined;
	if (!manifestDir) {
		cached = null;
		return undefined;
	}

	try {
		const workerPath = normalizePath(`${manifestDir}/pdf.worker.min.mjs`);
		setPdfWorkerSrc(app.vault.adapter.getResourcePath(workerPath));
		cached = parseBooxPdfLib;
		return parseBooxPdfLib;
	} catch (e) {
		// Not fatal — the caller uses the dependency-free regex parser. Log so it is
		// visible in the console rather than silently degrading.
		console.error("Boox: pdf.js engine failed to initialise; falling back to the regex parser.", e);
		cached = null;
		return undefined;
	}
}
