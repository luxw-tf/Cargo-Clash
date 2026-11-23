"""Grab the newest image download from ~/Downloads into docs/art/raw/<name>.png.

Chrome on this machine asks where to save, so a download can sit as a .tmp file for a while.
The .tmp already holds the whole image, so we copy it. Files already in docs/art/raw (by
content) are ignored, so late-arriving duplicates of earlier sheets are never picked up.

Usage: python scripts/grab_download.py <name> [--wait SECONDS]
"""
import hashlib
import shutil
import sys
import time
from pathlib import Path

from PIL import Image

name = sys.argv[1]
wait = float(sys.argv[sys.argv.index("--wait") + 1]) if "--wait" in sys.argv else 20
dl = Path.home() / "Downloads"
raw = Path(__file__).resolve().parent.parent / "docs" / "art" / "raw"
raw.mkdir(parents=True, exist_ok=True)


def digest(p: Path) -> str:
    return hashlib.sha1(p.read_bytes()).hexdigest()


known = {digest(p) for p in raw.glob("*.png")}
deadline = time.time() + wait
while time.time() < deadline:
    cands = sorted(
        [p for p in dl.iterdir() if p.is_file() and p.suffix.lower() in (".png", ".tmp") and time.time() - p.stat().st_mtime < 900],
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for p in cands:
        try:
            with Image.open(p) as im:
                im.verify()
            d = digest(p)
        except Exception:
            continue
        if d in known:
            if p.suffix.lower() == ".png":
                p.unlink(missing_ok=True)  # late duplicate of a sheet we already have
            continue
        dest = raw / f"{name}.png"
        shutil.copyfile(p, dest)
        if p.suffix.lower() == ".png":
            p.unlink(missing_ok=True)
        with Image.open(dest) as im:
            print(f"saved {dest.name}: {im.mode} {im.size} (from {p.name})")
        sys.exit(0)
    time.sleep(1)
print("no new image found")
sys.exit(1)
