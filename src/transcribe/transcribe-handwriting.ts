/*
 * Onyx Boox Sync — handwriting → text via a vision model (optional, opt-in).
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * The device's own OCR layer is partial; for a full transcription we render the
 * extracted strokes to a PNG and ask a vision model to read them. Two backends:
 *
 *   - "anthropic": the Anthropic Messages API (best handwriting quality). Sends
 *     the image to api.anthropic.com with the user's own key.
 *   - "local": any OpenAI-compatible server — LM Studio, Ollama, llama.cpp —
 *     running a vision model. Fully local; nothing leaves the machine.
 *
 * Runs ONLY when the user enables it. The plugin never ships a key of its own.
 */

import { App, requestUrl } from "obsidian";
import { BooxSyncSettings } from "../settings";
import { reflowTranscript } from "./reflow";
import { missingV1Hint } from "./openai-url";

// Obsidian's requestUrl types `.json` as `any`; these describe the shapes we read
// from each backend so responses cross into typed code at a single, explicit cast.
interface ApiErrorBody {
	error?: { message?: string };
}
interface AnthropicContentBlock {
	type: string;
	text?: string;
}
interface AnthropicResponse {
	stop_reason?: string;
	content?: AnthropicContentBlock[];
}
interface OpenAIChoice {
	message?: { content?: string; reasoning_content?: string };
	finish_reason?: string;
}
interface OpenAIResponse {
	choices?: OpenAIChoice[];
}

const PROMPT =
	"Transcribe the handwritten notes in this image into text. " +
	"The handwriting wraps after only a few words per line, so DO NOT keep a line break " +
	"after every short line: join wrapped lines into continuous sentences and flowing " +
	"paragraphs. Start a new paragraph — separated by one blank line — only where the " +
	"writer clearly intended one (an indent, a blank gap, or a distinct new thought). " +
	"Keep genuine structure: lists, headings, and the original language (usually German " +
	"or English). Output ONLY the transcription — no preamble, no commentary, no code " +
	"fences. If a word is illegible, write [?].";

/**
 * Local-model variant. Reasoning models (e.g. Qwen3) otherwise spend minutes on a
 * chain-of-thought before answering — on a local 27B that alone blows the timeout
 * (measured: >8 min with thinking vs ~13 s without, same page). So we SUPPRESS
 * thinking instead of accommodating it: `/no_think` in the prompt plus
 * `enable_thinking: false` in the request body (see transcribeOpenAICompatible).
 * The marker below stays only as a fallback slice-point for a model that ignores
 * both and still emits its reasoning inline (handled by extractLocalText).
 */
const LOCAL_MARKER = "ERGEBNIS:";
const LOCAL_PROMPT = "/no_think " + PROMPT;

/** Pull the transcription out of a local model's reply, tolerating a thinking prefix. */
function extractLocalText(content: string, reasoning: string): string {
	const marker = content.lastIndexOf(LOCAL_MARKER);
	if (marker !== -1) return content.slice(marker + LOCAL_MARKER.length).trim();
	if (content.trim()) return content.trim();
	// Some servers put everything (incl. the answer after the marker) in reasoning_content.
	const rMarker = reasoning.lastIndexOf(LOCAL_MARKER);
	if (rMarker !== -1) return reasoning.slice(rMarker + LOCAL_MARKER.length).trim();
	return "";
}

/** UTF-8-safe base64 (replaces the deprecated `unescape(encodeURIComponent(...))` idiom). */
function utf8Base64(s: string): string {
	const bytes = new TextEncoder().encode(s);
	let bin = "";
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin);
}

/**
 * Longest-edge cap (px) for the rasterized page (default + clamp bounds). Strokes are
 * vectors, so this is lossless up to the cap — a sharper image is the single biggest
 * accuracy lever for handwriting that costs nothing at the model: legibility, not
 * reasoning, is what most local vision models are short on. User-tunable via
 * transcriptionMaxEdge; the floor keeps text legible, the ceiling stops a big Boox page
 * from ballooning into needless vision tokens (encoders downscale beyond this anyway).
 */
