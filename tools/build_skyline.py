"""Bakes the fells around a place into places/<id>/skyline.json: tools/build_skyline.py (PLACE=<id> for another place).

Heights are GMTED2010 (U.S. Geological Survey, public domain) from the AWS Terrain Tiles. Other sources in those
tiles have other licences, so a tile that lists one stops the build.
"""
import io
import json
import math
import urllib.request

import numpy as np
from PIL import Image
from pyproj import Transformer

from area import CE, CN
from place import PLACE, PLACE_ID, ROOT

TILES = "https://elevation-tiles-prod.s3.amazonaws.com/terrarium"
ZOOM = 8
SAMPLES = 720
# "lift" makes up for the coarse grid flattening small hills: it reads Levi's own top at 438 m, and it is 531 m.
RINGS = [
    {"near": 3400, "far": 8500, "eye": 200, "lift": 1.4, "blur_height": 4, "blur_distance": 14},
    {"near": 8500, "far": 32500, "eye": 400, "lift": 1, "blur_height": 2, "blur_distance": 2},
    {"near": 32500, "far": 80000, "eye": 400, "lift": 1, "blur_height": 1, "blur_distance": 4},
]
STEP = 100
EARTH = 7.3e6
PLAIN = 200
OUT = ROOT / "places" / PLACE_ID / "skyline.json"

to_lonlat = Transformer.from_crs(PLACE["crs"], "EPSG:4326", always_xy=True)


def pixels(east, north):
    lon, lat = to_lonlat.transform(east, north)
    n = 256 * 2**ZOOM
    return (lon + 180) / 360 * n - 0.5, (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n - 0.5


def tile(x, y):
    with urllib.request.urlopen(f"{TILES}/{ZOOM}/{x}/{y}.png", timeout=60) as r:
        sources = r.headers.get("x-amz-meta-x-imagery-sources", "")
        if not sources or any(not s.strip().startswith("gmted/") for s in sources.split(",")):
            raise SystemExit(f"tile {ZOOM}/{x}/{y} is not GMTED2010 alone: {sources or 'no source listed'}")
        rgb = np.asarray(Image.open(io.BytesIO(r.read())).convert("RGB"), dtype=float)
    return rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768


def sampler(px, py):
    x0, y0 = int(px.min() // 256), int(py.min() // 256)
    x1, y1 = int((px.max() + 1) // 256), int((py.max() + 1) // 256)
    grid = np.vstack([np.hstack([tile(x, y) for x in range(x0, x1 + 1)]) for y in range(y0, y1 + 1)])
    gx, gy = px - x0 * 256, py - y0 * 256
    ix, iy = gx.astype(int), gy.astype(int)
    fx, fy = gx - ix, gy - iy
    top = grid[iy, ix] * (1 - fx) + grid[iy, ix + 1] * fx
    return top * (1 - fy) + (grid[iy + 1, ix] * (1 - fx) + grid[iy + 1, ix + 1] * fx) * fy


def smooth(values, sigma):
    reach = np.arange(-60, 61)
    weight = np.exp(-(reach**2) / (2 * sigma**2))
    return sum(w * np.roll(values, k) for k, w in zip(reach, weight / weight.sum()))


def main():
    bearing = np.arange(SAMPLES) / SAMPLES * 2 * math.pi
    dist = np.arange(RINGS[0]["near"], RINGS[-1]["far"], STEP, dtype=float)
    d, b = np.meshgrid(dist, bearing)
    height = sampler(*pixels(CE + d * np.sin(b), CN + d * np.cos(b)))
    rings = []
    for ring in RINGS:
        inside = (dist >= ring["near"]) & (dist < ring["far"])
        rise = (height - ring["eye"]) / d - d / (2 * EARTH)
        best = np.argmax(np.where(inside, rise, -np.inf), axis=1)
        top = PLAIN + (height[np.arange(SAMPLES), best] - PLAIN) * ring["lift"]
        rings.append({
            "height": [round(v) for v in smooth(top, ring["blur_height"]).tolist()],
            "distance": [round(v) for v in (smooth(dist[best], ring["blur_distance"]) / 100).tolist()],
        })
    data = {
        "source": "GMTED2010, U.S. Geological Survey (public domain)",
        "plain": PLAIN,
        "treeLine": 400,
        "rings": rings,
    }
    OUT.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
    print(OUT, OUT.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
