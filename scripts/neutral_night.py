"""Make the charcoal page texture (app/public/art/tex/night.jpg) neutral black: same grain, no blue tint.

The original is read from docs/art/raw/night-original.jpg (copied there the first time this runs).

Usage: python scripts/neutral_night.py
"""
import shutil
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TEX = ROOT / "app" / "public" / "art" / "tex" / "night.jpg"
ORIG = ROOT / "docs" / "art" / "raw" / "night-original.jpg"
if not ORIG.exists():
    shutil.copy(TEX, ORIG)
im = np.array(Image.open(ORIG).convert("RGB")).astype(float)
lum = im @ [.299, .587, .114]
out = np.clip(lum * .82, 0, 255)          # a touch darker than the original average
Image.fromarray(np.dstack([out] * 3).astype(np.uint8)).save(TEX, "JPEG", quality=88)
print("night.jpg mean", round(out.mean(), 1))
