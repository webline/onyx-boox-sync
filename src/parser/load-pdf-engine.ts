/*
 * Onyx Boox Sync — wire up the bundled pdf.js + pdf-lib engine.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Both libraries are plain JS and bundle straight into main.js — no WASM, no ESM
 * sidecar. The one runtime step is pointing pdf.js at its worker. Obsidian only
 * ships main.js / manifest.json / styles.css to users, so we cannot rely on a
 * separate worker file: instead the worker source is inlined into main.js (esbuild
 * `virtual:pdf-worker`), turned into a blob module worker here, and handed to pdf.js
 * as a worker port. Configured once per session; on any failure the caller falls
 * back to the dependency-free regex parser.
 */

import { App } from "obsidian";
import pdfWorkerCode from "virtual:pdf-worker";
import { BooxPdfEngine } from "./boox-pdf-types";
import { parseBooxPdfLib, setPdfWorkerPort } from "./pdfjs-engine";

let cached: BooxPdfEngine | null | undefined;

/**
 * Return the pdf.js/pdf-lib engine, or undefined if the pdf.js worker cannot be
 * started. Caches the outcome (including failure) so we set it up once per session.
 */
export async function loadPdfEngine(_app: App, _manifestDir: string | undefined): Promise<BooxPdfEngine | undefined> {
	if (cached !== undefined) return cached ?? undefined;

	try {
		const blob = new Blob([pdfWorkerCode], { type: "text/javascript" });
		const worker = new Worker(URL.createObjectURL(blob), { type: "module" });
		setPdfWorkerPort(worker);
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
