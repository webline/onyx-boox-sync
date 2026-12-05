/*
 * Minimal stand-in for the `obsidian` module, so importer code can run under
 * `node --test`. Only what the importers touch is implemented; Notices are
 * recorded on globalThis.__notices for assertions.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

export class Notice {
	constructor(message) {
		(globalThis.__notices ??= []).push(String(message));
	}
}

export class TAbstractFile {
	constructor(path) {
		this.path = path;
		this.name = path.split("/").pop();
	}
}
export class TFile extends TAbstractFile {
	constructor(path) {
		super(path);
		const dot = this.name.lastIndexOf(".");
		this.extension = dot === -1 ? "" : this.name.slice(dot + 1);
		this.basename = dot === -1 ? this.name : this.name.slice(0, dot);
	}
}
export class TFolder extends TAbstractFile {}

export function normalizePath(p) {
	return p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}

export const Platform = { isDesktopApp: true, isMobile: false };
export function getLanguage() {
	return "en";
}
export async function requestUrl() {
	throw new Error("network disabled in tests");
}
