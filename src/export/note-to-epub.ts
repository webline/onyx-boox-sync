/*
 * Booxidian — export a note as an ePub for reading on the Boox.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * No Pandoc: the note goes through Obsidian's own MarkdownRenderer, so wikilinks,
 * embeds, callouts, footnotes and plugin output render exactly as in reading view.
 * The rendered DOM is then reduced to plain XHTML (Obsidian UI chrome and classes
 * removed, images copied into the book, links that lead out of the book flattened)
 * and serialized with XMLSerializer, which yields well-formed XHTML by construction.
 * Works on desktop and mobile; only the optional copy to an external folder needs fs.
 */

import { App, Component, MarkdownRenderer, TFile, getFrontMatterInfo, loadMathJax, normalizePath, requestUrl } from "obsidian";
import { BooxSyncSettings } from "../settings";
import { ensureFolder } from "../importer/import";
import { sanitizeFileName } from "../importer/render-note";
import { currentLanguage, t } from "../i18n";
import { EpubChapter, EpubResource, EpubTocEntry, buildEpub, frontmatterString, stableUuid } from "./epub-package";
import { invertLightness, luminance } from "./color";
import { lightVariant } from "./remote";
import { Rgba, simplifySvgStyles } from "./svg-compat";
import { needsStacking } from "./table-layout";
import { OutlineHeading, buildOutline, listedHeadings, mainLevel, removeSections } from "./outline";
import { fixedSpaces, keepNumbersTogether, keepUnitsTogether } from "./typography";

export interface EpubExportResult {
	vaultPath: string;
	/** Absolute path of the extra copy in the external folder, if one was written. */
	externalPath?: string;
	/** Images that could not be included (remote, unreadable or unsupported). */
	skippedImages: number;
}

/** Longest image edge in the book. Boox panels top out around 1872 px; more only bloats the file. */
const MAX_IMAGE_EDGE = 1600;

/** PNGs below this size are kept as they are; converting them gains nothing noticeable. */
const PNG_KEEP_BYTES = 100 * 1024;

const MIME_EXTENSIONS: Record<string, string> = {
	"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/svg+xml": "svg",
	"image/webp": "webp", "image/avif": "avif", "image/bmp": "bmp",
};

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "avif", "bmp"]);

/** Obsidian UI chrome that has no place in a book. */
const CHROME_SELECTOR = [
	".copy-code-button",
	".collapse-indicator",
	".heading-collapse-indicator",
	".list-collapse-indicator",
	".markdown-embed-link",
	".file-embed-link",
	".embed-title",
	".markdown-embed-title",
	".callout-icon",
	".callout-fold",
	".edit-block-button",
	".frontmatter",
	".frontmatter-container",
	".metadata-container",
	".mod-header",
	".mod-footer",
	"svg.svg-icon",
].join(",");

/** Removed with their content. */
const DROP_ELEMENTS = new Set([
	"script", "style", "button", "iframe", "video", "audio", "object", "embed", "canvas",
	"form", "textarea", "select", "template", "noscript", "link", "meta",
]);

/** Kept as they are (attributes filtered); anything else is unwrapped to its children. */
const KEEP_ELEMENTS = new Set([
	"p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code",
	"em", "strong", "b", "i", "u", "s", "del", "ins", "sub", "sup", "mark", "a", "img", "br",
	"hr", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "colgroup", "col",
	"dl", "dt", "dd", "section", "figure", "figcaption", "small", "abbr", "kbd", "q", "cite",
	"svg", "math",
]);

const KEEP_ATTRIBUTES: Record<string, string[]> = {
	"*": ["id", "title", "lang"],
	a: ["href"],
	img: ["src", "alt"],
	ol: ["start"],
	th: ["colspan", "rowspan"],
	td: ["colspan", "rowspan"],
	col: ["span"],
	colgroup: ["span"],
};

/** Classes this module assigns itself and the stylesheet styles; all others go. */
const KEEP_CLASSES = new Set([
	"callout", "callout-title", "task", "embed-missing", "footnotes",
	"record", "record-title", "record-field", "record-label",
]);

/** Resolve once the renderer's async work (embeds, Mermaid, plugin blocks) has gone quiet. */
function settle(el: HTMLElement, quietMs = 400, maxMs = 8000): Promise<void> {
	return new Promise((resolve) => {
		let quiet = window.setTimeout(done, quietMs);
		const hard = window.setTimeout(done, maxMs);
		const observer = new MutationObserver(() => {
			window.clearTimeout(quiet);
			quiet = window.setTimeout(done, quietMs);
		});
		observer.observe(el, { childList: true, subtree: true, attributes: true });
		function done(): void {
			observer.disconnect();
			window.clearTimeout(quiet);
			window.clearTimeout(hard);
			resolve();
		}
	});
}

function unwrap(el: Element): void {
	el.replaceWith(...Array.from(el.childNodes));
}

function insideForeign(el: Element): boolean {
	const parent = el.parentElement;
	return !!parent && !!parent.closest("svg, math");
}

