/*
 * Onyx Boox Sync — ambient module declarations.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

// The pdf.js worker source, inlined as text by the esbuild `inline-pdf-worker`
// plugin (see esbuild.config.mjs). Turned into a blob module worker at runtime.
declare module "virtual:pdf-worker" {
	const workerCode: string;
	export default workerCode;
}
