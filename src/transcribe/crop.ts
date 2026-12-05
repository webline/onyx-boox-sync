/*
 * Onyx Boox Sync — crop a handwriting SVG to its ink before it goes to the model.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Pure string work, no DOM, so it is unit-testable and also runs on SVGs read back
 * from the vault (re-transcribe has no source PDF). A notepad page is mostly empty
 * paper: a short note in the top third rasterized at "max edge 2048" spends most of
 * those pixels on white. Cropping to the stroke bounds first gives the same pixel
 * budget to the letters themselves — up to several times the effective resolution
 * on short notes, never less on full pages.
 */

export interface CroppedSvg {
	svg: string;
	width: number;
	height: number;
}

/** Margin around the ink, as a share of the page's longer edge. */
const PAD_RATIO = 0.03;

/** Path coordinates as written by render-svg.ts: `M<x> <y> L<x> <y>`. */
const COORD_RE = /[ML](-?[\d.]+) (-?[\d.]+)/g;

/**
 * Return `svg` with its viewBox (and background rect) narrowed to the strokes plus a
 * margin. Falls back to the untouched SVG when it has no recognizable viewBox or no
 * strokes, so the caller never loses the page.
 */
export function cropSvgToInk(svg: string): CroppedSvg {
	const vb = svg.match(/viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/);
	if (!vb) return { svg, width: 0, height: 0 };
	const [vx, vy, vw, vh] = vb.slice(1).map(Number);
	const whole: CroppedSvg = { svg, width: vw, height: vh };

	let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
	for (const m of svg.matchAll(COORD_RE)) {
		const x = Number(m[1]);
		const y = Number(m[2]);
		if (x < x0) x0 = x;
		if (x > x1) x1 = x;
		if (y < y0) y0 = y;
		if (y > y1) y1 = y;
	}
	if (!Number.isFinite(x0)) return whole;

	const pad = PAD_RATIO * Math.max(vw, vh);
	const cx0 = Math.max(vx, x0 - pad);
	const cy0 = Math.max(vy, y0 - pad);
	const cx1 = Math.min(vx + vw, x1 + pad);
	const cy1 = Math.min(vy + vh, y1 + pad);
	const width = cx1 - cx0;
	const height = cy1 - cy0;
	if (width <= 0 || height <= 0) return whole;

	const box = `${cx0.toFixed(1)} ${cy0.toFixed(1)} ${width.toFixed(1)} ${height.toFixed(1)}`;
	const out = svg
		.replace(vb[0], `viewBox="${box}"`)
		// The white page rect is sized "100%" of the old viewport; pin it to the crop.
		.replace(
			/<rect width="100%" height="100%"/,
			`<rect x="${cx0.toFixed(1)}" y="${cy0.toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}"`
		);
	return { svg: out, width, height };
}
