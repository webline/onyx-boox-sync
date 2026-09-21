/*
 * Onyx Boox Sync — OpenAI-compatible endpoint URL helpers.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Pure, dependency-free so it can be unit-tested in isolation (see
 * tests/openai-url.test.js).
 */

/**
 * The OpenAI-compatible API lives under /v1. When a configured base URL lacks a
 * /vN segment the POST lands on /chat/completions — which LM Studio answers with
 * a 200 "Unexpected endpoint" body and Ollama with a 404, both surfacing to the
 * user only as an opaque failure. Return a parenthetical hint naming the likely
 * cause and the corrected URL, or "" when the base already ends in /vN.
 *
 * `base` is expected trailing-slash-trimmed (the caller normalizes it).
 */
export function missingV1Hint(base: string): string {
	if (!base || /\/v\d+$/.test(base)) return "";
	return ` (base URL may be missing "/v1" — try ${base}/v1)`;
}
