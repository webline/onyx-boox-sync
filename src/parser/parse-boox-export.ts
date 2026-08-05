/*
 * Onyx Boox Sync — parser for Onyx Boox annotation exports.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Onyx ships two incompatible export layouts depending on firmware:
 *
 *   V1 — every note block carries the CJK markers 【Original Text】 /
 *        【Annotations】 / 【Page Number】 and a `Time：` line.
 *   V2 — the file opens with a metadata header line; each note block
 *        starts with `<date> | ... Page No.: <n>`, chapter titles sit on
 *        their own lines, and the annotation follows a 【Note】 marker.
 *
 * Everything here is pure and framework-free so it can be unit-tested
 * without Obsidian. The Obsidian side only ever sees a `BooxExport`.
 */

import { BooxExport, BooxHighlight, MARKERS, NOTE_SEPARATOR } from "./types";

/** Text between the first `after` and the following `before`. Empty if absent. */
function between(text: string, after: string, before: string): string {
	const start = text.indexOf(after);
	if (start === -1) return "";
	const rest = text.slice(start + after.length);
	const end = rest.indexOf(before);
	return end === -1 ? rest : rest.slice(0, end);
}

/**
 * True only for a real Boox timestamp (`YYYY-MM-DD HH:mm`).
 *
 * We must NOT rely on `new Date()` to decide this: `new Date("Chapter 1")`
 * happily returns a valid date (year 2001), so any chapter title containing a
 * number would be mistaken for a note's timestamp. A strict shape check first.
 */
function looksLikeTimestamp(value: string | undefined): boolean {
	return !!value && /^\s*\d{4}-\d{1,2}-\d{1,2}[ T]\d{1,2}:\d{2}/.test(value);
}

/** Parse a date the device wrote; return undefined rather than an Invalid Date. */
function parseDate(value: string | undefined): Date | undefined {
	if (!looksLikeTimestamp(value)) return undefined;
	const date = new Date(value!.trim());
	return isNaN(date.getTime()) ? undefined : date;
}

/** Extract a trailing integer (page number) from an arbitrary string. */
function parsePage(value: string | undefined): number | undefined {
	if (!value) return undefined;
	const match = value.match(/\d+/);
	return match ? Number(match[0]) : undefined;
}

/** Collapse an empty string down to undefined; trim otherwise. */
function clean(value: string | undefined): string | undefined {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
}

/** A V1 export still carries the 【Original Text】 marker somewhere. */
export function isVersion2(content: string): boolean {
	return !content.includes(MARKERS.originalText);
}

// ---------------------------------------------------------------------------
// V1
// ---------------------------------------------------------------------------

function parseHighlightV1(block: string): BooxHighlight | null {
	if (!block.includes(MARKERS.originalText)) return null;

	const lines = block.split("\n").filter((l) => l.trim() !== "");
	const text = between(block, MARKERS.originalText, MARKERS.annotations).trim();
	if (!text) return null;

	return {
		// The section heading is the first non-empty line of the block.
		section: clean(lines[0]),
		createdAt: parseDate(between(block, MARKERS.time, MARKERS.originalText)),
		text,
		note: clean(between(block, MARKERS.annotations, MARKERS.pageNumber)),
		page: parsePage(between(block, MARKERS.pageNumber, "\n")),
		raw: block.trim(),
	};
}

function parseV1(content: string): BooxExport {
	// The header is the first TWO lines (`... | <<Title>>` then author). Crucially
	// it is NOT set off by a separator — the first highlight follows immediately in
	// the same block — so we peel the two header lines off by line, not by split.
	const lines = content.split("\n");
	const titleLine = lines[0] ?? "";
	const nameMatch = titleLine.match(/<<(.*)>>/);
	const title = (nameMatch ? nameMatch[1] : titleLine.replace(/^.*\|/, "")).trim();
	const authors = clean(lines[1]);

	const highlights = lines
		.slice(2)
		.join("\n")
		.split(NOTE_SEPARATOR)
		.map(parseHighlightV1)
		.filter((h): h is BooxHighlight => h !== null);

	return { title: title || "Untitled", authors, highlights, formatVersion: 1 };
}

// ---------------------------------------------------------------------------
// V2
// ---------------------------------------------------------------------------

function parseHighlightV2(block: string, section: string | undefined): BooxHighlight | null {
	const lines = block.split("\n").filter((l) => l.trim() !== "");
	if (lines.length === 0) return null;

	const firstLine = lines[0];
	const createdAt = parseDate(firstLine.split("|")[0]);
	// A block whose first line isn't a timestamp is a stray chapter line.
	if (!createdAt) return null;

	const body = lines.slice(1).join("\n");
	const text = body.split(MARKERS.note)[0].trim();
	if (!text) return null;

	const note = body.includes(MARKERS.note)
		? clean(body.split(MARKERS.note).slice(1).join(MARKERS.note))
		: undefined;

	return {
		section,
		createdAt,
		page: parsePage(firstLine.includes(MARKERS.pageNo) ? firstLine.split(MARKERS.pageNo)[1] : undefined),
		text,
		note,
		raw: block.trim(),
	};
}

function parseV2(content: string): BooxExport {
	const allLines = content.split("\n");
	const headerLine = allLines.shift() ?? "";

	// Header: `... | <<Title>>Author`
	const afterPipe = headerLine.includes("|") ? headerLine.split("|")[1] : headerLine;
	const title = (afterPipe.split(">>")[0] ?? "").replace(/<|>/g, "").trim();
	const authors = clean(afterPipe.split(">>")[1]);

	const blocks = allLines.join("\n").split(NOTE_SEPARATOR);

	// V2 emits chapter titles as their own separator-delimited blocks; we carry
	// the most recent one forward onto the highlights that follow it.
	let currentSection: string | undefined;
	const highlights: BooxHighlight[] = [];

	for (const block of blocks) {
		const lines = block.split("\n").filter((l) => l.trim() !== "");
		if (lines.length === 0) continue;

		const looksLikeNote = parseDate(lines[0].split("|")[0]) !== undefined;
		if (!looksLikeNote) {
			currentSection = clean(lines[0]);
			continue;
		}

		const highlight = parseHighlightV2(block, currentSection);
		if (highlight) highlights.push(highlight);
	}

	return { title: title || "Untitled", authors, highlights, formatVersion: 2 };
}

// ---------------------------------------------------------------------------

/** Parse a full Onyx Boox export into a normalized `BooxExport`. */
export function parseBooxExport(content: string): BooxExport {
	const normalized = content.replace(/\r\n/g, "\n");
	return isVersion2(normalized) ? parseV2(normalized) : parseV1(normalized);
}
