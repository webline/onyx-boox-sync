/*
 * Booxidian — ePub 3 packaging (OPF, navigation, stylesheet, container).
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Pure and DOM-free so it can be unit-tested under Node: the Obsidian side
 * (note-to-epub.ts) hands over already-serialized XHTML chapter bodies.
 * ePub 3 with an ePub 2 NCX alongside — NeoReader and older Boox firmware read
 * either, and the NCX costs nothing.
 */

import { buildZip, ZipEntry } from "./zip";
import { fixedSpaces } from "./typography";

export interface EpubChapter {
	/** File name inside OEBPS, e.g. "chapter-1.xhtml". */
	href: string;
	title: string;
	/** Serialized XHTML for the inside of <body>. */
	body: string;
}

export interface EpubTocEntry {
	title: string;
	/** Relative to OEBPS, may carry a fragment: "chapter-2.xhtml#h-4". */
	href: string;
	/** 1 = top level. Gaps (1 → 3) are flattened by the nav builder. */
	level: number;
}

export interface EpubResource {
	/** Relative to OEBPS, e.g. "images/img-1.png". */
	href: string;
	mediaType: string;
	data: Uint8Array;
}

export interface EpubBook {
	title: string;
	author?: string;
	language: string;
	/** Stable across re-exports of the same note, so readers can keep the position. */
	identifier: string;
	modified: Date;
	chapters: EpubChapter[];
	toc: EpubTocEntry[];
	resources: EpubResource[];
	/** Visible contents page after the title page; the reader's own menu uses `toc`. */
	contents?: { heading: string; entries: EpubTocEntry[] };
	/** Optional subtitle line on the title page (e.g. the export date). */
	titlePageNote?: string;
}

export function escapeXml(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}

/** Properties are not rendered as Markdown, so link syntax would reach the book verbatim. */
function stripLinks(s: string): string {
	return s
		.replace(/!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_, target: string, alias?: string) => {
			if (alias?.trim()) return alias.trim();
			const [path, heading] = target.split("#");
			return (path.split("/").pop() || heading || "").replace(/\.md$/i, "").trim();
		})
		.replace(/!?\[([^\]]+)\]\([^)]*\)/g, "$1")
		.trim();
}

/** A frontmatter value as plain book metadata; lists are joined with commas. */
export function frontmatterString(value: unknown): string | undefined {
	// An unquoted `author: [[Name]]` is a nested YAML list, not a string.
	if (Array.isArray(value)) {
		const parts = value.map(frontmatterString).filter((p): p is string => !!p);
		return parts.length ? parts.join(", ") : undefined;
	}
	return typeof value === "string" ? stripLinks(value) || undefined : undefined;
}

/** A name-based UUID (SHA-1, RFC 4122 v5 layout) — stable per input string. */
export async function stableUuid(input: string): Promise<string> {
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(input)));
	const b = digest.slice(0, 16);
	b[6] = (b[6] & 0x0f) | 0x50;
	b[8] = (b[8] & 0x3f) | 0x80;
	const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/*
 * E-ink oriented: no font-family, no absolute font sizes, no body margin and no
 * line-height, so NeoReader's own font and spacing settings stay in charge; pure
 * black/grey, no colour cues that vanish on a greyscale panel; code wraps instead of
 * running off a page that cannot scroll. Left-aligned, because justified text tears
 * wide gaps into the short lines of a phone-sized Boox (Palma). NeoReader justified
 * everything in spite of left rules, !important included (seen on a Palma 3), so wide
 * tables are taken apart (table-layout.ts) and titles and cells get fixed spaces
 * (typography.ts). The rules stay for readers that obey them, such as Apple Books.
 * Table cells have a bottom line only: with a full border NeoReader drew diagonals
 * through a row at the top of a page, where it joins the sides of the frame.
 * Callouts have a bar instead of a frame and may break: NeoReader drew the frame of a
 * box taller than the page through its title.
 */
