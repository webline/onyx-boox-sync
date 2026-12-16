/*
 * Onyx Boox Sync — plugin settings.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

export interface BooxSyncSettings {
	/**
	 * Absolute path(s) outside the vault to watch (BooxDrop / USB mount / sync folder),
	 * one per line. Empty = disabled. A single string (not an array) so settings saved
	 * by earlier versions — one path — keep working unchanged. Desktop only.
	 */
	watchFolderPath: string;
	/**
	 * After a file from an external watch folder is in the vault (imported now, or
	 * found already imported), move it into this subfolder of its watch folder. Keeps
	 * the folder to what is still new. Off by default: with a two-way sync (Syncthing)
	 * the move propagates back to the device.
	 */
	archiveAfterImport: boolean;
	/** Name of the archive subfolder inside each watch folder. */
	archiveSubfolder: string;
	/** Watch this vault-relative subfolder as well (uses Obsidian's own events). Empty = disabled. */
	watchVaultSubfolder: string;
	/** Import automatically when a new matching file appears, instead of only on demand. */
	autoImport: boolean;
	/**
	 * Fallback polling interval (seconds) for the external watch folder. fs.watch misses
	 * some deliveries — notably Syncthing (temp file + atomic rename) — so a periodic
	 * re-scan catches them. 0 disables polling (event-based only).
	 */
	pollIntervalSeconds: number;
	/** Vault-relative folder the generated notes are written to. */
	importFolder: string;
	/** One note per book (each highlight a heading) vs. one note per highlight. */
	oneNotePerBook: boolean;
	/** Template for a single highlight. See README for placeholders. */
	highlightTemplate: string;
	/**
	 * Re-export of a book that already has a note → append only the new highlights to
	 * that note instead of writing a second one. One-note-per-book mode only.
	 */
	mergeIntoExistingNote: boolean;
	/** Extra frontmatter lines for book notes; placeholders {{title}} {{authors}} {{count}} {{imported}}. */
	extraFrontmatter: string;
	/** Write `pages` and `sections` as YAML lists into book-note frontmatter (Dataview). */
	dataviewFields: boolean;
	/** Skip source files that were already imported (tracked by content hash). */
	skipAlreadyImported: boolean;
	/** Import a plain text file (device OCR note) as a note when it has no V1/V2 highlights. */
	importPlainTextNotes: boolean;
	/** Vault-relative folder that annotated source PDFs are copied into (Type 2). */
	pdfAttachmentFolder: string;
	/** File extensions considered as Boox exports. */
	watchedExtensions: string[];
	/** Content hashes of files already imported. Managed by the plugin. */
	processedHashes: string[];
	/** UI + note language. "auto" follows Obsidian's display language. */
	language: "auto" | "en" | "de";

	// --- Handwriting → text (optional, opt-in, sends the image to a third party) ---

	/** Transcribe handwriting to text via a vision model. Off by default. */
	transcribeHandwriting: boolean;
	/**
	 * Which engine transcribes the handwriting:
	 *   - "anthropic" / "openai": cloud vision models (need an API key).
	 *   - "local": a local OpenAI-compatible vision server.
	 *   - "apple-vision": on-device Apple Vision OCR via the PDF2MACMD plugin (macOS only,
	 *     no key, nothing leaves the machine). Only usable when that plugin is installed.
	 */
	transcriptionProvider: "anthropic" | "openai" | "local" | "apple-vision";
	/** The user's own Anthropic API key. Never leaves the vault except to api.anthropic.com. */
	anthropicApiKey: string;
	/** Anthropic vision model id. */
	transcriptionModel: string;
	/** The user's own OpenAI API key. Sent only to the OpenAI base URL. */
	openaiApiKey: string;
	/** OpenAI base URL (override for Azure/proxies). Empty = https://api.openai.com/v1. */
	openaiBaseUrl: string;
	/** OpenAI vision model id (e.g. gpt-4o). */
	openaiModel: string;
	/** Base URL of a local OpenAI-compatible server (LM Studio, Ollama, llama.cpp). */
	localBaseUrl: string;
	/** Optional API key for the local server (e.g. OpenRouter). */
	localApiKey: string;
	/** Model id served locally (must be vision-capable). */
	localModel: string;
	/**
	 * Max seconds to wait for one page's transcription before giving up. A large local
	 * vision model can need a few minutes on a dense page; a hung server must not stall
	 * the import queue forever. Clamped to a sane range at use.
	 */
	transcriptionTimeoutSec: number;
	/**
	 * Longest edge (px) the page is rasterized to before it goes to the model. Strokes
	 * are vectors, so this is lossless up to the value. The one knob that serves both
	 * audiences in opposite directions: raise it for a sharper image (local models read
	 * messy handwriting far better), lower it to spend fewer vision tokens (cloud
	 * providers downscale past ~1568 px anyway). Clamped to a sane range at use.
	 */
	transcriptionMaxEdge: number;
	/**
	 * Local reasoning models (e.g. Qwen3) otherwise burn minutes on a chain-of-thought
	 * before answering — enough to blow the timeout. On, we suppress it (`/no_think` +
	 * enable_thinking:false) for speed; off trades speed for the model's best accuracy
	 * (pair with a higher timeout). Local provider only.
	 */
	localSuppressThinking: boolean;

	// --- ePub export ---

	/** Vault-relative folder exported ePubs are written to. */
	epubExportFolder: string;
	/**
	 * Optional absolute folder outside the vault (Syncthing / cloud folder that reaches
	 * the device) that receives a copy of every exported ePub. Desktop only.
	 */
	epubExternalFolder: string;
	/**
	 * Copy web images the note shows (a PlantUML diagram from its server, linked
	 * pictures) into the ePub. Rendering the note loads them anyway; this keeps them.
	 */
	epubIncludeRemoteImages: boolean;
	/** Turn tables too wide for a phone-sized Boox into one block per row. */
	epubStackWideTables: boolean;
	/** Ask for title, sections and options before every export. */
	epubShowDialog: boolean;
	/** Linked table of contents on its own page at the start of the book. */
	epubToc: boolean;
	/** Start every main section on a new page, not only every H1. */
	epubSectionPages: boolean;
	/** Sections left out of the last export, per note path (keys from outline.ts). */
	epubExcludedSections: Record<string, string[]>;
}

