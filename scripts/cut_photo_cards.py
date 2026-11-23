"""Cut paper cards out of a photo of them lying on a dark desk.

Usage: python scripts/cut_photo_cards.py <photo.png> <out_dir> <polys.json>

polys.json maps name -> [[x,y], ...], a rough outline around each card. Where cards overlap,
the outline decides the split; everywhere else the exact torn edge comes from the desk colour.
Saves transparent PNGs and an _index.jpg showing the cut lines.
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

photo, out_dir, polys_path = sys.argv[1:4]
polys = json.loads(Path(polys_path).read_text())
img = cv2.imread(photo)
h, w = img.shape[:2]
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
v, s = hsv[:, :, 2].astype(int), hsv[:, :, 1].astype(int)
paper = ((v > 95) | ((s > 120) & (v > 60))).astype(np.uint8)
paper = cv2.morphologyEx(paper, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))

out = Path(out_dir)
out.mkdir(parents=True, exist_ok=True)
rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
index = rgb.copy()
for name, pts in polys.items():
    region = np.zeros((h, w), np.uint8)
    cv2.fillPoly(region, [np.array(pts, np.int32)], 1)
    m = paper & region
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41))) & region
    n, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
    m = (lab == 1 + int(np.argmax(st[1:, 4]))).astype(np.uint8)
    cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    m = np.zeros_like(m)
    cv2.drawContours(m, cnts, -1, 1, -1)
    m = cv2.erode(m, np.ones((3, 3), np.uint8))
    x, y, bw, bh = cv2.boundingRect(m)
    alpha = cv2.GaussianBlur(m * 255, (3, 3), 0)
    rgba = np.dstack([rgb, alpha])[y:y + bh, x:x + bw]
    Image.fromarray(rgba).save(out / f"{name}.png", optimize=True)
    cv2.drawContours(index, cnts, -1, (255, 90, 31), 3)
    cv2.putText(index, name, (x + 10, y + 40), cv2.FONT_HERSHEY_SIMPLEX, 1, (255, 255, 255), 2)
    print(f"{name}: {bw}x{bh}")
Image.fromarray(index).save(out / "_index.jpg", quality=80)
