/*
 * Booxidian — URL rules for web images copied into an ePub.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

/**
 * In dark mode the PlantUML plugin asks its server for the dark rendering
 * (`/dpng/`, `/dsvg/`): light lines on black, the worst case on e-ink. Ask for the
 * light SVG instead — same diagram, and vector stays sharp when zoomed on the device.
 */
export function lightVariant(url: string): string {
	return /plantuml/i.test(url) ? url.replace(/\/d?(png|svg)\//, "/svg/") : url;
}
