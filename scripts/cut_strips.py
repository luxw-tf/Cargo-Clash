"""Cut the torn paper border strips out of docs/art/raw/comic-strips.png (6 strips stacked on white).

Each strip is found as a band of non-white rows, trimmed to its ink, and saved with the white made
transparent: app/public/art/comic/strip-{orange,lime,cream}-{1,2}.webp

Usage: python scripts/cut_strips.py
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
im = np.array(Image.open(ROOT / "docs" / "art" / "raw" / "comic-strips.png").convert("RGB")).astype(int)
paper = im.min(axis=2) < 235
paper = ndimage.binary_fill_holes(ndimage.binary_opening(paper, iterations=1))
rows = paper.mean(axis=1) > .25
lbl, n = ndimage.label(rows)
names = ["strip-orange-1", "strip-orange-2", "strip-lime-1", "strip-lime-2", "strip-cream-1", "strip-cream-2"]
alpha = (ndimage.gaussian_filter(paper.astype(float), .6) * 255).clip(0, 255).astype(np.uint8)
for k, sl in enumerate(ndimage.find_objects(lbl)[:6]):
    y0, y1 = max(sl[0].start - 8, 0), min(sl[0].stop + 8, im.shape[0])
    band = paper[y0:y1]
    xs = np.where(band.any(axis=0))[0]
    x0, x1 = xs.min(), xs.max() + 1
    rgba = np.dstack([im[y0:y1, x0:x1].astype(np.uint8), alpha[y0:y1, x0:x1]])
    Image.fromarray(rgba).save(ROOT / "app" / "public" / "art" / "comic" / f"{names[k]}.webp", "WEBP", quality=90, method=6)
    print(names[k], x1 - x0, y1 - y0)
