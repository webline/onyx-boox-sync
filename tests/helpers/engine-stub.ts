/*
 * Test replacement for src/parser/load-pdf-engine.ts: same contract, but pdf.js
 * runs on its worker file from node_modules instead of an inlined blob worker.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { parseBooxPdfLib, setPdfWorkerSrc } from "../../src/parser/pdfjs-engine";

setPdfWorkerSrc(pathToFileURL(join(process.cwd(), "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs")).href);

export async function loadPdfEngine(): Promise<typeof parseBooxPdfLib> {
	return parseBooxPdfLib;
}
