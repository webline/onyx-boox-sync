/*
 * In-memory vault + metadata cache for importer tests. Behaves like Obsidian where
 * it matters: create() fails on an existing path, createFolder() fails when the
 * parent folder is missing (so nested-folder creation is really exercised).
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */


/** Tiny frontmatter reader/writer: `key: value` lines, JSON-ish values. */
export function parseFrontmatter(text) {
	const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
	if (!m) return { fm: {}, body: text, raw: "" };
	const fm = {};
	for (const line of m[1].split("\n")) {
		const i = line.indexOf(":");
		if (i === -1) continue;
		const key = line.slice(0, i).trim();
		const v = line.slice(i + 1).trim();
		let val = v;
		if (/^-?\d+(\.\d+)?$/.test(v)) val = Number(v);
		else if (/^[[{"]/.test(v)) {
			try {
				val = JSON.parse(v);
			} catch {
				val = v;
			}
		}
		fm[key] = val;
	}
	return { fm, body: text.slice(m[0].length), raw: m[0] };
}

/**
 * `classes` must be the TFile/TFolder the code under test sees (exported from the
 * same bundle) — a separately imported stub would fail its `instanceof` checks.
 */
export function makeApp({ TFile, TFolder }) {
	const files = new Map(); // path -> { file, data }
	const folders = new Map(); // path -> TFolder

	const parentOf = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
	const requireParent = (p) => {
		const parent = parentOf(p);
		if (parent && !folders.has(parent)) throw new Error(`parent folder missing: ${parent}`);
	};

	const vault = {
		getAbstractFileByPath: (p) => files.get(p)?.file ?? folders.get(p) ?? null,
		async createFolder(p) {
			if (folders.has(p) || files.has(p)) throw new Error("exists");
			requireParent(p);
			folders.set(p, new TFolder(p));
		},
		async create(p, data) {
			if (files.has(p)) throw new Error("exists");
			requireParent(p);
			const file = new TFile(p);
			files.set(p, { file, data });
			return file;
		},
		async createBinary(p, data) {
			if (files.has(p)) throw new Error("exists");
			requireParent(p);
			const file = new TFile(p);
			files.set(p, { file, data: new Uint8Array(data) });
			return file;
		},
		read: async (f) => files.get(f.path).data,
		cachedRead: async (f) => files.get(f.path).data,
		readBinary: async (f) => {
			const d = files.get(f.path).data;
			return d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength);
		},
		async modify(f, data) {
			files.get(f.path).data = data;
		},
		async process(f, fn) {
			const e = files.get(f.path);
			e.data = fn(e.data);
			return e.data;
		},
	};

	const fileManager = {
		async processFrontMatter(f, fn) {
			const e = files.get(f.path);
			const { fm, body } = parseFrontmatter(e.data);
			fn(fm);
			const lines = Object.entries(fm).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
			e.data = `---\n${lines.join("\n")}\n---\n${body}`;
		},
	};

	const metadataCache = {
		getFileCache: (f) => ({ frontmatter: parseFrontmatter(files.get(f.path)?.data ?? "").fm }),
		getFirstLinkpathDest(link) {
			for (const { file } of files.values()) if (file.name === link || file.path === link) return file;
			return null;
		},
	};

	return { vault, fileManager, metadataCache, files, folders, text: (p) => files.get(p)?.data };
}
