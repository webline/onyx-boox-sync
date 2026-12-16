/*
 * Booxidian — reduce the styles of an SVG file to what NeoReader understands.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * NeoReader knows classes in an SVG's stylesheet but neither var() nor colours such
 * as color-mix(), so a shape coloured that way comes out black. Text-based:
 * everything else (markers, patterns, classes) stays exactly as drawn.
 */

/** Chains like --a: var(--b) are short; the limit only stops circular definitions. */
const MAX_DEPTH = 10;

/** Index just behind the bracket that closes the one at `open`, or -1. */
function closingIndex(text: string, open: number, pair: "()" | "{}"): number {
	let depth = 0;
	for (let i = open; i < text.length; i++) {
		if (text[i] === pair[0]) depth++;
		else if (text[i] === pair[1] && --depth === 0) return i + 1;
	}
	return -1;
}

/** Drop @media and the like: their variables hold for some conditions only, such as dark mode. */
function withoutConditionalBlocks(css: string): string {
	let out = "";
	let pos = 0;
	for (;;) {
		const at = /@(?:media|supports|container|layer)\b[^{;]*\{/.exec(css.slice(pos));
		if (!at) return out + css.slice(pos);
		out += css.slice(pos, pos + at.index);
		const end = closingIndex(css, pos + at.index + at[0].length - 1, "{}");
		if (end < 0) return out;
		pos = end;
	}
}

function collectDeclarations(block: string, into: Map<string, string>): void {
	for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]*)/g)) into.set(m[1], m[2].trim());
}

/** Variables that hold for the whole drawing: set on svg, :root or *, or on the root's style attribute. */
function documentVariables(svg: string): Map<string, string> {
	const vars = new Map<string, string>();
	for (const style of svg.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)) {
		const css = withoutConditionalBlocks(style[1].replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!\[CDATA\[|\]\]>/g, ""));
		for (const rule of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
			const global = rule[1].split(",").some((s) => /^(svg|:root|svg:root|\*)$/.test(s.trim()));
			if (global) collectDeclarations(rule[2], vars);
		}
	}
	const inline = /<svg\b[^>]*?\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(svg);
	if (inline) collectDeclarations(inline[1] ?? inline[2], vars);
	return vars;
}

function substitute(text: string, vars: Map<string, string>, depth = 0): string {
	let out = "";
	let pos = 0;
	for (;;) {
		const start = text.indexOf("var(", pos);
		const end = start < 0 ? -1 : closingIndex(text, start + 3, "()");
		if (end < 0) return out + text.slice(pos);
		const inner = text.slice(start + 4, end - 1);
		const comma = inner.indexOf(",");
		const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
		const value = vars.get(name) ?? (comma < 0 ? undefined : inner.slice(comma + 1).trim());
		out += text.slice(pos, start);
		out += value === undefined || depth >= MAX_DEPTH ? text.slice(start, end) : substitute(value, vars, depth + 1);
		pos = end;
	}
}

/** A colour as red, green, blue (0–255) and opacity (0–1). */
export type Rgba = [number, number, number, number];
/** Work out any CSS colour; null if it is not one. Needs a browser, hence passed in. */
export type ColorParser = (css: string) => Rgba | null;

const COLOR_FUNCTION = /(^|[^\w-])(?:color-mix|color|oklab|oklch|lab|lch|hwb|hsla?|rgba?)\(/g;
const PLAIN_RGB = /^rgb\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*\)$/;
/** Only behind a colour property: elsewhere "#abcd" may be the id of a marker or pattern. */
const HEX_WITH_ALPHA = /\b((?:fill|stroke|stop-color)\s*[:=]\s*["']?)(#(?:[\da-f]{8}|[\da-f]{4}))\b/gi;

function plainColor(css: string, parse: ColorParser): string {
	const c = parse(css);
	if (!c) return css;
	const rgb = c.slice(0, 3).join(",");
	return c[3] < 1 ? `rgba(${rgb},${c[3]})` : `rgb(${rgb})`;
}

function convertColors(text: string, parse: ColorParser): string {
	let out = "";
	let pos = 0;
	for (const m of text.matchAll(COLOR_FUNCTION)) {
		const start = m.index + m[1].length;
		if (start < pos) continue; // inside a colour already converted
		const end = closingIndex(text, m.index + m[0].length - 1, "()");
		if (end < 0) break;
		const css = text.slice(start, end);
		out += text.slice(pos, start) + (PLAIN_RGB.test(css) ? css : plainColor(css, parse));
		pos = end;
	}
	return (out + text.slice(pos)).replace(HEX_WITH_ALPHA, (_, before: string, hex: string) => before + plainColor(hex, parse));
}

const RGBA = String.raw`rgba\(([\d.]+,[\d.]+,[\d.]+),([\d.]+)\)`;
const opacityOf = (property: string): string => (property === "stop-color" ? "stop-opacity" : `${property}-opacity`);

/** rgba() is CSS, not SVG 1.1; colour and opacity as two properties say the same everywhere. */
function splitAlphaInCss(css: string): string {
	return css.replace(
		new RegExp(String.raw`(^|[^\w-])(fill|stroke|stop-color)\s*:\s*${RGBA}`, "g"),
		(_, before: string, prop: string, rgb: string, alpha: string) =>
			`${before}${prop}:rgb(${rgb}); ${opacityOf(prop)}:${alpha}`
	);
}

function splitAlphaInTag(tag: string): string {
	return splitAlphaInCss(tag).replace(
		new RegExp(String.raw`(\s)(fill|stroke|stop-color)\s*=\s*["']${RGBA}["']`, "g"),
		(all: string, space: string, prop: string, rgb: string, alpha: string) =>
			// A second attribute of that name would make the file invalid.
			new RegExp(String.raw`\s${opacityOf(prop)}\s*=`).test(tag)
				? all
				: `${space}${prop}="rgb(${rgb})" ${opacityOf(prop)}="${alpha}"`
	);
}

/** Rewrite variables and modern colours; an SVG that uses neither is returned unchanged. */
export function simplifySvgStyles(svg: string, parse: ColorParser): string {
	const vars = documentVariables(svg);
	// Quotes (font names) are fine in a stylesheet but would end an attribute.
	const forAttributes = new Map(Array.from(vars, ([k, v]) => [k, v.replace(/"/g, "&quot;").replace(/'/g, "&apos;")]));
	return svg
		.split(/(<style\b[^>]*>[\s\S]*?<\/style>)/)
		.map((part, i) =>
			i % 2
				? splitAlphaInCss(convertColors(substitute(part, vars), parse))
				: part.replace(/<[a-z][^>]*>/gi, (tag) => splitAlphaInTag(convertColors(substitute(tag, forAttributes), parse)))
		)
		.join("");
}