const RASTER_MAX_EDGE_DEFAULT = 2048;
const RASTER_MAX_EDGE_MIN = 512;
const RASTER_MAX_EDGE_MAX = 4096;

/** Rasterize an SVG string to a base64 PNG using the renderer's canvas. */
async function svgToPngBase64(svg: string, width: number, height: number, maxEdge: number): Promise<string> {
	const cap = Math.min(RASTER_MAX_EDGE_MAX, Math.max(RASTER_MAX_EDGE_MIN, maxEdge || RASTER_MAX_EDGE_DEFAULT));
	const scale = Math.min(1, cap / Math.max(width, height));
	const canvas = createEl("canvas");
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));

	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("canvas 2d context unavailable");
	ctx.fillStyle = "white";
	ctx.fillRect(0, 0, canvas.width, canvas.height);

	const dataUrl = "data:image/svg+xml;base64," + utf8Base64(svg);
	await new Promise<void>((resolve, reject) => {
		const img = new Image();
		img.onload = () => {
			ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
			resolve();
		};
		img.onerror = () => reject(new Error("failed to rasterize SVG"));
		img.src = dataUrl;
	});

	return canvas.toDataURL("image/png").split(",")[1];
}

/** Anthropic Messages API (vision). Image block before the text block. */
async function transcribeAnthropic(pngB64: string, settings: BooxSyncSettings): Promise<string> {
	if (!settings.anthropicApiKey) throw new Error("no Anthropic API key configured");

	const response = await requestUrl({
		url: "https://api.anthropic.com/v1/messages",
		method: "POST",
		headers: {
			"x-api-key": settings.anthropicApiKey,
			"anthropic-version": "2023-06-01",
			"content-type": "application/json",
		},
		body: JSON.stringify({
			model: settings.transcriptionModel || "claude-opus-5",
			max_tokens: 4096,
			messages: [
				{
					role: "user",
					content: [
						{ type: "image", source: { type: "base64", media_type: "image/png", data: pngB64 } },
						{ type: "text", text: PROMPT },
					],
				},
			],
		}),
		throw: false,
	});

	if (response.status !== 200) {
		throw new Error((response.json as ApiErrorBody)?.error?.message ?? `HTTP ${response.status}`);
	}
	const data = response.json as AnthropicResponse;
	if (data.stop_reason === "refusal") throw new Error("model declined the request");

	return (data.content ?? [])
		.filter((b) => b.type === "text")
		.map((b) => b.text ?? "")
		.join("")
		.trim();
}

/**
 * OpenAI-compatible chat completions (`/v1/chat/completions` with `image_url`).
 * Covers OpenAI itself, plus LM Studio / Ollama / llama.cpp / OpenRouter — they
 * all speak the same protocol. A Bearer key is sent when configured (required by
 * OpenAI/OpenRouter, optional for a local server).
 */