export const EPUB_CSS = `@charset "UTF-8";
body { text-align: left; hyphens: auto; -webkit-hyphens: auto; -epub-hyphens: auto; widows: 2; orphans: 2; }
h1, h2, h3, h4, h5, h6 { hyphens: manual; -webkit-hyphens: manual; -epub-hyphens: manual; page-break-after: avoid; break-after: avoid; margin: 1.2em 0 0.5em; }
h1 { font-size: 1.6em; }
h2 { font-size: 1.35em; }
h3 { font-size: 1.15em; }
h4, h5, h6 { font-size: 1em; }
p, li, dd, blockquote, div, th, td, h1, h2, h3, h4, h5, h6 { text-align: left !important; }
p { margin: 0 0 0.7em; }
a { color: inherit; text-decoration: underline; }
img { display: block; max-width: 100%; height: auto; margin: 0.5em auto; page-break-inside: avoid; break-inside: avoid; }
svg { max-width: 100%; height: auto; }
blockquote { margin: 0.8em 0 0.8em 0.6em; padding-left: 0.8em; border-left: 3px solid #555; }
pre { box-sizing: border-box; max-width: 100%; white-space: pre-wrap; word-wrap: break-word; font-family: monospace; font-size: 0.85em; text-align: left; border: 1px solid #888; padding: 0.5em; page-break-inside: avoid; break-inside: avoid; }
math[display="block"] { display: block; text-align: center; margin: 0.6em 0; }
code { font-family: monospace; font-size: 0.9em; }
table { border-collapse: collapse; margin: 0.8em 0; max-width: 100%; font-size: 0.85em; }
th, td { border: 0; border-bottom: 1px solid #888; padding: 0.3em 0.7em 0.3em 0; vertical-align: top; }
th { border-bottom: 2px solid #000; }
th { font-weight: bold; }
.record { border-top: 1px solid #888; margin: 0; padding: 0.6em 0; }
.record-title { font-weight: bold; margin-bottom: 0.2em; page-break-after: avoid; break-after: avoid; }
.record-field { margin: 0 0 0.2em; }
.record-label { font-style: italic; }
hr { border: 0; border-top: 1px solid #000; margin: 1.2em 15%; }
mark { background: #d0d0d0; color: #000; }
ul, ol { margin: 0 0 0.7em; padding-left: 1.4em; }
li > p { margin: 0; }
li.task { list-style: none; margin-left: -1.2em; }
.callout { border-left: 5px solid #000; padding: 0.1em 0 0.1em 0.8em; margin: 1em 0; }
.callout-title { font-weight: bold; margin-bottom: 0.3em; }
.embed-missing { font-style: italic; }
.footnotes { font-size: 0.85em; border-top: 1px solid #000; margin-top: 2em; padding-top: 0.5em; }
.footnotes > hr { display: none; }
.contents ol { list-style: none; margin: 0; padding: 0; }
.contents ol ol { padding-left: 1.2em; }
.contents li { margin: 0.1em 0; }
.contents a { text-decoration: none; }
.titlepage { text-align: center; margin-top: 30%; }
.titlepage h1 { font-size: 1.5em; text-align: center !important; }
.titlepage .author { font-size: 1.2em; margin-top: 1em; text-align: center !important; }
.titlepage .note { font-size: 0.85em; margin-top: 3em; text-align: center !important; }
`;

