"""Crop the two close-up glares out of the approved comic page (docs/art/raw/comic-page.png); they fill the hero frames.

Boxes are in page pixels and stay inside each drawn panel's border. Output: app/public/art/comic/<name>.webp

Usage: python scripts/cut_comic_crops.py
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
page = Image.open(ROOT / "docs" / "art" / "raw" / "comic-page.png").convert("RGB")
CROPS = {
    "shot-rush-eyes": (170, 40, 700, 335),
    "shot-vex-eye": (1000, 50, 1480, 360),
}
import numpy as np


def feather(im: Image.Image, f: float = .2) -> Image.Image:
    """Fade the crop's edges to transparent so it melts into the panel instead of ending in a hard line."""
    w, h = im.size
    ramp = lambda n: np.clip(np.minimum(np.arange(n), np.arange(n)[::-1]) / (n * f), 0, 1)
    a = np.outer(ramp(h), ramp(w)) ** 1.5
    out = im.convert("RGBA"); out.putalpha(Image.fromarray((a * 255).astype(np.uint8)))
    return out


for name, box in CROPS.items():
    crop = page.crop(box)
    if name.startswith("shot-"):
        crop = feather(crop)
    crop.save(ROOT / "app" / "public" / "art" / "comic" / f"{name}.webp", "WEBP", quality=90, method=6)
    print(name, box)
