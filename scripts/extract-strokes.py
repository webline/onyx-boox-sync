#!/usr/bin/env python3
"""
Reference extractor: Boox (NeoPdf) handwriting PDF -> SVG.

Proof-of-concept / spec companion for the TypeScript port in the plugin.
Reads every ONYX-STROKE annotation's appearance stream and emits one SVG
<path> per stroke. Pure stdlib (re + zlib), no PDF library needed.

    python3 extract-strokes.py input.pdf output.svg

See docs/boox-pdf-format.md for the format details.
"""
import re
import sys
import zlib


def inflate_obj(data: bytes, num: int) -> bytes:
    m = re.search((r"\b%d 0 obj" % num).encode(), data)
    if not m:
        raise KeyError(num)
    s = data.find(b"stream", m.end()) + len(b"stream")
    e = data.find(b"endstream", s)
    # Stream bytes are preceded by CR/LF before the zlib header.
    return zlib.decompress(data[s:e].lstrip(b"\r\n"))


def extract(pdf_path: str, svg_path: str) -> None:
    data = open(pdf_path, "rb").read()

    mb = re.search(rb"/MediaBox\[\s*[\d.]+\s+[\d.]+\s+([\d.]+)\s+([\d.]+)", data)
    width, height = float(mb.group(1)), float(mb.group(2))

    # Each handwriting stroke: a Stamp annotation named #ONYX-STROKE whose
    # /AP /N points at a Form XObject of plain PDF drawing operators.
    ap_nums = [int(n) for n in re.findall(
        rb"/AP<</N (\d+) 0 R >>[^)]*?/Name/#23ONYX-STROKE", data, re.S)]

    seg_re = re.compile(r"([\d.\-]+)\s+([\d.\-]+)\s+m\s+([\d.\-]+)\s+([\d.\-]+)\s+l")
    paths = []
    for n in ap_nums:
        try:
            content = inflate_obj(data, n).decode("latin1")
        except Exception:
            continue
        d = []
        for seg in seg_re.finditer(content):
            x1, y1, x2, y2 = map(float, seg.groups())
            # PDF origin is bottom-left; SVG is top-left -> flip Y.
            d.append(f"M{x1:.1f} {height - y1:.1f} L{x2:.1f} {height - y2:.1f}")
        if d:
            paths.append(" ".join(d))

    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.0f} {height:.0f}">']
    out.append('<rect width="100%" height="100%" fill="white"/>')
    for d in paths:
        out.append(
            f'<path d="{d}" fill="none" stroke="#404040" stroke-width="2" '
            f'stroke-linecap="round" stroke-linejoin="round"/>'
        )
    out.append("</svg>")
    open(svg_path, "w").write("\n".join(out))
    print(f"{len(paths)} strokes -> {svg_path} (page {width:.0f}x{height:.0f})")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: extract-strokes.py input.pdf output.svg")
    extract(sys.argv[1], sys.argv[2])
