/*
 * Onyx Boox Sync — data model for a parsed annotation export.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

/** A single highlight, optionally with the user's own annotation. */
export interface BooxHighlight {
	/** Chapter / section heading the highlight belongs to, if the export provides one. */
	section?: string;
	/** Creation timestamp as reported by the device. Undefined if unparseable. */
	createdAt?: Date;
	/** 1-based page number, if present. */
	page?: number;
	/** The highlighted passage from the book. */
	text: string;
	/** The reader's annotation attached to the highlight, if any. */
	note?: string;
	/** The untouched source block — kept for debugging and re-parsing. */
	raw: string;
}

/** A complete parsed export: one book plus all its highlights. */
export interface BooxExport {
	title: string;
	authors?: string;
	highlights: BooxHighlight[];
	/** Which export layout was detected. */
	formatVersion: 1 | 2;
}

/** Markers used by the Boox export format (full-width CJK brackets). */
export const MARKERS = {
	originalText: "【Original Text】",
	annotations: "【Annotations】",
	pageNumber: "【Page Number】",
	note: "【Note】",
	/** Note the full-width colon. */
	time: "Time：",
	pageNo: "Page No.:",
} as const;

/** The line of dashes Boox writes between note blocks. */
export const NOTE_SEPARATOR = "-------------------";