async function transcribeOpenAICompatible(
	pngB64: string,
	opts: { baseUrl: string; model: string; apiKey?: string; source: string; noThink?: boolean }
): Promise<string> {
	const base = opts.baseUrl.replace(/\/+$/, "");
	if (!base) throw new Error(`no ${opts.source} server URL configured`);
	if (!opts.model) throw new Error(`no ${opts.source} model id configured`);

	// A base URL without the OpenAI /v1 segment sends the POST to /chat/completions,
	// which LM Studio answers with a 200 "Unexpected endpoint" body and Ollama with a
	// 404 — both surface here as an opaque failure. Flag the likely cause (see helper).
	const v1Hint = missingV1Hint(base);

	const headers: Record<string, string> = { "content-type": "application/json" };
	if (opts.apiKey) headers["authorization"] = `Bearer ${opts.apiKey}`;

	const body: Record<string, unknown> = {
		model: opts.model,
		// Transcribing one page is short; 8k leaves ample room without inviting a
		// reasoning model to fill a huge budget with chain-of-thought.
		max_tokens: 8192,
		messages: [
			{
				role: "user",
				content: [
					{ type: "text", text: opts.noThink ? LOCAL_PROMPT : PROMPT },
					{ type: "image_url", image_url: { url: `data:image/png;base64,${pngB64}` } },
				],
			},
		],
	};
	// Local servers (LM Studio / llama.cpp / vLLM) honour this Qwen3 template flag to
	// skip thinking; other backends ignore the unknown field. Not sent to OpenAI,
	// which would reject an unknown parameter.
	if (opts.noThink) body.chat_template_kwargs = { enable_thinking: false };

	const response = await requestUrl({
		url: `${base}/chat/completions`,
		method: "POST",
		headers,
		body: JSON.stringify(body),
		throw: false,
	});

	if (response.status !== 200) {
		const msg = (response.json as ApiErrorBody)?.error?.message ?? `HTTP ${response.status} from ${base}`;
		throw new Error(`${msg}${v1Hint}`);
	}
	const choice = (response.json as OpenAIResponse)?.choices?.[0];
	const message = choice?.message ?? {};
	const content = typeof message.content === "string" ? message.content : "";
	const reasoning = typeof message.reasoning_content === "string" ? message.reasoning_content : "";
	if (!content && !reasoning) throw new Error(`unexpected response from ${opts.source}${v1Hint}`);

	const text = extractLocalText(content, reasoning);
	if (!text) {
		// Most commonly the reasoning ran out of budget before the answer.
		throw new Error(`empty transcription (finish_reason=${choice?.finish_reason ?? "?"})`);
	}
	return text;
}

/** Local OpenAI-compatible server (LM Studio / Ollama / …); API key optional. */
function transcribeLocal(pngB64: string, settings: BooxSyncSettings): Promise<string> {
	return transcribeOpenAICompatible(pngB64, {
		baseUrl: settings.localBaseUrl,
		model: settings.localModel,
		apiKey: settings.localApiKey || undefined,
		source: "local",
		noThink: settings.localSuppressThinking,
	});
}

/**
 * Minimal shape of the PDF2MACMD plugin's public API (see that plugin's Pdf2macmdApi).
 * We only reference what we call, to avoid a build-time dependency on the other plugin.
 */
interface Pdf2macmdApiLike {
	version: number;
	isAvailable(): Promise<boolean>;
	ocrImage(
		image: Uint8Array | ArrayBuffer | string,
		options?: { languages?: string[] }
	): Promise<string>;
}

/** The plugin id PDF2MACMD registers under (its manifest.json "id"). */
const PDF2MACMD_PLUGIN_ID = "pdf2macmd";

/**
 * Reach PDF2MACMD's public API if that plugin is installed and exposes it. Returns null
 * otherwise — so the Apple Vision provider stays hidden/inert on Windows/Linux or when the
 * plugin is absent. Uses the (untyped) app.plugins registry, guarded by shape checks.
 */
export function pdf2macmdApi(app: App): Pdf2macmdApiLike | null {
	const registry = (
		app as unknown as {
			plugins?: { plugins?: Record<string, { api?: unknown } | undefined> };
		}
	).plugins;
	const api = registry?.plugins?.[PDF2MACMD_PLUGIN_ID]?.api as
		| Pdf2macmdApiLike
		| undefined;
	if (api && typeof api.ocrImage === "function" && typeof api.version === "number") {
		return api;
	}
	return null;
}

/**
 * On-device OCR via Apple Vision, delegated to the PDF2MACMD plugin (macOS only). Sends the
 * rendered PNG bytes to that plugin's binary; nothing leaves the machine, no key needed.
 */
