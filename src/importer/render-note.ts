/*
 * Onyx Boox Sync — turn a parsed export into Markdown.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * A deliberately tiny template engine — enough for the handful of
 * placeholders the highlight template needs, no dependency required:
 *
 *   {{text}} {{note}} {{page}} {{section}} {{title}} {{authors}} {{date}}
 *   {{#note}}...{{/note}}   conditional block, shown only when `note` is set
 */

import { BooxExport, BooxHighlight } from "../parser/types";

function formatDate(date: Date | undefined): string {
	if (!date) return "";
	// Local YYYY-MM-DD HH:mm, stable across locales.
	const pad = (n: number) => String(n).padStart(2, "0");
	return (
		`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
		`${pad(date.getHours())}:${pad(date.getMinutes())}`
	);
}

type Vars = Record<string, string>;

function highlightVars(h: BooxHighlight, exp: BooxExport): Vars {
	return {
		text: h.text ?? "",
		note: h.note ?? "",
		page: h.page != null ? String(h.page) : "",
		section: h.section ?? "",
		title: exp.title ?? "",
		authors: exp.authors ?? "",
		date: formatDate(h.createdAt),
	};
}

/** Resolve `{{#key}}...{{/key}}` conditionals, then `{{key}}` substitutions. */
function applyTemplate(template: string, vars: Vars): string {
	let out = template.replace(
		/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g,
		(_m, key: string, body: string) => (vars[key] ? body : "")
	);
	out = out.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => vars[key] ?? "");
	return out;
}

/** Escape characters that are unsafe in a vault file name. */
export function sanitizeFileName(name: string): string {
	return name
		.replace(/[\\/:*?"<>|#^[\]]/g, "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 180) || "Untitled";
}

function frontmatter(exp: BooxExport, extra: Vars = {}): string {
	const lines = ["---", `title: "${exp.title.replace(/"/g, "'")}"`];
	if (exp.authors) lines.push(`authors: "${exp.authors.replace(/"/g, "'")}"`);
	lines.push("source: Onyx Boox");
	for (const [k, v] of Object.entries(extra)) if (v) lines.push(`${k}: ${v}`);
	lines.push("---", "");
	return lines.join("\n");
}

export interface RenderedNote {
	fileName: string;
	content: string;
}

/** One Markdown note for the whole book, each highlight rendered from the template. */
export function renderBookNote(exp: BooxExport, template: string): RenderedNote {
	const body = exp.highlights
		.map((h) => applyTemplate(template, highlightVars(h, exp)).trim())
		.filter(Boolean)
		.join("\n\n");

	const content =
		frontmatter(exp, { highlights: String(exp.highlights.length) }) +
		`# ${exp.title}\n` +
		(exp.authors ? `*${exp.authors}*\n` : "") +
		"\n" +
		body +
		"\n";

	return { fileName: sanitizeFileName(exp.title), content };
}
