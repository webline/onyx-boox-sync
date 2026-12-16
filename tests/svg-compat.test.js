/*
 * Tests for reducing SVG styles to what NeoReader supports.
 * Run with: npm test
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import assert from "node:assert";
import { test } from "node:test";
import { bundleFromSource } from "./helpers/bundle.js";

const { simplifySvgStyles } = await bundleFromSource(
	`export { simplifySvgStyles } from "./src/export/svg-compat";`,
	"svgcompat-"
);

/** Stands in for the browser: knows the colours used below and nothing else. */
const COLORS = {
	"color-mix(in srgb,#000 40%,#fff)": [153, 153, 153, 1],
	"rgba(63,100,128,.14)": [63, 100, 128, 0.14],
	"#3f648024": [63, 100, 128, 0.141],
};
const resolve = (svg) => simplifySvgStyles(svg, (css) => COLORS[css] ?? null);

test("variables are replaced in the stylesheet and in attributes, chains included", () => {
	const out = resolve(`<svg><style>svg{--a:var(--b); --b:#123}.x{fill:var(--a)}</style><path stroke="var(--b)"/></svg>`);
	assert.match(out, /\.x\{fill:#123\}/);
	assert.match(out, /<path stroke="#123"\/>/);
});

test("fallbacks apply, unknown variables and circular ones do not hang", () => {
	const out = resolve(`<svg><style>svg{--a:var(--b);--b:var(--a)}.x{fill:var(--none, rgb(1,2,3));stroke:var(--none)}.y{fill:var(--a)}</style></svg>`);
	assert.match(out, /\.x\{fill:rgb\(1,2,3\);stroke:var\(--none\)\}/);
});

test("dark-mode and class-scoped definitions do not win over the drawing's own", () => {
	const out = resolve(`<svg><style>:root{--a:#fff}@media (prefers-color-scheme: dark){:root{--a:#000}}.dark{--a:#111}.x{fill:var(--a)}</style></svg>`);
	assert.match(out, /\.x\{fill:#fff\}/);
});

test("quoted font names stay valid inside an attribute", () => {
	const out = resolve(`<svg style='--f:"SF Mono",serif'><text font-family="var(--f)">a</text></svg>`);
	assert.match(out, /font-family="&quot;SF Mono&quot;,serif"/);
});

test("rgba colours become colour plus opacity", () => {
	const out = resolve(`<svg><style>svg{--a:rgba(63,100,128,.14)}.x{fill:var(--a); stroke:red}</style></svg>`);
	assert.match(out, /\.x\{fill:rgb\(63,100,128\); fill-opacity:0\.14; stroke:red\}/);
});

test("color-mix() is worked out, also when it is built from variables", () => {
	const out = resolve(`<svg><style>svg{--a:#000}.x{fill:color-mix(in srgb,var(--a) 40%,#fff)}</style></svg>`);
	assert.match(out, /\.x\{fill:rgb\(153,153,153\)\}/);
});

test("translucent colours in attributes are split without doubling an attribute", () => {
	const out = resolve(`<svg><path fill="#3f648024"/><path fill="rgba(63,100,128,.14)" fill-opacity="1"/></svg>`);
	assert.match(out, /<path fill="rgb\(63,100,128\)" fill-opacity="0\.141"\/>/);
	assert.strictEqual(out.match(/fill-opacity/g).length, 2);
});

test("an SVG with plain colours is returned unchanged, ids that look like colours too", () => {
	const svg = `<svg><style>.x{fill:rgb(1, 2, 3);stroke:#abc;marker-end:url(#abcd)}</style><use href="#abcd"/><text>lab(1) &lt; var(--x)</text></svg>`;
	assert.strictEqual(resolve(svg), svg);
});
