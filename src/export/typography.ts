/*
 * Booxidian — spacing that survives NeoReader's forced justification.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * NeoReader justifies text even against `text-align: left !important` (seen on a
 * Palma 3), so what must not be torn apart is protected in the text itself.
 */

/**
 * Replace word spaces with four-per-em spaces: as wide as a normal space and still a
 * line-break opportunity, but justification does not stretch them. For titles and table cells only —
 * in body text they would end up in the highlights exported back from the Boox.
 */
export function fixedSpaces(text: string): string {
	// A no-break space would be the only one left to stretch, and take the whole gap.
	return text.replace(/ /g, "\u2005").replace(/\u00a0/g, NARROW_NO_BREAK);
}

/** Unbreakable like U+00A0, but justification does not stretch it. */
const NARROW_NO_BREAK = "\u202f";

const UNITS = [
	"Nm", "km/h", "km", "cm", "mm", "µm", "m", "bar", "psi", "kPa", "hPa", "°C", "°F", "€", "\\$", "%", "‰",
	"kg", "mg", "g", "ml", "cl", "l", "L", "h", "min", "ms", "s", "Uhr", "mAh", "Ah", "A", "V", "kWh", "kW", "W", "PS",
	"kHz", "MHz", "GHz", "Hz", "kB", "KB", "MB", "GB", "TB", "px", "dpi", "Zoll",
].join("|");
const NUMBER_UNIT = new RegExp(`(\\d) (?=(?:${UNITS})(?![\\p{L}\\d]))`, "gu");
const REFERENCE = /(^|[^\p{L}])(S\.|Seite|pp?\.|Nr\.|No\.|Abb\.|Fig\.|Kap\.) (?=\d)/gu;
const TIMES = /(\d) × (?=\d)/g;

/** Keep a number with its unit ("50 Nm") and a reference with its number ("S. 214"). */
export function keepUnitsTogether(text: string): string {
	return text
		.replace(NUMBER_UNIT, `$1${NARROW_NO_BREAK}`)
		.replace(REFERENCE, `$1$2${NARROW_NO_BREAK}`)
		.replace(TIMES, `$1${NARROW_NO_BREAK}×${NARROW_NO_BREAK}`);
}

/** Keep phone numbers and grouped figures ("02 96 49 20 20") on one line. */
export function keepNumbersTogether(text: string): string {
	return text.replace(/\+?\d{1,4}(?: \d{2,4}){2,}/g, (m) =>
		// Longer than any phone number: a list of figures, which has to wrap.
		m.length > 20 ? m : m.replace(/ /g, "\u00a0")
	);
}
