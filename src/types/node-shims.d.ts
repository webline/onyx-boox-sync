/*
 * Minimal ambient declarations for the Node.js modules this desktop-only plugin
 * imports. Obsidian's plugin scanner type-checks the source WITHOUT resolving
 * @types/node, which turns every fs/path/zlib value into `any` and produces ~80
 * spurious @typescript-eslint/no-unsafe-* warnings on the plugin's scorecard.
 * These declarations give the scanner real types. They are a strict subset of
 * @types/node and merge with it (module + function-overload merging), so the
 * normal `tsc` build is unaffected. Buffer is deliberately NOT declared here — the
 * code uses web-standard TextDecoder/atob instead, so no global-Buffer merge is
 * needed. Desktop-only: mobile has no Node, and the manifest marks the plugin
 * desktop-only (isDesktopOnly).
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

declare module "fs" {
	export interface FSWatcher {
		close(): void;
	}
	export function watch(
		path: string,
		listener: (event: string, filename: string | null) => void
	): FSWatcher;
	export function existsSync(path: string): boolean;
	export namespace promises {
		function stat(path: string): Promise<{ isFile(): boolean; size: number; mtimeMs: number }>;
		function readFile(path: string): Promise<Uint8Array>;
		function readdir(path: string): Promise<string[]>;
	}
}

declare module "path" {
	export function basename(p: string, ext?: string): string;
	export function join(...parts: string[]): string;
	export function extname(p: string): string;
}

declare module "zlib" {
	export function inflateSync(data: Uint8Array): Uint8Array;
}