function canvasToBytes(canvas: HTMLCanvasElement, type: string): Promise<Uint8Array | null> {
	return new Promise((resolve) => {
		canvas.toBlob(
			(blob) => {
				if (!blob) return resolve(null);
				void blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), () => resolve(null));
			},
			type,
			0.85
		);
	});
}

/**
 * Bring an image into a shape NeoReader handles well: PNG/JPEG/GIF/SVG pass through
 * when small enough; large rasters are scaled down; photos stored as PNG become JPEG;
 * WebP/AVIF/BMP are re-encoded, because ePub reading systems are only required to support the core image types.
 */
/** Let the browser work out a colour: mixed with itself, any notation comes back as plain sRGB. */
function cssColorParser(): (css: string) => Rgba | null {
	const ctx = createEl("canvas").getContext("2d");
	return (css) => {
		if (!ctx) return null;
		ctx.fillStyle = "#000000"; // stays if the next line is not a valid colour
		ctx.fillStyle = `color-mix(in srgb, ${css}, ${css})`;
		const m = /^color\(srgb ([^ )]+) ([^ )]+) ([^ )]+)(?: \/ ([^ )]+))?\)$/.exec(String(ctx.fillStyle));
		if (!m) return null;
		const channel = (v: string): number => Math.round(Math.min(1, Math.max(0, Number(v))) * 255);
		return [channel(m[1]), channel(m[2]), channel(m[3]), Math.round(Number(m[4] ?? 1) * 1000) / 1000];
	};
}

async function prepareImage(
	bytes: Uint8Array,
	ext: string
): Promise<{ data: Uint8Array; mediaType: string; ext: string } | null> {
	if (ext === "svg") {
		const source = new TextDecoder().decode(bytes);
		const simplified = simplifySvgStyles(source, cssColorParser());
		const data = simplified === source ? bytes : new TextEncoder().encode(simplified);
		return { data, mediaType: "image/svg+xml", ext };
	}
	if (ext === "gif") return { data: bytes, mediaType: "image/gif", ext };
	const isPng = ext === "png";
	const isJpeg = ext === "jpg" || ext === "jpeg";

	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
	} catch {
		// Undecodable here; pass the core types through and let the reader try.
		if (isPng) return { data: bytes, mediaType: "image/png", ext };
		if (isJpeg) return { data: bytes, mediaType: "image/jpeg", ext: "jpg" };
		return null;
	}
	const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
	if (scale === 1 && isPng && bytes.length <= PNG_KEEP_BYTES) return { data: bytes, mediaType: "image/png", ext };
	if (scale === 1 && isJpeg) return { data: bytes, mediaType: "image/jpeg", ext: "jpg" };

	const canvas = createEl("canvas");
	canvas.width = Math.max(1, Math.round(bitmap.width * scale));
	canvas.height = Math.max(1, Math.round(bitmap.height * scale));
	const ctx = canvas.getContext("2d");
	if (!ctx) return null;
	ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	const png = !isPng ? null : scale === 1 ? bytes : await canvasToBytes(canvas, "image/png");

	// JPEG on white: transparency turns black in JPEG and means nothing on paper-white e-ink.
	ctx.globalCompositeOperation = "destination-over";
	ctx.fillStyle = "#ffffff";
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	const jpeg = await canvasToBytes(canvas, "image/jpeg");

	// PNG keeps line art and screenshots crisp and compresses them well
	// (measured: JPEG saves about half). Photos shrink to a tenth, so a quarter tells them apart.
	if (png && (!jpeg || png.length <= PNG_KEEP_BYTES || jpeg.length * 4 >= png.length)) {
		return { data: png, mediaType: "image/png", ext: "png" };
	}
	return jpeg ? { data: jpeg, mediaType: "image/jpeg", ext: "jpg" } : null;
}

interface Fetched {
	bytes: Uint8Array;
	/** MIME type without parameters, lower case. */
	type: string;
}

/**
 * Read a data: or blob: URL. No network is involved, and requestUrl only speaks
 * http(s), so XMLHttpRequest is the one way to get at a blob: URL's bytes.
 */
function readInMemoryUrl(url: string): Promise<Fetched> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open("GET", url);
		xhr.responseType = "arraybuffer";
		xhr.onload = () =>
			resolve({
				bytes: new Uint8Array(xhr.response as ArrayBuffer),
				type: (xhr.getResponseHeader("content-type") ?? "").split(";")[0].trim().toLowerCase(),
			});
		xhr.onerror = () => reject(new Error("in-memory picture is not readable"));
		xhr.send();
	});
}

const REMOTE_TIMEOUT_MS = 15000;

async function fetchRemote(url: string): Promise<Fetched | null> {
	const res = await Promise.race([
		requestUrl({ url, throw: false }),
		new Promise<null>((resolve) => window.setTimeout(() => resolve(null), REMOTE_TIMEOUT_MS)),
	]);
	if (!res || res.status >= 400) return null;
	const type = (res.headers["content-type"] ?? res.headers["Content-Type"] ?? "").split(";")[0].trim().toLowerCase();
	return { bytes: new Uint8Array(res.arrayBuffer), type };
}

