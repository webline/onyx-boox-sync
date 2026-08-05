# PDF behaviour (decided 2026-08-02)

How the plugin turns a BOOX PDF into Obsidian content. This is **PDF-only** — it
does not touch the reading-notes (`.txt`/`.md` V1/V2) or todo paths, which the
format router handles by extension.

Validated against three real exports: a pure handwriting notepad
(`Notizblock-2`), a 16-page annotated scientific book (`African Women`), and a
controlled test PDF (`Begleit-PDF Handout`) with highlight-tool marks on p1–2 and
pen + handwriting on p3.

## Engine: pdf-lib + pdf.js (migrated 2026-08-04)

> [!note] Was mupdf until 2026-08-04
> The engine was originally **mupdf.js** (WASM). mupdf is **AGPL**, which forced the
> whole plugin to AGPL and shipped a ~10 MB WASM blob + an ESM sidecar. To publish to
> the community hub under **MIT**, it was replaced with two permissive libraries,
> validated to reproduce mupdf's output exactly on ten real device exports (byte-
> identical stamp appearance streams; identical Ink/highlight/colour output).

Two libraries, split by strength — both plain JS, both bundle straight into `main.js`:

- **pdf-lib** (MIT) — all STRUCTURE via the raw object model: pages, media box, and
  every annotation. `/Ink` → `InkList` point paths (raw, PDF-native bottom-left, no
  Y-flip); `#ONYX-STROKE` stamps → the `/AP /N` appearance stream (fed to
  `parseStrokeAppearance`, which is engine-independent); `/Highlight` → QuadPoints +
  `/C` colour. Stamp `/Name` arrives escaped as `/#23ONYX-STROKE` → decode `#23`→`#`.
- **pdf.js** (Apache-2.0) — only POSITIONED TEXT: `page.getTextContent()` gives text
  runs with a transform; their centres, intersected with a highlight's QuadPoints,
  yield the exact highlighted text, and joined they give the page's recognized text.
  Insert a space between selected runs when their `y` jumps >~4 pt (line wrap).

Everything stays in **PDF-native bottom-left space**, which the stroke model and SVG
renderer expect — so no Y-flipping anywhere (unlike mupdf, whose top-left coords
needed a flip).

### Bundling & the pdf.js worker

Both libraries bundle into the CJS `main.js` directly — no ESM sidecar, no WASM. The
only external artifact is pdf.js's worker:

- `esbuild.config.mjs` copies `node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs`
  beside `main.js`.
- `src/parser/load-pdf-engine.ts` points pdf.js at it via
  `app.vault.adapter.getResourcePath(...)` (an `app://` URL Obsidian allows; the
  `.mjs` extension makes pdf.js spin up a module worker). Set once per session.
- `src/parser/pdfjs-engine.ts` is the engine; `src/parser/parse-boox-pdf.ts` is the
  environment-neutral **router** that runs it and falls back to `parseBooxPdfRegex`
  (dependency-free, `#ONYX-STROKE` + partial OCR only) if the engine fails to load.

## The three annotation mechanisms

The device encodes marks three different ways; each needs its own handler.

| User action | PDF encoding | Recover as | Reliability |
|---|---|---|---|
| **Highlight tool** | `/Highlight` + QuadPoints | exact text (QuadPoints ∩ chars) | verbatim |
| **Pen over text** (coloured) | coloured `#ONYX-STROKE`, *no* text link | inferred text via geometry | heuristic |
| **Pen in open space** | black `#ONYX-STROKE` | SVG (+ optional OCR) | lossless ink |

Key facts:

- `/Highlight` annotations carry **empty `/Contents`** — the highlighted text is
  not stored; recover it from QuadPoints ∩ the text layer.
- Page↔annotation assignment is **structural and reliable** (`/Annots` per page),
  not a guess — the engine iterates annots per page.
- The pen and the highlight tool are **different things**. The pen never records
  which words it touched. **Colour is the reliable discriminator** between a
  handwritten note (black `[0,0,0]`) and a pen text-mark (a distinct colour,
  e.g. grey `[0.75,0.75,0.75]`) — use `a.getColor()`, not geometry.
- Pen-mark text recovery must intersect the **actual stroke path** (the AP
  polylines we parse for SVG) with the words — the annotation `/Rect` bbox
  over-selects (a diagonal swipe's box caught a whole column of left-edge words).

## Two PDF types → two behaviours

Classification is **automatic** (heuristic below) with a **manual override** in
the import dialog for edge cases.

- **Type 1 — Notepad** (no text layer, only `#ONYX-STROKE`): behaves like a note.
  Produce **one Markdown note** with the SVG per page + transcription. The source
  PDF is **not** copied into the vault (it is a disposable container).
- **Type 2 — Annotated document** (has a text layer and/or `/Highlight`): the PDF
  is the source and stays. **Copy it into the vault** (`Anhänge/Boox/`, folder
  configurable; optional size limit to avoid Syncthing bloat) and generate a
  **companion "literature" note** (one per source) that deep-links into pages.

## Companion note shape (Type 2)

Per annotated page, aggregated into one note per source:

- **Highlights** → blockquote with the exact text + a page deep-link
  `![[datei.pdf#page=N]]` / `[[datei.pdf#page=N|↗]]` (native Obsidian, no plugin).
- **Pen text-mark** → inferred text flagged `> [!warning] Stift-Markierung (unscharf)`.
- **Handwriting** → SVG embed + transcription flagged `> [!note] Transkript: …`.

Principles:

1. **Text-first** — highlights and transcripts land as real Markdown text
   (searchable, linkable, in the graph). SVG/PDF are the *evidence* beside it.
2. **One note per source**, merged/deduped on re-import (not duplicated).
3. Distinguish exact highlights from fuzzy pen-marks in the output.

## Handwriting OCR — pluggable provider

Transcription is opt-in and **provider-selectable** (the user chooses the LLM).
Split by *protocol*, not by vendor:

- **`OpenAICompatibleProvider`** — covers LM Studio, Ollama, OpenRouter, OpenAI,
  vLLM, LocalAI (all speak `/v1/chat/completions` with `image_url` data-URIs).
  User supplies base URL + model id + optional API key.
- **`AnthropicProvider`** — Claude native (`source/base64` content blocks).

Both via Obsidian `requestUrl` (not `fetch`/SDK — CORS/bundle). The PDF caller
stays dumb: `text = activeProvider.transcribe(cropPng, prompt)`.

Operating rules learned from a real local model (LM Studio `qwen/qwen3.6-27b`,
which *did* transcribe cursive German correctly):

- **Crop tightly** to the handwriting stroke bbox and render high-res (~5×).
  Feeding the whole page — or a crop containing nearby printed text — makes the
  model hallucinate (it invented LaTeX formulas for a handwriting image that also
  contained a printed caption). Tight crop = correct.
- Reasoning models put the answer in `content`, the chain-of-thought in
  `reasoning_content`; thinking may be un-disableable. Set a **generous
  `max_tokens`** (else `finish_reason=length` → empty `content`) and force a
  **delimiter** in the prompt (e.g. "gib nach 'ERGEBNIS:' nur den Satz aus") to
  slice the transcription out.
- `prompt_tokens` does not include image tokens in LM Studio — a low count is not
  evidence the image was ignored.
