/*
 * Onyx Boox Sync — reflow a per-line handwriting transcription into flowing text.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Pure, dependency-free text util so it can be unit-tested without pulling in the
 * Obsidian runtime.
 */

/**
 * Join soft-wrapped lines into flowing paragraphs while keeping real breaks.
 *
 * Handwriting on the tablet wraps every few words, so a faithful transcription has a
 * hard break per short line. Those breaks are noise — we collapse the ones *inside* a
 * paragraph into spaces, but leave blank-line paragraph separations and any structural
 * lines (list items, headings, quotes, tables, rules) exactly where they are.
 *
 * Blank lines are the only reliable paragraph signal. The LLM prompt asks for them; the
 * three LLM providers therefore reflow cleanly. Apple Vision emits no prompt-guided
 * structure, so for that provider this is best-effort: without blank gaps a page may
 * collapse into a single paragraph — a known limitation of prompt-less OCR.
 */
export function reflowTranscript(text: string): string {
	const isStructural = (l: string): boolean =>
		/^\s*$/.test(l) || // blank line — the paragraph boundary
		/^\s*([-*+]|\d+[.)])\s+/.test(l) || // list item
		/^\s*#{1,6}\s+/.test(l) || // ATX heading
		/^\s*>/.test(l) || // block quote / callout
		/^\s*\|/.test(l) || // table row
		/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l); // thematic break

	const out: string[] = [];
	let para: string[] = [];
	const flush = (): void => {
		if (para.length) out.push(para.join(" "));
		para = [];
	};

	for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
		const line = raw.replace(/\s+$/, "");
		if (isStructural(line)) {
			flush();
			out.push(line);
		} else {
			para.push(line.trim());
		}
	}
	flush();

	// One blank line between blocks at most; no leading/trailing whitespace.
	return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
