/*
 * Booxidian — colour helpers for the ePub export.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

/**
 * Mirror a colour's lightness, keeping hue and saturation (colour Boox panels keep
 * their colours). Used for diagrams drawn in dark mode: light ink on dark boxes is
 * the worst case on paper-white e-ink. Obsidian scopes its theme variables to
 * <body>, so rendering the stage in the light theme is not an option.
 */
export function invertLightness(css: string): string {
	const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(css);
	if (!m) return css;
	const [r, g, b] = [m[1], m[2], m[3]].map((v) => Number(v) / 255);
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const l = (max + min) / 2;
	const d = max - min;
	const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
	let h = 0;
	if (d !== 0) {
		if (max === r) h = ((g - b) / d) % 6;
		else if (max === g) h = (b - r) / d + 2;
		else h = (r - g) / d + 4;
	}
	const l2 = 1 - l;
	const c = (1 - Math.abs(2 * l2 - 1)) * s;
	const x = c * (1 - Math.abs((h % 2 + 2) % 2 - 1));
	const [r1, g1, b1] =
		h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
	const o = l2 - c / 2;
	const out = [r1, g1, b1].map((v) => Math.round(Math.min(1, Math.max(0, v + o)) * 255));
	return m[4] !== undefined ? `rgba(${out.join(", ")}, ${m[4]})` : `rgb(${out.join(", ")})`;
}

/** Relative luminance (0 = black, 1 = white) of an rgb()/rgba() colour; null otherwise. */
export function luminance(css: string): number | null {
	const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(css.trim());
	if (!m) return null;
	const [r, g, b] = [m[1], m[2], m[3]].map((v) => {
		const c = Number(v) / 255;
		return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
