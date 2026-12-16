/*
 * Booxidian — the heading structure of a note, for choosing what goes into an ePub.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Pure and DOM-free. Sections are cut from the Markdown before it is rendered, so
 * images, footnotes and diagrams of a section left out never enter the book.
 */

/** The part of Obsidian's HeadingCache this module needs. */
export interface HeadingInfo {
	heading: string;
	level: number;
	position: { start: { offset: number } };
}

export interface OutlineHeading {
	/** Plain text, without Markdown syntax. */
	text: string;
	level: number;
	/** Start of the heading line in the raw note. */
	offset: number;
	/** Recognizes the section again after an edit: level, text and a counter for duplicates. */
	key: string;
}

/** The note changed under the cached headings, so cutting by offset would hit the wrong text. */
export class StaleOutlineError extends Error {}

function plainText(markdown: string): string {
	return markdown
		.replace(/!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_, target: string, alias?: string) => alias ?? target.replace(/^#/, ""))
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/(\*\*|__|~~|==|`)/g, "")
		.replace(/(^|[^\w*])\*([^*]+)\*(?!\w)/g, "$1$2")
		.trim();
}

export function buildOutline(raw: string, headings: HeadingInfo[]): OutlineHeading[] {
	const seen = new Map<string, number>();
	const outline: OutlineHeading[] = [];
	for (const h of headings) {
		const offset = h.position.start.offset;
		const line = raw.slice(offset, (raw.indexOf("\n", offset) + 1 || raw.length + 1) - 1);
		if (!line.includes(h.heading)) throw new StaleOutlineError();
		// A heading inside a quote or callout belongs to its box and cannot be cut out alone.
		const lineStart = raw.lastIndexOf("\n", offset - 1) + 1;
		if (raw.slice(lineStart, offset).trim()) continue;
		const text = plainText(h.heading);
		const base = `${h.level}|${text}`;
		const n = (seen.get(base) ?? 0) + 1;
		seen.set(base, n);
		outline.push({ text, level: h.level, offset, key: n === 1 ? base : `${base}|${n}` });
	}
	return outline;
}

/**
 * The level of a note's main sections. A single H1 at the top is the note's title,
 * so the sections are whatever comes below it.
 */
export function mainLevel(levels: number[]): number {
	const rest = levels[0] === 1 && levels.indexOf(1, 1) === -1 ? levels.slice(1) : levels;
	return rest.length ? Math.min(...rest) : 1;
}

/** The headings worth listing: main sections and one level below, without the note's title. */
export function listedHeadings<T extends { level: number }>(headings: T[]): T[] {
	const main = mainLevel(headings.map((h) => h.level));
	return headings.filter((h) => h.level === main || h.level === main + 1);
}

/** Cut the sections named by `excluded`, each up to the next heading of the same or a higher level. */
export function removeSections(raw: string, outline: OutlineHeading[], excluded: Iterable<string>): string {
	const keys = new Set(excluded);
	let kept = "";
	let removed = "";
	let pos = 0;
	for (let i = 0; i < outline.length; i++) {
		const h = outline[i];
		if (!keys.has(h.key) || h.offset < pos) continue;
		const next = outline.slice(i + 1).find((o) => o.level <= h.level);
		const end = next?.offset ?? raw.length;
		kept += raw.slice(pos, h.offset);
		removed += raw.slice(h.offset, end);
		pos = end;
	}
	kept += raw.slice(pos);
	// Footnotes and link targets are often collected in the last section, but used everywhere.
	const definitions = removed.match(/^\[[^\]\n]+\]:[^\n]*(?:\n(?: {2,}|\t)[^\n]*)*/gm);
	return definitions ? `${kept.replace(/\s*$/, "")}\n\n${definitions.join("\n")}\n` : kept;
}