class ImageCollector {
	readonly resources: EpubResource[] = [];
	skipped = 0;
	private readonly byPath = new Map<string, string | null>();

	constructor(
		private readonly app: App,
		private readonly sourcePath: string,
		private readonly includeRemote: boolean
	) {}

	resolveLink(linktext: string): TFile | null {
		const path = linktext.split("|")[0].split("#")[0].trim();
		if (!path) return null;
		return this.app.metadataCache.getFirstLinkpathDest(path, this.sourcePath);
	}

	/**
	 * Map a rendered <img src> (an app:// or capacitor:// resource URL) back to its
	 * vault file. The note's own resource URL shows what precedes a vault path, so the
	 * file is looked up directly instead of going through every file in the vault.
	 */
	resolveResourceUrl(src: string): TFile | null {
		// The URL carries the name as it is on disk, where an umlaut may be decomposed;
		// Obsidian's vault paths are always NFC.
		const decode = (url: string): string => decodeURIComponent(url.split("?")[0]).normalize("NFC");
		try {
			const own = decode(this.app.vault.adapter.getResourcePath(this.sourcePath));
			const url = decode(src);
			if (!own.endsWith(this.sourcePath)) return null;
			const root = own.slice(0, -this.sourcePath.length);
			if (!url.startsWith(root)) return null;
			const file = this.app.vault.getFileByPath(url.slice(root.length));
			return file && IMAGE_EXTENSIONS.has(file.extension.toLowerCase()) ? file : null;
		} catch {
			return null; // not a valid URL encoding, so not one of Obsidian's
		}
	}

	/**
	 * Copy a picture given by URL into the book: data:/blob: URLs a plugin generated in
	 * memory, and — when the setting allows — http(s) images the note shows, such as a
	 * PlantUML diagram from its server.
	 */
	async addUrl(url: string): Promise<string | null> {
		const remote = /^https?:/i.test(url);
		if (remote && !this.includeRemote) return null;
		if (this.byPath.has(url)) return this.byPath.get(url) ?? null;
		let href: string | null = null;
		try {
			const fetched = remote ? await fetchRemote(lightVariant(url)) : await readInMemoryUrl(url);
			const ext = fetched ? (MIME_EXTENSIONS[fetched.type] ?? (remote ? "bin" : "")) : "";
			const prepared = fetched && ext ? await prepareImage(fetched.bytes, ext) : null;
			if (prepared) {
				href = `images/img-${this.resources.length + 1}.${prepared.ext}`;
				this.resources.push({ href, mediaType: prepared.mediaType, data: prepared.data });
			}
		} catch (e) {
			console.error(`Booxidian: could not fetch picture ${remote ? url : "(in memory)"}`, e);
		}
		this.byPath.set(url, href);
		return href;
	}

	/** Copy a vault image into the book once; returns its href or null if unusable. */
	async add(file: TFile): Promise<string | null> {
		if (this.byPath.has(file.path)) return this.byPath.get(file.path) ?? null;
		let href: string | null = null;
		try {
			const bytes = new Uint8Array(await this.app.vault.readBinary(file));
			const prepared = await prepareImage(bytes, file.extension.toLowerCase());
			if (prepared) {
				href = `images/img-${this.resources.length + 1}.${prepared.ext}`;
				this.resources.push({ href, mediaType: prepared.mediaType, data: prepared.data });
			}
		} catch (e) {
			console.error(`Booxidian: could not read image ${file.path}`, e);
		}
		if (!href) this.skipped++;
		this.byPath.set(file.path, href);
		return href;
	}
}

function placeholder(text: string): HTMLElement {
	return createSpan({ cls: "embed-missing", text: `[${text}]` });
}