export const DEFAULT_SETTINGS: BooxSyncSettings = {
	watchFolderPath: "",
	archiveAfterImport: false,
	archiveSubfolder: "imported",
	watchVaultSubfolder: "",
	autoImport: true,
	pollIntervalSeconds: 60,
	importFolder: "Boox",
	oneNotePerBook: true,
	highlightTemplate: [
		"> {{text}}",
		"",
		"{{#note}}**Note:** {{note}}",
		"{{/note}}— p. {{page}}{{#section}} · {{section}}{{/section}}",
		"",
	].join("\n"),
	mergeIntoExistingNote: true,
	extraFrontmatter: "",
	dataviewFields: true,
	skipAlreadyImported: true,
	importPlainTextNotes: true,
	pdfAttachmentFolder: "Anhänge/Boox",
	watchedExtensions: ["txt", "md", "pdf"],
	processedHashes: [],
	language: "auto",
	transcribeHandwriting: false,
	transcriptionProvider: "anthropic",
	anthropicApiKey: "",
	transcriptionModel: "claude-opus-5",
	openaiApiKey: "",
	openaiBaseUrl: "",
	openaiModel: "gpt-4o",
	localBaseUrl: "http://localhost:1234/v1",
	localApiKey: "",
	localModel: "",
	transcriptionTimeoutSec: 300,
	transcriptionMaxEdge: 2048,
	localSuppressThinking: true,
	epubExportFolder: "Boox/ePub",
	epubExternalFolder: "",
	epubIncludeRemoteImages: true,
	epubStackWideTables: true,
	epubShowDialog: true,
	epubToc: true,
	epubSectionPages: false,
	epubExcludedSections: {},
};

/** The configured external watch folders (one per line, blanks ignored). */
export function watchFolders(settings: BooxSyncSettings): string[] {
	return settings.watchFolderPath
		.split(/\r?\n/)
		.map((f) => f.trim())
		.filter(Boolean);
}
