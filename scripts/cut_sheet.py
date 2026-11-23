"""Cut a sticker sheet (transparent PNG) into individual sprites.

Usage:
  python scripts/cut_sheet.py <sheet.png> <out_dir> <cols> <rows> name1 name2 ...

Each grid cell is trimmed to its visible pixels, alpha is cleaned (faint haze -> clear,
near-solid paper -> solid), and the result is saved as <out_dir>/<name>.png, max 640px tall.
"""
import sys
from pathlib import Path
from PIL import Image

sheet, out_dir, cols, rows, *names = sys.argv[1:]
cols, rows = int(cols), int(rows)
im = Image.open(sheet).convert("RGBA")
W, H = im.size
out = Path(out_dir)
out.mkdir(parents=True, exist_ok=True)


def clean_alpha(a: int) -> int:
    if a < 48:
        return 0
    if a > 200:
        return 255
    return a


for i, name in enumerate(names):
    cx, cy = i % cols, i // cols
    cell = im.crop((cx * W // cols, cy * H // rows, (cx + 1) * W // cols, (cy + 1) * H // rows))
    r, g, b, a = cell.split()
    a = a.point(clean_alpha)
    cell = Image.merge("RGBA", (r, g, b, a))
    box = a.getbbox()
    if not box:
        print(f"{name}: empty cell, skipped")
        continue
    pad = 6
    box = (max(0, box[0] - pad), max(0, box[1] - pad), min(cell.width, box[2] + pad), min(cell.height, box[3] + pad))
    sprite = cell.crop(box)
    if sprite.height > 640:
        sprite = sprite.resize((round(sprite.width * 640 / sprite.height), 640), Image.LANCZOS)
    path = out / f"{name}.png"
    sprite.save(path, optimize=True)
    print(f"{name}: {sprite.size} -> {path}")
