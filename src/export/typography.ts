/*
 * Booxidian — spacing that survives NeoReader's forced justification.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * NeoReader justifies text even against `text-align: left !important` (seen on a
 * Palma 3), so what must not be torn apart is protected in the text itself.
 */

/**
 * Replace word spaces with four-per-em spaces: as wide as a normal space and still a
 * line-break opportunity, but justification does not stretch them. For titles only —
 * in body text they would end up in the highlights exported back from the Boox.
 */
export function fixedSpaces(text: string): string {
	return text.replace(/ /g, "\u2005");
}

/** Keep phone numbers and grouped figures ("02 96 49 20 20") on one line. */
export function keepNumbersTogether(text: string): string {
	return text.replace(/\+?\d{1,4}(?: \d{2,4}){2,}/g, (m) =>
		// Longer than any phone number: a list of figures, which has to wrap.
		m.length > 20 ? m : m.replace(/ /g, "\u00a0")
	);
}