async function replaceEmbeds(root: HTMLElement, images: ImageCollector): Promise<void> {
	// Innermost first, so a note embed is unwrapped only after its own embeds are done.
	const embeds = Array.from(root.querySelectorAll(".internal-embed")).reverse();
	for (const embed of embeds) {
		const link = embed.getAttribute("src") ?? "";
		const label = embed.getAttribute("alt") || link;
		const target = images.resolveLink(link);
		const ext = target?.extension.toLowerCase() ?? link.split(".").pop()?.toLowerCase() ?? "";

		if (target && IMAGE_EXTENSIONS.has(ext)) {
			const href = await images.add(target);
			if (href) {
				const img = createEl("img");
				img.setAttribute("src", href);
				const alt = embed.getAttribute("alt");
				img.setAttribute("alt", alt && alt !== link ? alt : target.basename);
				embed.replaceWith(img);
			} else {
				embed.replaceWith(placeholder(label));
			}
			continue;
		}

		// Plugins (Excalidraw and others) render their own files as a picture inside
		// the embed; the file itself is no image, but the picture is what to keep.
		const graphic = embed.querySelector("svg:not(.svg-icon), img");
		if (graphic && !embed.querySelector(".markdown-embed-content")) {
			embed.replaceWith(graphic);
			continue;
		}

		const content = embed.querySelector(".markdown-embed-content");
		if (content) {
			// A note embed on its own line sits in a <p>; its headings and paragraphs
			// must replace that <p>, not nest in it (invalid XHTML, readers stumble).
			const parent = embed.parentElement;
			const alone =
				parent?.localName === "p" &&
				Array.from(parent.childNodes).every((n) => n === embed || !n.textContent?.trim());
			(alone ? parent : embed).replaceWith(...Array.from(content.childNodes));
			continue;
		}
		embed.replaceWith(placeholder(label));
	}

	for (const img of Array.from(root.querySelectorAll("img"))) {
		const src = img.getAttribute("src") ?? "";
		if (src.startsWith("images/")) continue;
		let href: string | null = null;
		let file: TFile | null = null;
		if (/^(data|blob|https?):/i.test(src)) {
			// In-memory pictures (Excalidraw as PNG) and web images (PlantUML server).
			href = await images.addUrl(src);
		} else {
			file = images.resolveResourceUrl(src);
			href = file ? await images.add(file) : null;
		}
		if (href) {
			img.setAttribute("src", href);
			if (!img.getAttribute("alt")) img.setAttribute("alt", file?.basename ?? "");
		} else {
			// Not copied (remote images switched off, unreachable or unsupported): ePub
			// forbids remote images, and the Boox is usually offline while reading.
			images.skipped++;
			img.replaceWith(placeholder(imageLabel(img, src)));
		}
	}
}

const DIAGRAM_NAMES: Record<string, string> = {
	plantuml: "PlantUML", mermaid: "Mermaid", graphviz: "Graphviz", dot: "Graphviz",
	tikz: "TikZ", d2: "D2", kroki: "Kroki",
};

/**
 * Placeholder text for a picture that could not come along. Never the URL's last
 * segment: for a diagram server (PlantUML) that is a page-long encoded string.
 */
function imageLabel(img: Element, src: string): string {
	const alt = img.getAttribute("alt")?.trim();
	if (alt) return alt;
	const block = img.closest('[class*="block-language-"]');
	const lang = block && /block-language-(\S+)/.exec(block.className)?.[1];
	if (lang) return t("epub.diagram", { lang: DIAGRAM_NAMES[lang] ?? lang.charAt(0).toUpperCase() + lang.slice(1) });
	try {
		return t("epub.remoteImage", { host: new URL(src).hostname });
	} catch {
		return t("epub.image");
	}
}

interface MathJaxLike {
	tex2chtml: (source: string, options?: { display?: boolean }) => Element;
	tex2mml: (source: string, options?: { display?: boolean }) => string;
}

const TEX_ATTR = "data-booxidian-tex";
const DISPLAY_ATTR = "data-booxidian-display";

function mathJax(): MathJaxLike | null {
	const mj = (window as unknown as { MathJax?: Partial<MathJaxLike> }).MathJax;
	return mj?.tex2chtml && mj.tex2mml ? (mj as MathJaxLike) : null;
}

/**
 * Obsidian renders formulas to MathJax CHTML (custom elements + web fonts), which no
 * reader can display, and keeps no TeX source. While the note renders, tag every
 * container MathJax produces with its source, so it can be re-typeset as MathML (part
 * of ePub 3). Returns the restore function; the tag is an attribute rather than a
 * lookup table because Obsidian may hand out clones of cached formula nodes.
 */
async function captureMathSources(): Promise<() => void> {
	try {
		await loadMathJax();
	} catch {
		return () => undefined;
	}
	const mj = mathJax();
	if (!mj) return () => undefined;
	const original = mj.tex2chtml;
	mj.tex2chtml = function (this: unknown, source: string, options?: { display?: boolean }): Element {
		const node = original.call(this, source, options);
		try {
			node.setAttribute(TEX_ATTR, source);
			node.setAttribute(DISPLAY_ATTR, options?.display ? "block" : "inline");
		} catch {
			/* not an element — leave it untagged, it falls back to text */
		}
		return node;
	};
	return () => {
		mj.tex2chtml = original;
	};
}

function texToMathMl(doc: Document, tex: string, display: boolean): Element | null {
	const mj = mathJax();
	if (!mj) return null;
	try {
		const xml = new DOMParser().parseFromString(mj.tex2mml(tex, { display }), "application/xml");
		const math = xml.documentElement;
		if (math.localName !== "math" || xml.getElementsByTagName("parsererror").length) return null;
		// MathJax bookkeeping attributes are not MathML; epubcheck rejects them.
		for (const el of [math, ...Array.from(math.querySelectorAll("*"))]) {
			for (const attr of Array.from(el.attributes)) {
				if (attr.name.startsWith("data-") || attr.name === "class") el.removeAttribute(attr.name);
			}
		}
		if (!math.getAttribute("alttext")) math.setAttribute("alttext", tex);
		// NeoReader ignores display="block" for sizing (centring comes from the
		// stylesheet) and displaystyle on <math> as well; the older MathML 3 form, an
		// <mstyle displaystyle="true"> around the content, is the remaining lever for
		// display-size operators.
		if (display) {
			math.setAttribute("display", "block");
			const style = xml.createElementNS("http://www.w3.org/1998/Math/MathML", "mstyle");
			style.setAttribute("displaystyle", "true");
			style.append(...Array.from(math.childNodes));
			math.appendChild(style);
		}
		return doc.importNode(math, true);
	} catch {
		return null;
	}
}

