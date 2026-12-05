/*
 * Onyx Boox Sync — data model for a parsed BOOX PDF (handwriting + annotations).
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * This is the PDF-side model, distinct from the reading-notes export model in
 * types.ts (which has its own `BooxHighlight`). It is per-page so both the SVG
 * renderer and the (planned) Type-2 companion note can iterate annotations by
 * page — the structural, reliable assignment the pdf-lib engine gives us.
 */

/** One straight segment of a pen stroke, in PDF page space (bottom-left origin). */
export interface StrokeSegment {
	x1: number;
	y1: number;
	x2: number;
	y2: number;
}

/**
 * A single `#ONYX-STROKE` pen stroke, reconstructed from its appearance stream.
 * `kind` is a colour-derived guess: a near-black/dark achromatic stroke is a
 * handwritten note; a chromatic or light stroke is a pen mark drawn over text.
 */
export interface BooxStroke {
	segments: StrokeSegment[];
	/** CSS colour, e.g. "#404040". */
	color: string;
	width: number;
	kind: "handwriting" | "penMark";
}

/**
 * A `/Highlight` annotation with the exact text recovered from the intersection
 * of its QuadPoints with the page text layer. `quads` are the raw flat 8-number
 * quads (PDF-native bottom-left origin, media-box offset removed) for reference.
 */
export interface BooxPdfHighlight {
	text: string;
	/** CSS colour of the highlight, if the annotation carries one. */
	color: string;
	quads: number[][];
}

/** Everything the parser recovers for a single page. */
export interface BooxPage {
	/** 0-based page index. */
	index: number;
	mediaBox: { width: number; height: number };
	strokes: BooxStroke[];
	highlights: BooxPdfHighlight[];
	/** The page's embedded text layer (partial on-device OCR for notepads). */
	recognizedText: string;
	/**
	 * Non-whitespace characters of text that does NOT sit on the handwriting — i.e.
	 * printed page content (a form, handout, book page) rather than the device's OCR
	 * of the strokes, which the notepad export lays directly over them. 0 when the
	 * engine cannot tell (regex fallback). Drives the notepad-vs-document decision.
	 */
	printedTextChars: number;
}

/** A parsed BOOX PDF: one entry per page. */
export interface BooxPdfDocument {
	pages: BooxPage[];
	pageCount: number;
}

/** A backend that turns PDF bytes into the document model (pdf.js/pdf-lib or regex fallback). */
export type BooxPdfEngine = (bytes: Uint8Array) => Promise<BooxPdfDocument>;
