/*
 * Onyx Boox Sync — decide what kind of BOOX PDF we are looking at.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Pure (no Obsidian import) so it is unit-testable. The decision matters because the
 * two shapes are handled very differently (see docs/pdf-behavior.md):
 *
 *   - "notepad"  — handwriting on a blank page. The strokes ARE the content; the PDF
 *                  is a throwaway container.
 *   - "document" — something printed (a form, handout, book page) that was marked up
 *                  on the device. The printed page is the context the handwriting
 *                  refers to, so the PDF is kept and the transcription must see it.
 *
 * Highlights always mean "document". Without highlights, the deciding signal is
 * printed text that does not sit on the handwriting (BooxPage.printedTextChars): a
 * notepad's own OCR layer lies on the strokes and scores ~0, a printed form scores in
 * the hundreds per page. Before 1.3.0 a form filled in by pen (no highlights) was
 * mistaken for a notepad — PDF discarded, and the model saw ticks with no questions.
 */

import { BooxPage, BooxPdfDocument } from "./boox-pdf-types";

export type BooxPdfKind = "document" | "notepad" | "empty";

/**
 * Printed characters a handwritten page needs to count as a printed page. Measured on
 * real exports: notepads 0, filled-in form pages 429–1101, a letter 460. 100 leaves a
 * wide margin on both sides while still catching a sparse worksheet page.
 */
export const PRINTED_PAGE_MIN_CHARS = 100;

/** True if this page is printed content (not a blank notepad page). */
export function isPrintedPage(page: BooxPage): boolean {
	return page.printedTextChars >= PRINTED_PAGE_MIN_CHARS;
}

/** Classify a parsed BOOX PDF. */
export function classifyBooxPdf(doc: BooxPdfDocument): BooxPdfKind {
	if (doc.pages.some((p) => p.highlights.length > 0)) return "document";
	const inkPages = doc.pages.filter((p) => p.strokes.length > 0);
	if (inkPages.length === 0) return "empty";
	return inkPages.some(isPrintedPage) ? "document" : "notepad";
}
