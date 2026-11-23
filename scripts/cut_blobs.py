"""Cut every separate blob of visible pixels out of a transparent sheet.

Usage: python scripts/cut_blobs.py <sheet.png> <out_dir> <prefix> [--min 1500]

Blobs are numbered in reading order (top-to-bottom rows, then left-to-right) and saved as
<prefix>-NN.png with cleaned alpha. A contact sheet <prefix>-index.png shows the numbers so
the pieces can be renamed.
"""
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

sheet, out_dir, prefix = sys.argv[1:4]
min_area = int(sys.argv[sys.argv.index("--min") + 1]) if "--min" in sys.argv else 1500
im = Image.open(sheet).convert("RGBA")
arr = np.array(im)
alpha = arr[:, :, 3]
mask = (alpha > 48).astype(np.uint8)
# Close small gaps so one piece with thin transparent cracks stays one blob
mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
n, labels, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
boxes = [tuple(stats[i][:4]) + (i,) for i in range(1, n) if stats[i][4] >= min_area]
# reading order: group into rows by vertical centre
boxes.sort(key=lambda b: (b[1] + b[3] / 2))
rows, row = [], []
for b in boxes:
    if row and (b[1] + b[3] / 2) - (row[-1][1] + row[-1][3] / 2) > 60:
        rows.append(sorted(row, key=lambda r: r[0]))
        row = []
    row.append(b)
if row:
    rows.append(sorted(row, key=lambda r: r[0]))
ordered = [b for r in rows for b in r]

out = Path(out_dir)
out.mkdir(parents=True, exist_ok=True)
a_clean = np.where(alpha < 48, 0, np.where(alpha > 200, 255, alpha)).astype(np.uint8)
clean = arr.copy()
clean[:, :, 3] = a_clean
index = Image.new("RGBA", im.size, (40, 40, 60, 255))
index.alpha_composite(Image.fromarray(clean))
draw = ImageDraw.Draw(index)
for i, (x, y, w, h, lab) in enumerate(ordered, 1):
    pad = 6
    box = (max(0, x - pad), max(0, y - pad), min(im.width, x + w + pad), min(im.height, y + h + pad))
    only = clean.copy()
    keep = cv2.dilate((labels == lab).astype(np.uint8), np.ones((5, 5), np.uint8))
    only[:, :, 3] = only[:, :, 3] * keep
    piece = Image.fromarray(only).crop(box)
    piece.save(out / f"{prefix}-{i:02d}.png", optimize=True)
    draw.rectangle(box, outline=(255, 90, 31, 255), width=3)
    draw.text((box[0] + 6, box[1] + 4), str(i), fill=(255, 255, 255, 255))
index.convert("RGB").save(out / f"{prefix}-index.png")
print(f"{len(ordered)} pieces -> {out}")
