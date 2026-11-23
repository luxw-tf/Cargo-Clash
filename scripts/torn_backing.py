"""Torn paper backings that follow each rival's silhouette, like he was cut from a bigger sheet.

The character's alpha is grown outward by ~R px, the edge is torn with a smooth noise field, filled with a
paper texture (orange behind Vex, lime behind Rush) and given a thin cream core along the tear.
Output: app/public/art/comic/back-{vex,rush,dot,brick}.webp, padded by PAD px on every side of the cast image.

Usage: python scripts/torn_backing.py [name ...]   (no names: all of them)
"""
from pathlib import Path

import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "app" / "public" / "art"
PAD, R = 70, 17
JOBS = {
    "vex": ("cast/vex.webp", "tex/orange.jpg", (-22, -14), 3), "rush": ("cast/rush.webp", "tex/lime.jpg", (22, -10), 9),
    "dot": ("cast/dot.webp", "tex/lime.jpg", (20, -12), 5), "brick": ("cast/brick.webp", "tex/orange.jpg", (-20, -12), 7),
    # Quick Draw poses: they already face the middle, so each sheet leans outward (Rush left, Vex right)
    "rush-draw": ("poses/rush-draw.webp", "tex/lime.jpg", (-22, -10), 11), "vex-draw": ("poses/vex-draw.webp", "tex/orange.jpg", (22, -14), 13),
    # closing call-out poses: same rule, sheets lean outward
    "rush-call": ("poses/rush-call.webp", "tex/lime.jpg", (-24, -12), 15), "vex-call": ("poses/vex-call.webp", "tex/orange.jpg", (24, -12), 17),
}
ONLY = sys.argv[1:]

for name, (src, tex, (ox, oy), seed) in JOBS.items():
    if ONLY and name not in ONLY:
        continue
    im = Image.open(ART / src).convert("RGBA")
    w, h = im.size
    a = np.zeros((h + 2 * PAD, w + 2 * PAD), bool)
    a[PAD + oy:PAD + oy + h, PAD + ox:PAD + ox + w] = np.array(im.getchannel("A")) > 40
    dist = ndimage.distance_transform_edt(~a)
    rng = np.random.default_rng(seed)
    def field(sigma, amp):
        f = ndimage.gaussian_filter(rng.standard_normal(a.shape), sigma)
        return f / f.std() * amp
    # one clean sheet: a gently lumpy outline, then a small jagged tear along it; keep the single largest piece
    sheet = dist < R + field(38, 7)
    lbl, n = ndimage.label(sheet)
    sheet = lbl == (np.argmax(ndimage.sum(sheet, lbl, range(1, n + 1))) + 1)
    sheet = ndimage.binary_fill_holes(sheet)
    d_in = ndimage.distance_transform_edt(sheet) - ndimage.distance_transform_edt(~sheet)
    edge = field(2.2, 3.2)
    sheet = d_in > edge
    lbl, n = ndimage.label(sheet)
    sheet = ndimage.binary_fill_holes(lbl == (np.argmax(ndimage.sum(sheet, lbl, range(1, n + 1))) + 1))
    d_in = ndimage.distance_transform_edt(sheet)
    core = sheet & (d_in < 6)                                           # cream core along the tear
    t = np.array(Image.open(ART / tex).convert("RGB").resize((512, 512)))
    tiled = np.tile(t, (a.shape[0] // 512 + 1, a.shape[1] // 512 + 1, 1))[: a.shape[0], : a.shape[1]]
    rgb = np.where(core[..., None], np.array([238, 222, 192]), tiled).astype(np.uint8)
    alpha = (ndimage.gaussian_filter(sheet.astype(float), .5) * 255).astype(np.uint8)
    Image.fromarray(np.dstack([rgb, alpha])).save(ART / "comic" / f"back-{name}.webp", "WEBP", quality=88, method=6)
    print(name, w, h, "->", a.shape[1], a.shape[0])
