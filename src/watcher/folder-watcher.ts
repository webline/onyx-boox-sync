/*
 * Onyx Boox Sync — watch an external folder for new export files.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Desktop only: uses Node's fs. The folder lives OUTSIDE the vault
 * (BooxDrop download dir, a mounted device, a Dropbox/Syncthing folder),
 * which Obsidian's own vault events cannot see.
 */

import { Platform } from "obsidian";
import type { FSWatcher } from "fs";

export interface NodeApis {
	fs: typeof import("fs");
	path: typeof import("path");
}

/** Node's file APIs; null on mobile, where they do not exist. */
export function loadNodeApis(): NodeApis | null {
	// Same check as canWatchFolders() in main.ts; the store's linter wants it next to the import.
	if (!Platform.isDesktopApp || Platform.isMobile) return null;
	// Not import("fs"): esbuild leaves that as it is, and Obsidian's renderer cannot resolve it.
	const electron = window as unknown as { require(id: string): unknown };
	return {
		fs: electron.require("fs") as NodeApis["fs"],
		path: electron.require("path") as NodeApis["path"],
	};
}

export type FileHandler = (filePath: string, content: Uint8Array) => void | Promise<void>;

export class FolderWatcher {
	private watcher: FSWatcher | null = null;
	// Browser timer handles are numbers (window.setTimeout / setInterval); @types/node
	// muddies ReturnType<typeof …>, so pin them explicitly.
	private readonly debounce = new Map<string, number>();
	private pollTimer: number | null = null;
	/** Last-seen size:mtime signature per file, so a poll skips unchanged files. */
	private readonly seen = new Map<string, string>();

	constructor(
		private readonly node: NodeApis,
		private readonly folder: string,
		private readonly extensions: string[],
		private readonly onFile: FileHandler
	) {}

	private matches(fileName: string): boolean {
		const ext = this.node.path.extname(fileName).slice(1).toLowerCase();
		return this.extensions.map((e) => e.toLowerCase()).includes(ext);
	}

	private async handle(fileName: string): Promise<void> {
		if (!this.matches(fileName)) return;
		const full = this.node.path.join(this.folder, fileName);
		let content: Uint8Array;
		try {
			const stat = await this.node.fs.promises.stat(full);
			if (!stat.isFile()) return;
			content = await this.node.fs.promises.readFile(full);
		} catch {
			/* file vanished or is mid-write — the next event will retry */
			return;
		}
		// Import errors are the caller's bug, not a transient file race — surface them
		// instead of swallowing (a silent failure looks like "nothing happened").
		try {
			await this.onFile(full, content);
		} catch (e) {
			console.error(`Boox: import failed for ${full}`, e);
		}
	}

	/** fs.watch can fire several times for one save; collapse them per file. */
	private schedule(fileName: string): void {
		const existing = this.debounce.get(fileName);
		if (existing) window.clearTimeout(existing);
		this.debounce.set(
			fileName,
			window.setTimeout(() => {
				this.debounce.delete(fileName);
				void this.handle(fileName);
			}, 400)
		);
	}

	start(): { ok: boolean; error?: string } {
		if (!this.folder) return { ok: false, error: "no folder configured" };
		try {
			if (!this.node.fs.existsSync(this.folder)) return { ok: false, error: "folder does not exist" };
			this.watcher = this.node.fs.watch(this.folder, (_event, fileName) => {
				if (fileName) this.schedule(fileName.toString());
			});
			return { ok: true };
		} catch (e) {
			return { ok: false, error: (e as Error).message };
		}
	}

	/**
	 * Periodic fallback for events fs.watch misses — notably Syncthing, which writes a
	 * temp file and then atomically renames it (macOS FSEvents reports such renames
	 * unreliably). Re-scans the folder every `intervalMs` and handles only files whose
	 * size/mtime changed since the last poll; downstream content-hash dedup prevents
	 * re-imports. `intervalMs <= 0` disables polling.
	 */
	startPolling(intervalMs: number): void {
		if (intervalMs <= 0) return;
		this.pollTimer = window.setInterval(() => void this.pollOnce(), intervalMs);
	}

	private async pollOnce(): Promise<void> {
		if (!this.folder || !this.node.fs.existsSync(this.folder)) return;
		let entries: string[];
		try {
			entries = await this.node.fs.promises.readdir(this.folder);
		} catch {
			return;
		}
		for (const name of entries) {
			if (!this.matches(name)) continue;
			let sig: string;
			try {
				const st = await this.node.fs.promises.stat(this.node.path.join(this.folder, name));
				if (!st.isFile()) continue;
				sig = `${st.size}:${st.mtimeMs}`;
			} catch {
				continue; // vanished mid-poll — next poll retries
			}
			if (this.seen.get(name) === sig) continue; // unchanged since last poll
			this.seen.set(name, sig);
			await this.handle(name);
		}
	}

	/** Read every matching file already in the folder (used for manual "scan now"). */
	async scanExisting(): Promise<void> {
		if (!this.folder || !this.node.fs.existsSync(this.folder)) return;
		const entries = await this.node.fs.promises.readdir(this.folder);
		for (const name of entries) {
			await this.handle(name);
		}
	}

	/**
	 * Move `filePath` (inside this watch folder) into `<folder>/<subfolder>/`. An
	 * existing file of the same name there gets a numeric suffix rather than being
	 * overwritten. The subfolder is skipped by scans (directories are ignored).
	 */
	async archive(filePath: string, subfolder: string): Promise<void> {
		const dir = this.node.path.join(this.folder, subfolder);
		await this.node.fs.promises.mkdir(dir, { recursive: true });
		const ext = this.node.path.extname(filePath);
		const stem = this.node.path.basename(filePath, ext);
		for (let i = 0; ; i++) {
			const target = this.node.path.join(dir, i === 0 ? `${stem}${ext}` : `${stem} ${i}${ext}`);
			if (this.node.fs.existsSync(target)) continue;
			await this.node.fs.promises.rename(filePath, target);
			this.seen.delete(this.node.path.basename(filePath));
			return;
		}
	}

	stop(): void {
		this.watcher?.close();
		this.watcher = null;
		if (this.pollTimer) {
			window.clearInterval(this.pollTimer);
			this.pollTimer = null;
		}
		for (const t of this.debounce.values()) window.clearTimeout(t);
		this.debounce.clear();
	}
}

/**
 * Write `data` as `<folder>/<name>`, replacing a file of that name. Used by the ePub
 * export for its optional copy outside the vault; lives here because this module is
 * the one place allowed to touch Node's fs (loaded on demand, desktop only).
 */
export async function writeExternalFile(
	{ fs, path }: NodeApis,
	folder: string,
	name: string,
	data: Uint8Array
): Promise<string> {
	await fs.promises.mkdir(folder, { recursive: true });
	const target = path.join(folder, name);
	await fs.promises.writeFile(target, data);
	return target;
}
