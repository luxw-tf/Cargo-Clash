"""Cut the lever art: drop the flat background, crop tight, report the hub centre (the pivot).

Usage: python scripts/cut_lever.py docs/art/raw/slot-lever.png app/public/art/slot/lever.webp
"""
import sys
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

im = np.array(Image.open(sys.argv[1]).convert("RGB")).astype(int)
h, w, _ = im.shape
near = np.abs(im - im[2, 2]).sum(axis=2) < 40
seen = np.zeros((h, w), bool)
q = deque([(y, x) for x in range(w) for y in (0, h - 1) if near[y, x]] + [(y, x) for y in range(h) for x in (0, w - 1) if near[y, x]])
for y, x in q: seen[y, x] = True
while q:
    y, x = q.popleft()
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ny, nx = y + dy, x + dx
        if 0 <= ny < h and 0 <= nx < w and not seen[ny, nx] and near[ny, nx]:
            seen[ny, nx] = True; q.append((ny, nx))
alpha = np.where(seen, 0, 255).astype(np.uint8)
ys, xs = np.nonzero(alpha)
y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
# hub: the widest run of rows in the bottom third
rows = [(alpha[y, x0:x1 + 1] > 0).sum() for y in range(y0, y1 + 1)]
third = len(rows) * 2 // 3
hub_w = max(rows[third:])
r = hub_w / 2
cx = (x0 + x1) / 2
cy = y1 - r
a = Image.fromarray(alpha).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
rgba = Image.fromarray(im.astype(np.uint8)).convert("RGBA"); rgba.putalpha(a)
rgba = rgba.crop((x0, y0, x1 + 1, y1 + 1))
rgba.save(sys.argv[2], "WEBP", quality=90, method=6)
W, H = rgba.size
print(f"size {W}x{H} pivot x {(cx - x0) / W * 100:.1f}% y {(cy - y0) / H * 100:.1f}% hub width {hub_w / W * 100:.1f}% of lever width")
