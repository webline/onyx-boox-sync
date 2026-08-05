# TODO — Onyx Boox Sync

## Done (v0.1.0 scaffold)

- [x] Fresh, modern plugin scaffold (esbuild 0.20, TS 5, obsidian latest)
- [x] Framework-free parser for V1 + V2 export formats
- [x] Content-hash deduplication
- [x] External folder watcher (Node fs) with debounce + initial scan
- [x] Vault-subfolder auto-import via Obsidian events
- [x] Ribbon icon, commands, file-menu import action
- [x] Configurable template engine ({{text}}, {{#note}}…{{/note}}, …)
- [x] Settings tab
- [x] Parser unit tests (V1, V2, empty input)

## Next

- [x] Validate **V1** against a real export — done, using the ground-truth
      sample from `coddingtonbear/boox-annotation-parser`. Caught and fixed a
      real bug (header not separator-delimited → first highlight was dropped).
- [ ] **Validate V2 against a real export** — V2 (`Page No.:` / `【Note】`) is
      still only reconstructed from the akosbalasko plugin + forum thread. Need
      a real device file to confirm. Top remaining format risk.
- [ ] Optional: move/archive source files after successful import.
- [ ] Optional: append to an existing book note instead of creating a duplicate,
      so incremental exports of the same book merge.
- [ ] Optional: per-book frontmatter template (not just the highlight template).
- [ ] Optional: watch multiple external folders.
- [ ] Optional: dataview-friendly frontmatter fields (page, section as list).
- [ ] Decide whether to submit to the community plugin list.

## Planned: three formats + handwriting (see docs/roadmap.md)

Blocked until real sample files exist — we will not guess unknown formats.

- [x] Format router: route PDF vs text export by extension (main.ts).
- [x] **Handwriting → SVG** from BOOX PDF strokes (ONYX-STROKE appearance streams).
      Validated against a real export (109 strokes, pixel-identical). Firm rule met:
      handwriting PDFs always produce an SVG copy.
- [x] Handwriting → text: decode the partial on-device OCR layer via /ToUnicode,
      included in the note as a clearly-marked unreliable draft.
- [x] Handwriting → **full text** via a vision model (Claude, opt-in, user's own
      key). Renders the SVG to PNG, calls the Anthropic Messages API, and uses the
      transcription as the note body with the SVG as evidence. Off by default;
      falls back to the device OCR draft on any failure.
- [x] PDF importer: SVG file + embedding Markdown note (frontmatter, source link).
- [x] **Multi-page PDFs** — samples now in hand (16-page book, 12-page handout);
      solved structurally by iterating annotations per page via the real engine.
- [x] **Annotated (book) PDF with highlights** — sample analysed. Highlights carry
      empty /Contents → recover text via QuadPoints ∩ text layer (17/17 verbatim).
- [ ] Raster fallback: trace handwriting from a flattened PNG (lower fidelity).
- [ ] Optional external HWR engine (opt-in) for full text — deferred.
- [ ] Todo parser — still needs a real sample; format currently unknown.

## PDF behaviour — DECIDED 2026-08-02 (see docs/pdf-behavior.md)

Concept phase for PDFs is complete; remaining work is implementation.

- [x] Engine chosen: **mupdf.js (WASM)** — probed against native PyMuPDF, matches
      quality (highlights 14/17 char-identical / 17/17 content; colour classify
      bit-identical). Publishable + on-device capable ("Option C").
- [x] PDF behaviour spec: Type 1 notepad (note-like, PDF not kept) vs Type 2
      annotated document (copy PDF to `Anhänge/Boox/` + companion note with
      `#page=N` deep-links); text-first; one note per source.
- [x] Pen vs highlight-tool distinction understood; **colour** discriminates a
      black handwriting note from a coloured pen text-mark.
- [x] **Build:** migrate `src/parser/parse-boox-pdf.ts` to mupdf.js — per-page
      annots, highlights (QuadPoints ∩ chars + line-wrap space rule), colour
      classification, strokes → SVG. Done as an engine router: mupdf runs in an
      **ESM sidecar** (`src/parser/mupdf-engine.ts` → `pdf-engine.mjs` + copied
      `mupdf-wasm.wasm`, loaded at runtime via `load-pdf-engine.ts`) because its
      top-level await + WASM can't live in the CJS `main.js`. The old regex parser
      stays as `parseBooxPdfRegex` (mobile / WASM-load-failure fallback). Validated
      end-to-end against `merkzettel.pdf` (1 page, 109 strokes, colour, OCR text).
      **Still needs the book/handout samples** to validate `/Highlight` text
      recovery and coloured pen-mark classification (the in-repo fixture has
      neither). Pen-mark → *text* inference stays deferred to the Type-2 item.
      Validated against the real `annotated.pdf` (2 highlights verbatim incl. umlaut).
- [x] **Sidecar load in Obsidian:** Electron blocks `import()` of `file://`
      ("Not allowed to load local resource"). Fixed: read `pdf-engine.mjs` +
      `mupdf-wasm.wasm` via the vault adapter, hand mupdf its bytes through the
      `$libmupdf_wasm_Module` global, import the JS as a `blob:` URL; sidecar built
      for mupdf's browser path (Node dynamic imports DCE'd). **Needs one in-Obsidian
      confirmation** that the blob import loads.
- [x] **Build:** Type 1 / Type 2 import logic incl. PDF copy + companion note with
      page deep-links; auto-classify (highlights → Type 2, else strokes → Type 1).
      Manual override still deferred; re-import merge still deferred (hash-skip only).
- [x] **Build:** plain-text note import — a `.txt`/`.md` with no V1/V2 highlights
      (on-device OCR note) now imports as a plain note (`importPlainTextNotes`).
- [x] **Build:** pluggable OCR provider — three selectable providers in settings:
      Anthropic (Claude), OpenAI (cloud, Bearer key + base-URL override), and a local
      OpenAI-compatible server (LM Studio / Ollama / OpenRouter, optional key). OpenAI
      and local share one `/v1/chat/completions` path. Reasoning-model handling done
      (marker `ERGEBNIS:` + slice, `reasoning_content` fallback, `max_tokens` 16k,
      diagnostic error). Optional later: multiple saved provider *profiles*.
- [ ] Feed OCR a tight high-res crop of the stroke bbox, never the whole page.

## Mobile / on-device (analyzed, deliberately not built yet)

Running the import directly in Obsidian on the Boox (Android) is feasible. Two
Node deps block it; the reading-notes text parser is already platform-neutral:

- [ ] Replace `zlib.inflateSync` (PDF inflate) with `fflate` (tiny pure-JS) or
      the Web `DecompressionStream` API.
- [ ] Gate the `fs` folder watcher behind `Platform.isDesktop`; on mobile import
      via the vault file-menu command instead (the export is already on-device).
- [ ] Set `isDesktopOnly: false`.
- Note: a local vision LLM can't run on the e-ink device itself — on mobile,
  transcription would use the cloud API, or point the local-server URL at a
  LAN machine running LM Studio.

## Status 2026-08-03 — end-to-end in Obsidian

All three import types confirmed working in a real vault: annotated PDF (Type 2,
PDF copied + companion note with highlights), handwriting (Type 1, SVG), plain-text
note. Runtime bugs fixed during the first real run: blob-URL WASM load needed
`locateFile` (blob: `import.meta.url` is not a valid `new URL` base); the folder scan
serialises on transcription, so a hung LM Studio blocked later files — now bounded by
a 120 s timeout. Watcher no longer swallows import exceptions.

- [x] **Decouple transcription from the scan:** note + SVG written immediately,
      transcription runs in the background and patches the per-page block in (anchored
      by `%%boox-tx:N%%` comments). `importBooxPdf` returns in ~30 ms.
- [x] **i18n (EN + DE):** `src/i18n.ts` `t()` over per-language tables; language
      follows Obsidian's display language with an override in settings. All UI,
      notices and generated note prose (callouts, page headings, PDF deep-link labels)
      are localised. Adding a language = one more table.

## Known limitations

- Desktop only by design (external folder watching needs Node fs).
- Re-importing an edited export of the same book creates a second note
  (dedup is by exact content hash).