function xhtmlDocument(title: string, lang: string, body: string): string {
	const l = escapeXml(lang);
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${l}" lang="${l}">
<head>
<meta charset="UTF-8"/>
<title>${escapeXml(title)}</title>
<link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
${body}
</body>
</html>
`;
}

interface TocNode {
	entry: EpubTocEntry;
	children: TocNode[];
}

/** Nest a flat heading list; a level jump (h1 → h3) nests one step, never leaves holes. */
export function nestToc(entries: EpubTocEntry[]): TocNode[] {
	const root: TocNode[] = [];
	const stack: { level: number; node: TocNode }[] = [];
	for (const entry of entries) {
		const node: TocNode = { entry, children: [] };
		while (stack.length && stack[stack.length - 1].level >= entry.level) stack.pop();
		if (stack.length) stack[stack.length - 1].node.children.push(node);
		else root.push(node);
		stack.push({ level: entry.level, node });
	}
	return root;
}

function navList(nodes: TocNode[], indent: string): string {
	const items = nodes
		.map((n) => {
			const a = `<a href="${escapeXml(n.entry.href)}">${escapeXml(n.entry.title)}</a>`;
			const sub = n.children.length ? `\n${navList(n.children, indent + "  ")}\n${indent}  ` : "";
			return `${indent}  <li>${a}${sub}</li>`;
		})
		.join("\n");
	return `${indent}<ol>\n${items}\n${indent}</ol>`;
}

function ncxPoints(nodes: TocNode[], counter: { n: number }, indent: string): string {
	return nodes
		.map((n) => {
			const order = ++counter.n;
			const sub = n.children.length ? `\n${ncxPoints(n.children, counter, indent + "  ")}` : "";
			return `${indent}<navPoint id="nav-${order}" playOrder="${order}">
${indent}  <navLabel><text>${escapeXml(n.entry.title)}</text></navLabel>
${indent}  <content src="${escapeXml(n.entry.href)}"/>${sub}
${indent}</navPoint>`;
		})
		.join("\n");
}

/** Manifest `properties` an XHTML document needs (epubcheck insists on them). */
function contentProperties(body: string): string {
	const props: string[] = [];
	if (/<math[\s>]/.test(body)) props.push("mathml");
	if (/<svg[\s>]/.test(body)) props.push("svg");
	return props.length ? ` properties="${props.join(" ")}"` : "";
}

/** Assemble the full ePub archive. */
export async function buildEpub(book: EpubBook): Promise<Uint8Array> {
	const enc = new TextEncoder();
	const uid = book.identifier;
	const modified = book.modified.toISOString().replace(/\.\d{3}Z$/, "Z");
	const toc: EpubTocEntry[] = book.toc.length
		? book.toc
		: book.chapters.map((c) => ({ title: c.title, href: c.href, level: 1 }));
	const nested = nestToc(toc);

	const titleBody = `<section class="titlepage" epub:type="titlepage">
<h1>${escapeXml(book.title)}</h1>
${book.author ? `<p class="author">${escapeXml(book.author)}</p>\n` : ""}${
		book.titlePageNote ? `<p class="note">${escapeXml(book.titlePageNote)}</p>\n` : ""
	}</section>`;

	const nav = xhtmlDocument(
		book.title,
		book.language,
		`<nav epub:type="toc" id="toc">
<h1>${escapeXml(book.title)}</h1>
${navList(nested, "")}
</nav>`
	);

	const contents = book.contents?.entries.length
		? `<section class="contents" epub:type="toc">
<h1>${escapeXml(book.contents.heading)}</h1>
${navList(nestToc(book.contents.entries.map((e) => ({ ...e, title: fixedSpaces(e.title) }))), "")}
</section>`
		: null;

	const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head>
<meta name="dtb:uid" content="urn:uuid:${escapeXml(uid)}"/>
<meta name="dtb:depth" content="${Math.max(1, ...toc.map((e) => e.level))}"/>
<meta name="dtb:totalPageCount" content="0"/>
<meta name="dtb:maxPageNumber" content="0"/>
</head>
<docTitle><text>${escapeXml(book.title)}</text></docTitle>
<navMap>
${ncxPoints(nested, { n: 0 }, "")}
</navMap>
</ncx>
`;

	const manifest = [
		`<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
		`<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
		`<item id="css" href="style.css" media-type="text/css"/>`,
		`<item id="titlepage" href="titlepage.xhtml" media-type="application/xhtml+xml"/>`,
		...(contents ? [`<item id="contents" href="contents.xhtml" media-type="application/xhtml+xml"/>`] : []),
		...book.chapters.map(
			(c, i) =>
				`<item id="chap-${i + 1}" href="${escapeXml(c.href)}" media-type="application/xhtml+xml"${contentProperties(c.body)}/>`
		),
		...book.resources.map(
			(r, i) => `<item id="res-${i + 1}" href="${escapeXml(r.href)}" media-type="${escapeXml(r.mediaType)}"/>`
		),
	];
	const spine = [
		`<itemref idref="titlepage"/>`,
		...(contents ? [`<itemref idref="contents"/>`] : []),
		...book.chapters.map((_, i) => `<itemref idref="chap-${i + 1}"/>`),
	];

	const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${escapeXml(book.language)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">urn:uuid:${escapeXml(uid)}</dc:identifier>
<dc:title>${escapeXml(book.title)}</dc:title>
<dc:language>${escapeXml(book.language)}</dc:language>
${book.author ? `<dc:creator>${escapeXml(book.author)}</dc:creator>\n` : ""}<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
${manifest.join("\n")}
</manifest>
<spine toc="ncx">
${spine.join("\n")}
</spine>
</package>
`;

	const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
</rootfiles>
</container>
`;

	const entries: ZipEntry[] = [
		{ name: "mimetype", data: enc.encode("application/epub+zip"), store: true },
		{ name: "META-INF/container.xml", data: enc.encode(container) },
		{ name: "OEBPS/content.opf", data: enc.encode(opf) },
		{ name: "OEBPS/nav.xhtml", data: enc.encode(nav) },
		{ name: "OEBPS/toc.ncx", data: enc.encode(ncx) },
		{ name: "OEBPS/style.css", data: enc.encode(EPUB_CSS) },
		{ name: "OEBPS/titlepage.xhtml", data: enc.encode(xhtmlDocument(book.title, book.language, titleBody)) },
		...(contents && book.contents
			? [{
					name: "OEBPS/contents.xhtml",
					data: enc.encode(xhtmlDocument(book.contents.heading, book.language, contents)),
				}]
			: []),
		...book.chapters.map((c) => ({
			name: `OEBPS/${c.href}`,
			data: enc.encode(xhtmlDocument(c.title, book.language, c.body)),
		})),
		// Images are already compressed; deflating them again only costs time.
		...book.resources.map((r) => ({ name: `OEBPS/${r.href}`, data: r.data, store: !/svg/.test(r.mediaType) })),
	];
	return buildZip(entries, book.modified);
}
