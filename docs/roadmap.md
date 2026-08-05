# Roadmap — formats & handwriting

Captured 2026-08-01. Everything below the "Reading Notes" parser is **planned**,
not built — deliberately blocked until we have real sample files, so we don't
reverse-engineer unknown formats by guessing (that already caused a bug once).

## Target: three Boox export types

The plugin will grow a **format router** that detects and dispatches:

1. **Notes** — Boox Notes app export (freehand / handwritten pages).
2. **Annotated PDFs** — reader PDFs carrying highlights + freehand ink + comments.
3. **Todos** — Boox task/todo export. **Format unknown — needs a real sample.**

The existing `src/parser/` (Reading Notes, V1/V2) stays as one branch of the router.

## Handwriting — decided feasibility

| Capability | Feasible? | Approach |
| --- | --- | --- |
| Handwriting → **SVG** from **PDF Ink annotations** | ✅ Yes, local, lossless | `/Ink` annotations store `InkList` = arrays of points (true vectors) → emit SVG paths directly. |
| Handwriting → **SVG** from **raster** (PNG / flattened PDF) | ⚠️ Limited | Image tracing (potrace-style) → outlines, not strokes. Lower fidelity fallback. |
| Handwriting → **text** | ❌ Not reliably local | Needs an external HWR service **or** the device's own on-device conversion. |

**Firm requirement (user):** whenever handwriting is present, **always store it as SVG.**
So SVG extraction is the guaranteed step; text conversion is an optional add-on.

**Dependency:** this only works losslessly if the export keeps vectors. Annotated
**PDF** preserves ink as vectors; a flattened **PNG** does not. Guidance for the
user: export annotated PDFs (or vector note PDFs), not flattened images.

## Handwriting → text — options (deferred until we have samples)

1. **Device-side** — Boox converts to text, exports TXT. Best quality, no cloud, no key.
2. **External service, opt-in** — MyScript iink (best for handwriting/strokes),
   Google Vision, Azure Read, Mathpix (math). Requires the user's own API key +
   explicit consent; ships **disabled by default**. Data leaves the machine.
3. **Local ML** (Tesseract / TrOCR) — rejected: weak on cursive / too heavy to bundle.

Decision (2026-08-01): **wait for real examples before choosing.**

## New dependencies this will pull in

- PDF parsing — `pdfjs-dist` (read annotations + ink) and/or `pdf-lib`.
- SVG generation — small in-house module (ink points → path); no heavy dep.
- Optional OCR — only if the external-service path is chosen later.

## Blocked on — real sample files

- [ ] Annotated PDF with ink + highlights → build Ink→SVG + highlight extraction.
- [ ] Notes app export (ideally PDF) → confirm vector vs raster.
- [ ] Todo export → we have no documented format; parser can't start without one.
- [ ] Decide the handwriting→text engine once we see the real data.