async function transcribeAppleVision(pngB64: string, app: App): Promise<string> {
	const api = pdf2macmdApi(app);
	if (!api) {
		throw new Error("PDF2MACMD plugin not installed or too old (needs the OCR API)");
	}
	// base64 → bytes via the web-standard atob (no Node Buffer needed).
	const bytes = Uint8Array.from(atob(pngB64), (c) => c.charCodeAt(0));
	const text = await api.ocrImage(bytes, { languages: ["de-DE", "en-US"] });
	return text.trim();
}

/** OpenAI cloud (api.openai.com). Uses the same OpenAI-compatible path with a Bearer key. */
function transcribeOpenAI(pngB64: string, settings: BooxSyncSettings): Promise<string> {
	if (!settings.openaiApiKey) throw new Error("no OpenAI API key configured");
	return transcribeOpenAICompatible(pngB64, {
		baseUrl: settings.openaiBaseUrl || "https://api.openai.com/v1",
		model: settings.openaiModel,
		apiKey: settings.openaiApiKey,
		source: "OpenAI",
	});
}

/** Reject if `p` has not settled within `ms` — a hung server must not stall the import queue. */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
	return Promise.race([
		p,
		new Promise<T>((_, reject) =>
			window.setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms)
		),
	]);
}

/** Per-page timeout bounds (seconds). Below the floor a slow model can't finish; the
 *  ceiling is a backstop against a setting that would effectively never give up. */
const TIMEOUT_MIN_SEC = 30;
const TIMEOUT_MAX_SEC = 1800;

/**
 * Global serialization: at most one transcription runs at a time across the whole
 * plugin. Each import schedules its pages fire-and-forget, so without this a batch (or
 * a re-import) would fire many requests at once and flood a single local model server —
 * exactly what timed pages out. The queue chain runs the next job regardless of whether
 * the previous one resolved or rejected. The per-page timeout starts only once the job
 * actually runs, so time spent waiting in the queue never counts against it.
 */
let queueTail: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
	const run = queueTail.then(job, job);
	queueTail = run.then(
		() => undefined,
		() => undefined
	);
	return run;
}

/**
 * Transcribe the handwriting in `svg` to text. Throws on any failure (incl. timeout)
 * so the caller can fall back to the partial on-device OCR and keep importing. Runs
 * through the global queue, so concurrent imports transcribe one page at a time.
 */
export async function transcribeHandwriting(
	svg: string,
	mediaBox: { width: number; height: number },
	settings: BooxSyncSettings,
	app: App
): Promise<string> {
	const pngB64 = await svgToPngBase64(svg, mediaBox.width, mediaBox.height, settings.transcriptionMaxEdge);
	const timeoutMs =
		Math.min(TIMEOUT_MAX_SEC, Math.max(TIMEOUT_MIN_SEC, settings.transcriptionTimeoutSec || 300)) * 1000;

	// Create the provider request inside the queued job — calling the provider fn starts
	// the network request, so it must not fire until this job reaches the front.
	const text = await enqueue(() => {
		const provider =
			settings.transcriptionProvider === "local"
				? transcribeLocal(pngB64, settings)
				: settings.transcriptionProvider === "openai"
					? transcribeOpenAI(pngB64, settings)
					: settings.transcriptionProvider === "apple-vision"
						? transcribeAppleVision(pngB64, app)
						: transcribeAnthropic(pngB64, settings);
		return withTimeout(provider, timeoutMs, "transcription");
	});

	if (!text) throw new Error("empty transcription");
	return reflowTranscript(text);
}

/** The model id credited in the note, for whichever provider ran. */
export function transcriptionModelLabel(settings: BooxSyncSettings): string {
	switch (settings.transcriptionProvider) {
		case "local":
			return `${settings.localModel} (local)`;
		case "openai":
			return `${settings.openaiModel} (OpenAI)`;
		case "apple-vision":
			return "Apple Vision (on-device)";
		default:
			return settings.transcriptionModel;
	}
}