/** Replace MathJax CHTML with MathML; without a captured source, keep the formula's text. */
function replaceMath(root: HTMLElement): void {
	const doc = root.ownerDocument;
	for (const container of Array.from(root.querySelectorAll("mjx-container"))) {
		const tex = container.getAttribute(TEX_ATTR) ?? container.closest(`[${TEX_ATTR}]`)?.getAttribute(TEX_ATTR);
		const display = container.getAttribute(DISPLAY_ATTR) === "block" || container.getAttribute("display") === "true";
		const math = tex ? texToMathMl(doc, tex, display) : null;
		if (math) container.replaceWith(math);
		else container.replaceWith(placeholder(tex || container.textContent?.trim() || "math"));
	}
}

const SVG_SHAPES = new Set(["rect", "path", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan"]);
const SVG_PAINT = [
	"fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin",
	"opacity", "fill-opacity", "stroke-opacity",
];
const SVG_TEXT = ["font-size", "font-weight", "font-style", "text-anchor"];
/** Initial values — writing them out only bloats the file. */
const SVG_DEFAULTS: Record<string, string> = {
	opacity: "1", "fill-opacity": "1", "stroke-opacity": "1", "stroke-dasharray": "none",
	"stroke-linecap": "butt", "stroke-linejoin": "miter", "font-style": "normal", "font-weight": "400",
	"text-anchor": "start",
};

/**
 * Diagram renderers (Mermaid and friends) style their SVG through CSS custom
 * properties and theme classes that only exist inside Obsidian — in a reader every
 * shape would fall back to solid black. While the SVG is still on stage, bake the
 * computed values into presentation attributes on every drawn shape and drop the
 * styling hooks.
 */
function inlineSvgStyles(root: HTMLElement): void {
	const view = root.ownerDocument.defaultView;
	if (!view) return;
	const appIsDark = root.ownerDocument.body.classList.contains("theme-dark");
	for (const svg of Array.from(root.querySelectorAll("svg"))) {
		if (svg.parentElement?.closest("svg") || svg.classList.contains("svg-icon")) continue;
		const nodes = [svg, ...Array.from(svg.querySelectorAll("*"))];
		const shapes = nodes.filter((el) => SVG_SHAPES.has(el.localName) && !el.closest("foreignObject"));
		const computed = shapes.map((el) => view.getComputedStyle(el));
		// Dark-palette test per diagram, not per app theme: a theme-coloured diagram
		// (Mermaid) follows the app, a drawing with its own colours (Excalidraw) may not.
		// Light text means dark boxes behind it — mirror it for paper-white e-ink.
		const textLum = shapes
			.map((el, i) => (el.localName === "text" || el.localName === "tspan" ? luminance(computed[i].fill) : null))
			.filter((l): l is number => l !== null);
		const dark = textLum.length
			? textLum.reduce((a, b) => a + b, 0) / textLum.length > 0.6
			: appIsDark;
		shapes.forEach((el, i) => {
			const cs = computed[i];
			const isText = el.localName === "text" || el.localName === "tspan";
			for (const prop of isText ? [...SVG_PAINT, ...SVG_TEXT] : SVG_PAINT) {
				let value = cs.getPropertyValue(prop).trim();
				if (dark && (prop === "fill" || prop === "stroke")) value = invertLightness(value);
				if (value && value !== SVG_DEFAULTS[prop]) el.setAttribute(prop, value);
				else if (value) el.removeAttribute(prop);
			}
			if (isText) el.setAttribute("font-family", "sans-serif");
		});
		for (const el of nodes) {
			for (const attr of Array.from(el.attributes)) {
				const n = attr.name;
				// var() survives on groups whose shapes now carry the resolved value.
				const hook = n === "style" || n === "class" || n === "role" || n.startsWith("data-") || n.startsWith("aria-");
				if (hook || attr.value.includes("var(")) el.removeAttribute(n);
			}
		}
		// <style> carries theme classes and embedded web fonts (Excalidraw's hand-drawn
		// font as a data URL) — the baked attributes and sans-serif replace both.
		svg.querySelectorAll("style, metadata").forEach((s) => s.remove());
	}
}

function replaceCallouts(root: HTMLElement, keep: WeakSet<Element>): void {
	for (const callout of Array.from(root.querySelectorAll(".callout")).reverse()) {
		const box = createDiv({ cls: "callout" });
		keep.add(box);
		const inner = callout.querySelector(".callout-title-inner");
		const content = callout.querySelector(".callout-content");
		const title = createEl("p");
		if (inner?.textContent?.trim()) title.append(...Array.from(inner.childNodes));
		else title.textContent = callout.getAttribute("data-callout") ?? "";
		// A callout written entirely on its title line is body text, not a heading —
		// in bold it would be a black wall.
		if (content?.textContent?.trim() || content?.querySelector("img, svg, math")) title.className = "callout-title";
		if (title.textContent?.trim()) box.appendChild(title);
		if (content) box.append(...Array.from(content.childNodes));
		callout.replaceWith(box);
	}
}

/** Rewrite the prose of `root`; code, formulas and diagrams keep their exact text. */
function mapText(root: Element, map: (text: string) => string): void {
	const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	while (walker.nextNode()) {
		const node = walker.currentNode;
		if (node.parentElement?.closest("pre, code, svg, math")) continue;
		const text = node.nodeValue ?? "";
		const mapped = map(text);
		if (mapped !== text) node.nodeValue = mapped;
	}
}

/** NeoReader ignores font-weight from the stylesheet; only a real <strong> comes out bold. */
function embolden(el: Element): void {
	el.querySelectorAll("strong, b").forEach(unwrap);
	const strong = createEl("strong");
	strong.append(...Array.from(el.childNodes));
	el.appendChild(strong);
}

/**
 * Turn tables that do not fit a narrow page into one block per row: the first cell
 * as its title, the others below it as "Column: value" across the full line.
 * Tables of short values (times, numbers) stay tables.
 */
function stackWideTables(root: HTMLElement, keep: WeakSet<Element>): void {
	const div = (cls: string): HTMLElement => {
		const el = createDiv({ cls });
		keep.add(el);
		return el;
	};
	const hasContent = (cell: Element): boolean =>
		!!cell.textContent?.trim() || !!cell.querySelector("img, svg, math");

	// Innermost first: a nested table is settled before its outer one is measured.
	for (const table of Array.from(root.querySelectorAll("table")).reverse()) {
		const rows = Array.from(table.rows).map((r) => Array.from(r.cells));
		// Merged cells have no one-to-one column, so such a table cannot be taken apart.
		if (rows.some((r) => r.some((c) => c.colSpan > 1 || c.rowSpan > 1))) continue;
		if (!rows[0]?.every((c) => c.localName === "th")) continue;
		if (!needsStacking(rows.map((r) => r.map((c) => c.textContent ?? "")))) continue;

		const labels = rows[0].map((c) => c.textContent?.trim() ?? "");
		const records = rows.slice(1).map((cells) => {
			const record = div("record");
			cells.forEach((cell, c) => {
				if (!hasContent(cell)) return;
				const line = div(c === 0 ? "record-title" : "record-field");
				// With two columns the label would only repeat itself on every row.
				if (c > 0 && labels[c] && labels.length > 2) {
					const label = createEl("em", { cls: "record-label", text: `${labels[c]}:` });
					line.append(label, " ");
				}
				line.append(...Array.from(cell.childNodes));
				record.appendChild(line);
			});
			return record;
		});
		const caption = table.caption;
		if (caption) {
			const p = createEl("p");
			p.append(...Array.from(caption.childNodes));
			table.before(p);
		}
		table.replaceWith(...records.filter((r) => r.childNodes.length));
	}
}

function replaceTasks(root: HTMLElement): void {
	for (const box of Array.from(root.querySelectorAll('input[type="checkbox"]'))) {
		const checked = (box as HTMLInputElement).checked || box.hasAttribute("checked");
		box.closest("li")?.classList.add("task");
		box.replaceWith(root.ownerDocument.createTextNode(checked ? "☑ " : "☐ "));
	}
}

function replaceDetails(root: HTMLElement): void {
	for (const summary of Array.from(root.querySelectorAll("summary"))) {
		const p = createEl("p");
		const strong = createEl("strong");
		strong.append(...Array.from(summary.childNodes));
		p.appendChild(strong);
		summary.replaceWith(p);
	}
}

/**
 * Links to other notes lead nowhere on the device, so they become plain text;
 * links to a heading of this note become in-book anchors once headings have ids.
 */
function rewriteLinks(root: HTMLElement): void {
	const headingIds = new Map<string, string>();
	for (const h of Array.from(root.querySelectorAll("h1, h2, h3, h4, h5, h6"))) {
		const key = (h.getAttribute("data-heading") ?? h.textContent ?? "").trim().toLowerCase();
		if (key && h.id && !headingIds.has(key)) headingIds.set(key, h.id);
	}
	for (const a of Array.from(root.querySelectorAll("a"))) {
		const href = a.getAttribute("href") ?? "";
		const isTag = a.classList.contains("tag");
		if (!isTag && /^(https?|mailto):/i.test(href)) continue;
		if (!isTag && href.startsWith("#") && !a.classList.contains("internal-link")) continue; // footnotes
		const heading = a.classList.contains("internal-link") && href.startsWith("#")
			? headingIds.get(decodeURIComponent(href.slice(1)).trim().toLowerCase())
			: undefined;
		if (heading) {
			a.setAttribute("href", `#${heading}`);
			a.removeAttribute("class");
			continue;
		}
		const span = createSpan();
		span.append(...Array.from(a.childNodes));
		a.replaceWith(span);
	}
}

function assignHeadingIds(root: HTMLElement): void {
	let n = 0;
	for (const h of Array.from(root.querySelectorAll("h1, h2, h3, h4, h5, h6"))) h.id = `h-${++n}`;
}

/** Reduce every element to plain XHTML: unknown wrappers unwrapped, attributes whitelisted. */
function normalizeElements(root: HTMLElement, keep: WeakSet<Element>): void {
	for (const el of Array.from(root.querySelectorAll("*"))) {
		if (!el.isConnected || insideForeign(el)) continue;
		const tag = el.localName.toLowerCase();
		if (DROP_ELEMENTS.has(tag)) {
			el.remove();
			continue;
		}
		const keepDiv = (tag === "div" || tag === "span") && (keep.has(el) || el.classList.contains("embed-missing"));
		if (!KEEP_ELEMENTS.has(tag) && !keepDiv) {
			unwrap(el);
			continue;
		}
		if (tag === "svg" || tag === "math") continue;

		const allowed = new Set([...KEEP_ATTRIBUTES["*"], ...(KEEP_ATTRIBUTES[tag] ?? [])]);
		const classes = Array.from(el.classList).filter((c) => KEEP_CLASSES.has(c));
		for (const attr of Array.from(el.attributes)) {
			if (attr.name === "class") continue;
			if (!allowed.has(attr.name)) el.removeAttribute(attr.name);
		}
		if (classes.length) el.setAttribute("class", classes.join(" "));
		else el.removeAttribute("class");
		// XML ids must be NCNames; Obsidian's are, a pasted raw-HTML one may not be.
		if (el.id && !/^[A-Za-z_][\w.-]*$/.test(el.id)) el.removeAttribute("id");
	}
}

interface ChapterNodes {
	title: string;
	box: HTMLElement;
}

/**
 * Split at every heading down to `level` (1 = H1 only) — each gets its own file, so it
 * starts on a fresh page on the device.
 */
function splitChapters(root: HTMLElement, bookTitle: string, level: number): ChapterNodes[] {
	const chapters: ChapterNodes[] = [];
	let current: ChapterNodes | null = null;
	for (const node of Array.from(root.childNodes)) {
		// nodeName instead of instanceof Element: the note may be rendered in a popout window,
		// whose Element is a different class.
		const heading = /^h([1-6])$/i.exec(node.nodeName);
		const starts = !!heading && Number(heading[1]) <= level;
		if (starts || !current) {
			if (!starts && node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) continue;
			current = { title: starts ? node.textContent?.trim() || bookTitle : bookTitle, box: createDiv() };
			chapters.push(current);
		}
		current.box.appendChild(node);
	}
	return chapters.filter((c) => c.box.textContent?.trim() || c.box.querySelector("img, svg, math"));
}

/** A fragment link whose target ended up in another chapter file needs that file name. */
function fixFragmentLinks(chapters: ChapterNodes[], hrefs: string[]): void {
	const fileOf = new Map<string, string>();
	chapters.forEach((c, i) => {
		for (const el of Array.from(c.box.querySelectorAll("[id]"))) fileOf.set(el.id, hrefs[i]);
	});
	chapters.forEach((c, i) => {
		for (const a of Array.from(c.box.querySelectorAll('a[href^="#"]'))) {
			const id = decodeURIComponent((a.getAttribute("href") ?? "").slice(1));
			const file = fileOf.get(id);
			if (!file) unwrap(a);
			else if (file !== hrefs[i]) a.setAttribute("href", `${file}#${id}`);
		}
	});
}

function serializeChildren(box: HTMLElement): string {
	const serializer = new XMLSerializer();
	return Array.from(box.childNodes)
		.map((n) => serializer.serializeToString(n))
		.join("")
		// XMLSerializer repeats the XHTML namespace on every top-level node; the
		// document root already declares it.
		.replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, "");
}

/** A frontmatter `lang` that is not a valid BCP 47 tag must not abort the export. */
function localDate(d: Date, language: string): string {
	try {
		return d.toLocaleDateString(language);
	} catch {
		return d.toISOString().slice(0, 10);
	}
}

/** The book title a note gets unless the user enters another one. */
export function noteTitle(app: App, file: TFile): string {
	return frontmatterString(app.metadataCache.getFileCache(file)?.frontmatter?.title) ?? file.basename;
}

export async function noteOutline(app: App, file: TFile): Promise<OutlineHeading[]> {
	return buildOutline(await app.vault.cachedRead(file), app.metadataCache.getFileCache(file)?.headings ?? []);
}

export interface EpubExportOptions {
	/** Replaces the title from the note. */
	title?: string;
	writeExternal?: (folder: string, name: string, data: Uint8Array) => Promise<string>;
}

/** Render `file` and write `<epubExportFolder>/<title>.epub` (plus the external copy, if set). */
export async function exportNoteToEpub(
	app: App,
	settings: BooxSyncSettings,
	file: TFile,
	{ title: customTitle, writeExternal }: EpubExportOptions = {}
): Promise<EpubExportResult> {
	let raw = await app.vault.cachedRead(file);
	const excluded = settings.epubExcludedSections[file.path] ?? [];
	if (excluded.length) raw = removeSections(raw, await noteOutline(app, file), excluded);
	const markdown = raw.slice(getFrontMatterInfo(raw).contentStart);
	const fm = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
	const title = customTitle ?? noteTitle(app, file);
	const author = frontmatterString(fm.author) ?? frontmatterString(fm.authors);
	const language = frontmatterString(fm.lang) ?? frontmatterString(fm.language) ?? currentLanguage();

	// Rendered off-screen but attached: Mermaid and other renderers measure layout,
	// which a detached element does not have.
	const stage = activeDocument.body.createDiv({ cls: "booxidian-epub-stage" });
	const component = new Component();
	component.load();
	const images = new ImageCollector(app, file.path, settings.epubIncludeRemoteImages);
	const keep = new WeakSet<Element>();
	let chapters: ChapterNodes[];
	try {
		const restoreMath = await captureMathSources();
		try {
			const rendered = settle(stage);
			await MarkdownRenderer.render(app, markdown, stage, file.path, component);
			await rendered;
			await settle(stage, 300, 4000);
		} finally {
			restoreMath();
		}

		stage.querySelectorAll(CHROME_SELECTOR).forEach((el) => el.remove());
		inlineSvgStyles(stage);
		await replaceEmbeds(stage, images);
		replaceMath(stage);
		replaceCallouts(stage, keep);
		mapText(stage, (text) => keepUnitsTogether(keepNumbersTogether(text)));
		if (settings.epubStackWideTables) stackWideTables(stage, keep);
		replaceTasks(stage);
		stage.querySelectorAll(".callout-title, .record-title, th").forEach(embolden);
		replaceDetails(stage);
		assignHeadingIds(stage);
		rewriteLinks(stage);
		normalizeElements(stage, keep);
		const levels = Array.from(stage.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((h) => Number(h.localName[1]));
		chapters = splitChapters(stage, title, settings.epubSectionPages ? mainLevel(levels) : 1);
	} finally {
		component.unload();
		stage.remove();
	}

	const hrefs = chapters.map((_, i) => `chapter-${i + 1}.xhtml`);
	fixFragmentLinks(chapters, hrefs);

	const toc: EpubTocEntry[] = [];
	const epubChapters: EpubChapter[] = chapters.map((c, i) => {
		for (const h of Array.from(c.box.querySelectorAll("h1, h2, h3"))) {
			const text = h.textContent?.trim();
			if (text) toc.push({ title: text, href: `${hrefs[i]}#${h.id}`, level: Number(h.localName[1]) });
		}
		// After the contents list was read from them: it should keep ordinary spaces.
		for (const el of Array.from(c.box.querySelectorAll("h1, h2, h3, h4, h5, h6, .callout-title, .record-title, th, td"))) {
			mapText(el, fixedSpaces);
		}
		return { href: hrefs[i], title: c.title, body: serializeChildren(c.box) };
	});
	if (epubChapters.length === 0) {
		epubChapters.push({ href: "chapter-1.xhtml", title, body: "<p></p>" });
	}

	const contents = listedHeadings(toc);
	const now = new Date();
	const data = await buildEpub({
		title,
		author,
		language,
		identifier: await stableUuid(`booxidian:${file.path}`),
		modified: now,
		chapters: epubChapters,
		toc,
		// A single entry is no choice, and a page for it only costs a page turn.
		contents: settings.epubToc && contents.length > 1 ? { heading: t("epub.contents"), entries: contents } : undefined,
		resources: images.resources,
		titlePageNote: localDate(now, language),
	});

	const folder = normalizePath(settings.epubExportFolder || "Boox/ePub");
	await ensureFolder(app, folder);
	const name = `${sanitizeFileName(title)}.epub`;
	const vaultPath = normalizePath(`${folder}/${name}`);
	// Re-exporting the same note replaces its book instead of piling up copies.
	const existing = app.vault.getAbstractFileByPath(vaultPath);
	if (existing instanceof TFile) await app.vault.modifyBinary(existing, data.slice().buffer);
	else await app.vault.createBinary(vaultPath, data.slice().buffer);

	let externalPath: string | undefined;
	const external = settings.epubExternalFolder.trim();
	if (external && writeExternal) externalPath = await writeExternal(external, name, data);

	return { vaultPath, externalPath, skippedImages: images.skipped };
}
