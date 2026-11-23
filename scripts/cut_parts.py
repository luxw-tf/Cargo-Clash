"""Split cast stickers into puppet parts for cut-out animation.

A part is the piece of the sticker inside a polygon (given in % of the image); the body keeps
everything except a slightly smaller polygon, so the part overlaps its joint and no seam shows
while it rotates around its pivot. Output goes to app/public/art/rig/.

Usage: python scripts/cut_parts.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
CAST = ROOT / "app" / "public" / "art" / "cast"
OUT = ROOT / "app" / "public" / "art" / "rig"
OUT.mkdir(parents=True, exist_ok=True)

# name: (sticker, part polygon, body-erase polygon), polygons in % of width/height
RIGS = {
    "vex-scarf": ("vex", [(57.5, 25), (64, 24), (99.5, 37), (100, 47), (81, 62), (71, 61), (59, 41), (57.5, 37)],
                         [(60, 24), (99.5, 37), (100, 47), (81, 62), (71, 61), (60, 42)]),
    "rush-arm": ("rush", [(0, 21), (28, 21), (31, 27.5), (40, 27.5), (40, 50), (0, 50)],
                         [(0, 21), (27, 21), (30, 28), (36.5, 28), (36.5, 50), (0, 50)]),
}


def mask(size, poly):
    w, h = size
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).polygon([(x * w / 100, y * h / 100) for x, y in poly], fill=255)
    return m


bodies = {}
for name, (who, part_poly, erase_poly) in RIGS.items():
    src = Image.open(CAST / f"{who}.webp").convert("RGBA")
    a = src.getchannel("A")
    part = src.copy()
    part.putalpha(Image.composite(a, Image.new("L", src.size, 0), mask(src.size, part_poly)))
    part.save(OUT / f"{name}.webp", "WEBP", quality=92, method=6)
    body = bodies.get(who, src.copy())
    ba = body.getchannel("A")
    body.putalpha(Image.composite(Image.new("L", src.size, 0), ba, mask(src.size, erase_poly)))
    bodies[who] = body
    print("part", name, src.size)
for who, body in bodies.items():
    body.save(OUT / f"{who}-body.webp", "WEBP", quality=92, method=6)
    print("body", who)
