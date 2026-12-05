/*
 * Onyx Boox Sync — turn a parsed export into Markdown.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * A deliberately tiny template engine — enough for the handful of
 * placeholders the highlight template needs, no dependency required:
 *
 *   {{text}} {{note}} {{page}} {{section}} {{title}} {{authors}} {{date}}
 *   {{#note}}...{{/note}}   conditional block, shown only when `note` is set
 *
 * The optional extra-frontmatter template uses the same engine with book-level
 * placeholders: {{title}} {{authors}} {{count}} {{imported}}.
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

export interface NoteOptions {
	/** User template for additional frontmatter lines (book-level placeholders). */
	extraFrontmatter?: string;
	/** Add `pages` / `sections` as YAML lists, so Dataview can query them. */
	dataviewFields?: boolean;
}

/** YAML-safe scalar: JSON strings are valid YAML and escape everything that matters. */
const yamlString = (s: string): string => JSON.stringify(s);

function frontmatter(exp: BooxExport, extra: Vars, opts: NoteOptions): string {
	const lines = ["---", `title: "${exp.title.replace(/"/g, "'")}"`];
	if (exp.authors) lines.push(`authors: "${exp.authors.replace(/"/g, "'")}"`);
	lines.push("source: Onyx Boox");
	for (const [k, v] of Object.entries(extra)) if (v) lines.push(`${k}: ${v}`);

	if (opts.dataviewFields) {
		const pages = [...new Set(exp.highlights.map((h) => h.page).filter((p): p is number => p != null))].sort(
			(a, b) => a - b
		);
		const sections = [...new Set(exp.highlights.map((h) => h.section).filter((s): s is string => !!s))];
		if (pages.length) lines.push(`pages: [${pages.join(", ")}]`);
		if (sections.length) lines.push(`sections: [${sections.map(yamlString).join(", ")}]`);
	}

	const custom = (opts.extraFrontmatter ?? "").trim();
	if (custom) {
		const vars: Vars = {
			title: exp.title ?? "",
			authors: exp.authors ?? "",
			count: String(exp.highlights.length),
			imported: formatDate(new Date()).slice(0, 10),
		};
		// Drop lines that ended up empty (e.g. an unset {{authors}}) and any stray fence.
		for (const line of applyTemplate(custom, vars).split("\n")) {
			if (line.trim() && line.trim() !== "---" && !/^[^:]+:\s*$/.test(line)) lines.push(line);
		}
	}

	lines.push("---", "");
	return lines.join("\n");
}

export interface RenderedNote {
	fileName: string;
	content: string;
}

/** One highlight rendered from the template (trimmed; "" when the template yields nothing). */
export function renderHighlight(h: BooxHighlight, exp: BooxExport, template: string): string {
	return applyTemplate(template, highlightVars(h, exp)).trim();
}

/**
 * Normalized form for "is this highlight already in the note?" — strips quote
 * markers, folds whitespace and case, so the comparison survives the template.
 */
export function highlightKey(s: string): string {
	return s
		.replace(/^\s*>\s?/gm, "")
		.replace(/\s+/g, " ")
		.trim()
		.toLowerCase();
}

/** One Markdown note for the whole book, each highlight rendered from the template. */
export function renderBookNote(exp: BooxExport, template: string, opts: NoteOptions = {}): RenderedNote {
	const body = exp.highlights
		.map((h) => renderHighlight(h, exp, template))
		.filter(Boolean)
		.join("\n\n");

	const content =
		frontmatter(exp, { highlights: String(exp.highlights.length) }, opts) +
		`# ${exp.title}\n` +
		(exp.authors ? `*${exp.authors}*\n` : "") +
		"\n" +
		body +
		"\n";

	return { fileName: sanitizeFileName(exp.title), content };
}
