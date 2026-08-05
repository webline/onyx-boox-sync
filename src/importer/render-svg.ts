/*
 * Onyx Boox Sync — render parsed handwriting strokes to SVG.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import { BooxPage, BooxStroke } from "../parser/boox-pdf-types";

/** One stroke → an SVG path `d`, flipping PDF's bottom-left origin to SVG's top-left. */
function strokePath(stroke: BooxStroke, pageHeight: number): string {
	return stroke.segments
		.map((s) => `M${s.x1.toFixed(1)} ${(pageHeight - s.y1).toFixed(1)} L${s.x2.toFixed(1)} ${(pageHeight - s.y2).toFixed(1)}`)
		.join(" ");
}

export interface RenderSvgOptions {
	/** Paint a white page rectangle behind the strokes. */
	background?: boolean;
}

/** Build a standalone SVG document from one parsed BOOX page. */
export function renderStrokesSvg(page: BooxPage, options: RenderSvgOptions = {}): string {
	const { width, height } = page.mediaBox;
	const lines: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width.toFixed(0)} ${height.toFixed(0)}">`,
	];
	if (options.background !== false) {
		lines.push(`<rect width="100%" height="100%" fill="white"/>`);
	}
	for (const stroke of page.strokes) {
		lines.push(
			`<path d="${strokePath(stroke, height)}" fill="none" stroke="${stroke.color}" ` +
				`stroke-width="${stroke.width}" stroke-linecap="round" stroke-linejoin="round"/>`
		);
	}
	lines.push("</svg>");
	return lines.join("\n");
}
