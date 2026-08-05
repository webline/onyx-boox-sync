# Boox export format — findings from real samples

Reverse-engineered from a real device export (BOOX, note "Merkzettel", 2026-08-01):
one `.pdf` and one `.note` of the same handwritten page. **Proven working**, not
guessed.

## Verdict: the PDF is the canonical source

The exported **PDF** (`/Producer(NeoPdf)`, `/Creator(BOOX)`) contains everything we
need. The `.note` file is a proprietary bundle we can ignore.

## Handwriting in the PDF = vector strokes (→ SVG works)

Handwriting is **not** stored as standard PDF `/Ink` annotations. Each pen stroke is
a separate annotation:

```
/Subtype /Stamp
/Name /#23ONYX-STROKE          % "#23" is an escaped '#' → "#ONYX-STROKE"
/Rect [ ... ]                   % stroke bounding box (page space)
/C [ .25 .25 .25 ]              % stroke colour (RGB 0..1)
/BS <</W 4>>                    % border/stroke width
/AP <</N 12 0 R>>               % appearance stream — STANDARD PDF vectors
/onyxpoints 11 0 R              % proprietary raw input points (ignore)
/onyxtag ( {"type":"NeoBrushStroke", "extra_attr":{...pressure,tilt...}} )
```

The **appearance stream** (`/AP /N`) is a normal Form XObject whose content is plain
PDF drawing operators — a polyline per stroke:

```
.25098041 .25098041 .25098041 RG      % stroke colour
1 j 1 J                               % round join / cap
2.0 w  146.0 2053.0 m  145.8 2052.6 l  S   % width, moveto, lineto, stroke
2.0 w  145.8 2052.6 m  145.4 2051.9 l  S
... (many short segments) ...
```

**→ SVG extraction:** for each ONYX-STROKE annotation, inflate its `/AP /N` stream,
read the `m`/`l` pairs, flip Y (`svgY = pageHeight - y`), emit one `<path>` per
stroke. Colour from `RG`, width from `w`. Page size from `/MediaBox` (here
1650×2200). No external service, lossless.

**Proof:** a 109-stroke page was extracted to SVG and rendered — pixel-identical to
the poppler render of the PDF. Script archived in the session scratchpad.

The proprietary `/onyxpoints` blob (obj 11) is a binary record array
(`float x, float y, const, float pressure`, little-endian) — only needed if we ever
want pressure-variable stroke width. The appearance stream is sufficient; skip it.

## Text layer = partial, unreliable

`pdftotext` recovers only the first lines ("The Codebook", "De", "-Pass"); the rest of
the handwriting has no text layer. So the Boox embeds an **incomplete** on-device OCR
layer. Treat it as a bonus, not a source of truth — full handwriting→text still needs
device-side recognition or an external HWR service.

## The `.note` file = proprietary, skip

A ZIP bundle of protobuf blobs:

```
<id>/note/pb/note_info                          % protobuf metadata
<id>/point/<pageId>/<pageId>#<strokeId>#points  % 152 KB raw stroke points (binary)
<id>/shape/...zip                               % nested zip, shape metadata
<id>/template/json/<id>.template_json           % background template (JSON)
<id>/pageModel/pb/..., virtual/..., extra/pb/extra
```

Parsing needs the Onyx protobuf schema (not public). It offers nothing the PDF lacks,
so **the plugin targets the PDF and ignores `.note`.**

## Gotchas already observed

- Exported **file names contain a non-breaking space (U+00A0)**, not a regular space
  (`Merkzettel<U+00A0>2.pdf`). Match/normalize accordingly.
- Annotation dict order varies; match by `/Name/#23ONYX-STROKE`, then its `/AP /N`.
- Stream data is preceded by `\r\n` before the zlib header — strip leading CR/LF
  before inflating.
```
