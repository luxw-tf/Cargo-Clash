"""Cut the slot machine source art for the landing hero.

- removes the flat charcoal background (flood fill from the image edge)
- punches the three black reel windows out to transparent, so live reels can sit behind them
- prints each window's box as percentages of the image, for the CSS

Usage: python scripts/cut_slot.py docs/art/raw/slot-machine.png app/public/art/slot/machine.webp
"""
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

src, out = Path(sys.argv[1]), Path(sys.argv[2])
im = np.array(Image.open(src).convert("RGB")).astype(int)
h, w, _ = im.shape
alpha = np.full((h, w), 255, np.uint8)

# 1. background: flood from every edge pixel through colours close to the corner charcoal
bg = im[2, 2]
near_bg = np.abs(im - bg).sum(axis=2) < 40
seen = np.zeros((h, w), bool)
q = deque()
for x in range(w):
    for y in (0, h - 1):
        if near_bg[y, x]: q.append((y, x)); seen[y, x] = True
for y in range(h):
    for x in (0, w - 1):
        if near_bg[y, x] and not seen[y, x]: q.append((y, x)); seen[y, x] = True
while q:
    y, x = q.popleft()
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ny, nx = y + dy, x + dx
        if 0 <= ny < h and 0 <= nx < w and not seen[ny, nx] and near_bg[ny, nx]:
            seen[ny, nx] = True; q.append((ny, nx))
alpha[seen] = 0

# 2. windows: big connected areas of near-black inside the machine
black = (im.max(axis=2) < 28) & ~seen
lab = np.zeros((h, w), np.int32)
boxes = []
n = 0
for sy in range(0, h, 4):
    for sx in range(0, w, 4):
        if black[sy, sx] and lab[sy, sx] == 0:
            n += 1
            q = deque([(sy, sx)]); lab[sy, sx] = n
            ys, xs = [sy], [sx]
            while q:
                y, x = q.popleft()
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < h and 0 <= nx < w and black[ny, nx] and lab[ny, nx] == 0:
                        lab[ny, nx] = n; q.append((ny, nx)); ys.append(ny); xs.append(nx)
            if len(ys) > 0.01 * h * w:
                boxes.append((min(xs), min(ys), max(xs), max(ys), n))
boxes.sort()
for x0, y0, x1, y1, k in boxes:
    alpha[lab == k] = 0
    print(f"window left {x0 / w * 100:.2f}% top {y0 / h * 100:.2f}% width {(x1 - x0 + 1) / w * 100:.2f}% height {(y1 - y0 + 1) / h * 100:.2f}%")

# soften the cut edge by one pixel so it doesn't look jagged
from PIL import ImageFilter
a = Image.fromarray(alpha).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
rgba = Image.fromarray(im.astype(np.uint8)).convert("RGBA")
rgba.putalpha(a)
out.parent.mkdir(parents=True, exist_ok=True)
rgba.save(out, "WEBP", quality=90, method=6)
print("saved", out, rgba.size)
