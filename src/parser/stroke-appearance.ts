/*
 * Onyx Boox Sync — parse a `#ONYX-STROKE` appearance stream into a stroke.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * The `/AP /N` appearance stream of an ONYX-STROKE stamp is plain PDF drawing:
 * `x y m  x y l  S` polylines with an `RG` colour and a `w` width. This is the
 * same for both parsing backends — pdf-lib hands us the (already inflated) stream
 * text, the regex fallback inflates it itself — so the parsing lives here once.
 */

import { BooxStroke, StrokeSegment } from "./boox-pdf-types";

const rgb01ToHex = (r: number, g: number, b: number): string =>
	"#" +
	[r, g, b]
		.map((v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, "0"))
		.join("");

/**
 * Colour heuristic: a dark, achromatic stroke is handwriting; a chromatic
 * (real-colour) or light stroke is a pen mark drawn over printed text. Grey ink
 * around 0.25 (the notepad default) stays handwriting; a highlighter colour or a
 * light-grey text-mark (~0.75) classifies as penMark. Threshold is deliberately
 * tunable — it needs the coloured-pen samples to finalise.
 */
export function classifyStroke(r: number, g: number, b: number): "handwriting" | "penMark" {
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const chromatic = max - min > 0.15;
	const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
	return chromatic || luminance > 0.5 ? "penMark" : "handwriting";
}

/** Parse one appearance stream into segments + colour + width + kind. Null if empty. */
export function parseStrokeAppearance(content: string): BooxStroke | null {
	const segments: StrokeSegment[] = [];
	const segRe = /(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+m\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+l/g;
	let m: RegExpExecArray | null;
	while ((m = segRe.exec(content))) {
		segments.push({ x1: +m[1], y1: +m[2], x2: +m[3], y2: +m[4] });
	}
	if (segments.length === 0) return null;

	const col = content.match(/(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+RG/);
	const [r, g, b] = col ? [+col[1], +col[2], +col[3]] : [0.25, 0.25, 0.25];
	const w = content.match(/(-?\d*\.?\d+)\s+w\b/);
	const width = w ? +w[1] : 2;

	return { segments, color: rgb01ToHex(r, g, b), width, kind: classifyStroke(r, g, b) };
}
