#!/usr/bin/env python3
"""Where the reference code landed on every page of final PDFs, and whether
it touches anything the report itself printed.

A final PDF is the drawn file followed by the server's incremental update, so
the drawn file (without any mark) is the bytes up to the first %%EOF. Both are
rendered; the pixels that differ are the printed code. The drawn page under
and around those pixels must be blank.

    python3 scripts/pdf-mark-check.py <dir with *.pdf> [<out dir for sheets>]
"""
import glob
import json
import os
import re
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

DPI = 100
MM = DPI / 25.4          # pixels per millimetre
MARGIN_MM = 2.0          # blank space required around the code
CODE = re.compile(rb"SB[- ][0-9A-Z]{5}[-\xb7.][0-9A-Z]{5}[-\xb7.][0-9A-Z]{6}")


def render(pdf, prefix):
    subprocess.run(["pdftoppm", "-r", str(DPI), "-png", pdf, prefix], check=True, capture_output=True)
    return sorted(glob.glob(prefix + "-*.png"), key=lambda p: int(re.findall(r"-(\d+)\.png$", p)[0]))


def boxes(mask):
    """Bounding boxes of the marked pixels on the left and right halves."""
    out = []
    h, w = mask.shape
    for x0, x1 in ((0, w // 2), (w // 2, w)):
        ys, xs = np.nonzero(mask[:, x0:x1])
        if len(xs):
            out.append((x0 + xs.min(), ys.min(), x0 + xs.max(), ys.max()))
    return out


def check(pdf, sheets):
    raw = open(pdf, "rb").read()
    end = raw.find(b"%%EOF")
    original = raw[: end + 5] + b"\n"
    tmp = tempfile.mkdtemp()
    open(f"{tmp}/orig.pdf", "wb").write(original)
    finals = render(pdf, f"{tmp}/f")
    origs = render(f"{tmp}/orig.pdf", f"{tmp}/o")
    text = subprocess.run(["pdftotext", pdf, "-"], capture_output=True).stdout
    codes = len(re.findall(r"SB[- ][0-9A-Z]{5}[-·][0-9A-Z]{5}[-·][0-9A-Z]{6}", text.decode("utf-8", "ignore")))
    pages = []
    for fp, op in zip(finals, origs):
        f = np.asarray(Image.open(fp).convert("L"), dtype=np.int16)
        o = np.asarray(Image.open(op).convert("L"), dtype=np.int16)
        mask = np.abs(f - o) > 12
        page = {"boxes_mm": [], "touches_content": False, "nearest_content_mm": None}
        pad = int(round(MARGIN_MM * MM))
        for (x0, y0, x1, y1) in boxes(mask):
            page["boxes_mm"].append([round(v / MM, 1) for v in (x0, y0, x1, y1)])
            region = o[max(0, y0 - pad): y1 + pad + 1, max(0, x0 - pad): x1 + pad + 1]
            if (region < 235).any():
                page["touches_content"] = True
            # Distance from the code to the nearest printed content, sideways,
            # along the code's own height.
            band = o[y0: y1 + 1, :]
            cols = np.nonzero((band < 235).any(axis=0))[0]
            if len(cols):
                gap = min(abs(c - x1) if c > x1 else abs(x0 - c) for c in cols if c > x1 or c < x0) if any(
                    (c > x1 or c < x0) for c in cols) else 0
                d = gap / MM
                page["nearest_content_mm"] = round(d if page["nearest_content_mm"] is None else min(d, page["nearest_content_mm"]), 1)
        pages.append(page)
    if sheets:
        name = os.path.splitext(os.path.basename(pdf))[0]
        thumbs = render(pdf, f"{tmp}/t")
        subprocess.run(["montage", *thumbs, "-tile", "x1", "-geometry", "+6+6", "-background", "#888",
                        f"{sheets}/{name}-pages.png"], check=True)
    ok_layout = all(len(p["boxes_mm"]) == 2 and not p["touches_content"] for p in pages)
    return {
        "file": os.path.basename(pdf), "pages": len(pages), "codes_in_text": codes,
        "codes_expected": len(pages) * 3, "mark_clear_of_content": ok_layout, "per_page": pages,
    }


def main():
    src = sys.argv[1]
    sheets = sys.argv[2] if len(sys.argv) > 2 else None
    if sheets:
        os.makedirs(sheets, exist_ok=True)
    results = [check(p, sheets) for p in sorted(glob.glob(f"{src}/*.pdf"))]
    for r in results:
        near = [p["nearest_content_mm"] for p in r["per_page"] if p["nearest_content_mm"] is not None]
        print(f"{'PASS' if r['mark_clear_of_content'] and r['codes_in_text'] == r['codes_expected'] else 'FAIL'}  "
              f"{r['file']:<34} pages={r['pages']:<2} codes={r['codes_in_text']}/{r['codes_expected']} "
              f"clear={r['mark_clear_of_content']} nearest-content={min(near) if near else '-'}mm")
    json.dump(results, open(f"{src}/mark-check.json", "w"), indent=1)


if __name__ == "__main__":
    main()
