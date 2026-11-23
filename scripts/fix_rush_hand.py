"""Remove the extra raised finger on Rush's pointing hand (cast/rush.webp).

The extra digit sits on top of the index finger between x 64-100, y 145-187 (image pixels). We close
the index finger's top outline with an ink line, rebuild the cream die-cut rim above it from sampled
rim pixels, and clear everything above the rim.

Usage: python scripts/fix_rush_hand.py app/public/art/cast/rush.webp
"""
import sys

import numpy as np
from PIL import Image

path = sys.argv[1]
im = np.array(Image.open(path).convert("RGBA")).astype(float)
rng = np.random.default_rng(7)

rim = im[145:152, 58:70, :3].reshape(-1, 3)
rim = rim[rim.sum(1) > 560]                      # only the light rim pixels
ink = np.array([14, 10, 12], float)

x0, x1 = 50, 109
ink_a, ink_b = (64, 169), (97, 185.5)            # the index finger's top edge, to where the fist outline starts
RIM = 12                                          # rim thickness above the outline, matching the rest of the hand


def ink_y(x):
    return ink_a[1] + (ink_b[1] - ink_a[1]) * (x - ink_a[0]) / (ink_b[0] - ink_a[0])


for x in range(x0, x1):
    edge = ink_y(x)
    top = edge - RIM
    for y in range(130, 195):
        if y < top - 0.5:
            im[y, x, 3] = 0                       # outside the sticker now (clears the extra finger and its rim)
        elif ink_a[0] <= x <= ink_b[0] and y < edge - 2:
            c = rim[rng.integers(len(rim))]
            im[y, x, :3] = c; im[y, x, 3] = 255   # cream rim
        elif ink_a[0] <= x <= ink_b[0] and abs(y - edge) <= 2:
            im[y, x, :3] = ink; im[y, x, 3] = 255  # ink outline
        # below: keep the original hand

# soften the new outer edge by one pixel
a = im[..., 3]
for x in range(x0, x1):
    t = int(round(ink_y(x) - RIM))
    if 0 < t < a.shape[0] and a[t, x] > 0:
        a[t, x] = min(a[t, x], 150)
# anti-alias the patched band: a light blur on just that region removes the pixel stair-steps
from PIL import ImageFilter
out = Image.fromarray(im.clip(0, 255).astype(np.uint8))
box = (60, 148, 104, 192)
out.paste(out.crop(box).filter(ImageFilter.GaussianBlur(0.7)), box[:2])
out.save(path, "WEBP", quality=92, method=6)
print("fixed", path)
