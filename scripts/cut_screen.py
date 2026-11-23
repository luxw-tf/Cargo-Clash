"""Cut the cut-paper arcade monitor (docs/art/raw/arcade-screen.png): white surround and the magenta
screen become transparent, the result is trimmed, and the screen window's box is printed in % of the
trimmed image (for --sx/--sy/--sw/--sh on .screen in spin.css). Output: app/public/art/comic/screen.webp

Usage: python scripts/cut_screen.py
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
im = np.array(Image.open(ROOT / "docs" / "art" / "raw" / "arcade-screen.png").convert("RGB")).astype(int)
r, g, b = im[..., 0], im[..., 1], im[..., 2]
white = im.min(axis=2) > 232
lbl, _ = ndimage.label(white)
edge = set(np.unique(np.concatenate([lbl[0], lbl[-1], lbl[:, 0], lbl[:, -1]]))) - {0}
outside = np.isin(lbl, list(edge))
magenta = (r > 170) & (b > 150) & (g < 110)
mlbl, n = ndimage.label(magenta)
win = mlbl == (np.argmax(ndimage.sum(magenta, mlbl, range(1, n + 1))) + 1)
win = ndimage.binary_fill_holes(ndimage.binary_dilation(win, iterations=3))
keep = ~(outside | win)
keep = ndimage.binary_opening(keep, iterations=1)
alpha = (ndimage.gaussian_filter(keep.astype(float), .6) * 255).astype(np.uint8)
ys, xs = np.where(keep)
y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
out = np.dstack([im.astype(np.uint8), alpha])[y0:y1, x0:x1]
Image.fromarray(out).save(ROOT / "app" / "public" / "art" / "comic" / "screen.webp", "WEBP", quality=90, method=6)
wy, wx = np.where(win)
W, H = x1 - x0, y1 - y0
print(f"size {W}x{H}")
print(f"--sx: {100 * (wx.min() - x0) / W:.2f}%; --sy: {100 * (wy.min() - y0) / H:.2f}%; --sw: {100 * (wx.max() - wx.min() + 1) / W:.2f}%; --sh: {100 * (wy.max() - wy.min() + 1) / H:.2f}%;")
