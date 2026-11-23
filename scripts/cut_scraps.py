"""Cut the torn paper scraps out of docs/art/raw/comic-scraps.png (6 scraps on white).

Output: app/public/art/comic/scrap-{orange-1,orange-2,lime-1,lime-2,check,kraft}.webp, named by sheet position.

Usage: python scripts/cut_scraps.py
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
im = np.array(Image.open(ROOT / "docs" / "art" / "raw" / "comic-scraps.png").convert("RGB")).astype(int)
h, w, _ = im.shape
white = im.min(axis=2) > 232
lbl, _ = ndimage.label(white)
edge = set(np.unique(np.concatenate([lbl[0], lbl[-1], lbl[:, 0], lbl[:, -1]]))) - {0}
fg = ndimage.binary_fill_holes(ndimage.binary_opening(~np.isin(lbl, list(edge)), iterations=2))
parts, n = ndimage.label(fg)
alpha = (ndimage.gaussian_filter(fg.astype(float), .6) * 255).clip(0, 255).astype(np.uint8)
TOP = ["scrap-orange-1", "scrap-orange-2", "scrap-lime-1", "scrap-lime-2"]
found = []
for i, sl in enumerate(ndimage.find_objects(parts), 1):
    if (parts[sl] == i).sum() < 20000:
        continue
    found.append(((sl[1].start + sl[1].stop) / 2 / w, (sl[0].start + sl[0].stop) / 2 / h, i, sl))
top = sorted([f for f in found if f[1] < .62], key=lambda f: f[0])
bottom = sorted([f for f in found if f[1] >= .62], key=lambda f: f[0])
for name, (_, _, i, sl) in list(zip(TOP, top)) + list(zip(["scrap-check", "scrap-kraft"], bottom)):
    m = parts[sl] == i
    rgba = np.dstack([im[sl].astype(np.uint8), np.where(m, alpha[sl], 0).astype(np.uint8)])
    Image.fromarray(rgba).save(ROOT / "app" / "public" / "art" / "comic" / f"{name}.webp", "WEBP", quality=90, method=6)
    print(name, rgba.shape[1], rgba.shape[0])
