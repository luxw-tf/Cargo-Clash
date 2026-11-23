"""The slot machine source art has its arched crown cropped at the top edge.
Pad the top, fit the arch's circle, and rebuild the missing rim by rotating the intact rim
(cream die-cut edge, kraft band, ink line) from just beside the gap.

Usage: python scripts/fix_arch.py docs/art/raw/slot-machine-v2.png docs/art/raw/slot-machine-v2-fixed.png PAD
"""
import sys
import numpy as np
from PIL import Image

src, out, pad = sys.argv[1], sys.argv[2], int(sys.argv[3])
im = np.array(Image.open(src).convert("RGB")).astype(float)
h, w, _ = im.shape
bg = im[2, 2].copy()
fg = np.abs(im - bg).sum(2) > 40

# outer silhouette of the arch: first foreground pixel from the top in each column, where it is
# below the cut (row > 3) and above the shoulders (row < 170)
pts = []
for x in range(0, w, 3):
    ys = np.nonzero(fg[:, x])[0]
    if len(ys) and 4 < ys[0] < 170:
        pts.append((x, ys[0]))
pts = np.array(pts, float)
# fit a circle x^2 + y^2 + Dx + Ey + F = 0
A = np.c_[pts[:, 0], pts[:, 1], np.ones(len(pts))]
b = -(pts[:, 0] ** 2 + pts[:, 1] ** 2)
D, E, F = np.linalg.lstsq(A, b, rcond=None)[0]
cx, cy = -D / 2, -E / 2
R = np.sqrt(cx * cx + cy * cy - F)
print(f"arch circle centre ({cx:.0f},{cy:.0f}) radius {R:.0f}, top at y {cy - R:.0f}")

# padded canvas
H = h + pad
can = np.empty((H, w, 3)); can[:] = bg; can[pad:] = im
cyp = cy + pad
yy, xx = np.mgrid[0:H, 0:w]
d = np.hypot(xx - cx, yy - cyp)
ang = np.arctan2(xx - cx, -(yy - cyp))           # 0 = straight up
band = int(sys.argv[4]) if len(sys.argv) > 4 else 40  # rim + kraft + ink thickness to rebuild
# angle at which the rim is fully intact (the cut is at the original top row)
cut_half = np.arcsin(min(1, (np.sqrt(max(0, R * R - (cy - 0) ** 2)) + 30) / R)) if R > cy else 0.5
theta0 = cut_half + 0.06
print(f"rebuilding within +/-{np.degrees(theta0):.1f} degrees")
sel = (np.abs(ang) < theta0) & (d > R - band) & (d < R + 2)
# source: same distance from the centre, at angle theta0 on the same side
src_ang = np.sign(ang[sel]) * theta0
sx = np.clip(np.round(cx + d[sel] * np.sin(src_ang)).astype(int), 0, w - 1)
sy = np.clip(np.round(cyp - d[sel] * np.cos(src_ang)).astype(int), 0, H - 1)
can[sel] = can[sy, sx]
# soften the seam where the two mirrored halves meet at the top centre
seam = sel & (np.abs(xx - cx) < 14)
ys_, xs_ = np.nonzero(seam)
for y_, x_ in zip(ys_, xs_):
    can[y_, x_] = can[y_, max(0, x_ - 14):x_ + 15].mean(axis=0)
# above the circle inside that wedge is background
outside = (np.abs(ang) < theta0) & (d >= R + 2)
can[outside & (yy < pad + 4)] = bg
Image.fromarray(can.clip(0, 255).astype(np.uint8)).save(out)
print("saved", out, (w, H))
