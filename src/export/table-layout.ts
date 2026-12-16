/*
 * Booxidian — decides whether a table is readable on a phone-sized Boox.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * NeoReader neither scrolls nor zooms a table, it squeezes every column onto the
 * page, and it justifies text whatever the book's stylesheet says. Prose in a
 * ten-character column then falls apart into gaps and syllables. Pure and DOM-free,
 * so the rule can be tested under Node.
 */

/** Characters per table line on a Palma at a comfortable font size (measured on a Palma 3). */
const LINE_CHARS = 43;

/** Column borders and cell padding, in characters. */
const CELL_OVERHEAD = 1;

/** A cell may wrap this often before the table counts as prose rather than data. */
const MAX_CELL_LINES = 4;

function longestWord(text: string): number {
	// Not \s: a no-break space holds its group together, so it counts as one word.
	return Math.max(0, ...text.split(/[ \t\r\n-]+/).map((w) => w.length));
}

/** True when the rows (header included, as plain cell texts) do not fit a narrow page as columns. */
export function needsStacking(rows: string[][]): boolean {
	const cols = Math.max(0, ...rows.map((r) => r.length));
	if (cols < 2 || rows.length < 2) return false;

	const columns = Array.from({ length: cols }, (_, c) => rows.map((r) => (r[c] ?? "").trim()));
	const min = columns.map((cells) => Math.max(...cells.map(longestWord)));
	const max = columns.map((cells) => Math.max(...cells.map((t) => t.length)));
	const spare = LINE_CHARS - cols * CELL_OVERHEAD - min.reduce((a, b) => a + b, 0);
	if (spare < 0) return true;

	// Like a browser's automatic table layout: every column gets its longest word,
	// the rest of the line goes to the columns that want more.
	const wanted = max.reduce((sum, m, c) => sum + m - min[c], 0);
	return columns.some((_, c) => {
		const width = min[c] + (wanted ? (spare * (max[c] - min[c])) / wanted : 0);
		return width > 0 && max[c] / width > MAX_CELL_LINES;
	});
}
