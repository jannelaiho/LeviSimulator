"""Frozen lakes for features.json (OSM natural=water ways; never calls any API).

Run standalone to patch game/public/world/features.json in place (terrain.jpg etc. stay untouched):
    tools/.venv/bin/python tools/build_lakes.py
build_world.py also calls lakes_from_osm() so a full rebuild keeps the lakes.

Each lake: {id, name, kind: lake|pond|river, level (ice surface, m, = the flat height model there),
            area (m^2), outline [[x,z],...] (simplified ~5 m, closed implicitly),
            inlets [[x,z],...] (shore points touching another water body: currents keep the ice thin)}
"""
import json
import math
import pathlib

import numpy as np
from PIL import Image, ImageDraw

from place import PLACE

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "game" / "public" / "world"
SIZE = PLACE["area"]["playSize"]
HALF = SIZE / 2


def r1(v: float) -> float:
    return round(v, 1)


def simplify(pts, tol=5.0):
    """Douglas-Peucker on an open polyline."""
    if len(pts) < 3:
        return list(pts)
    a, b = np.array(pts[0]), np.array(pts[-1])
    ab = b - a
    L = float(np.hypot(*ab))
    best, bi = -1.0, 0
    for i in range(1, len(pts) - 1):
        p = np.array(pts[i])
        if L < 1e-9:
            d = float(np.hypot(*(p - a)))
        else:
            d = abs(ab[0] * (p - a)[1] - ab[1] * (p - a)[0]) / L
        if d > best:
            best, bi = d, i
    if best <= tol:
        return [pts[0], pts[-1]]
    left = simplify(pts[: bi + 1], tol)
    right = simplify(pts[bi:], tol)
    return left[:-1] + right


def simplify_ring(ring, tol=5.0):
    # split the ring at its farthest point from the first vertex so DP works on two open halves
    a = np.array(ring[0])
    far = max(range(len(ring)), key=lambda i: float(np.hypot(*(np.array(ring[i]) - a))))
    h1 = simplify(ring[: far + 1], tol)
    h2 = simplify(ring[far:] + [ring[0]], tol)
    out = h1[:-1] + h2[:-1]
    return out if len(out) >= 3 else ring


def poly_area(pts) -> float:
    s = 0.0
    for i in range(len(pts)):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % len(pts)]
        s += x1 * z2 - x2 * z1
    return abs(s) / 2


def seg_dist(px, pz, ax, az, bx, bz) -> float:
    dx, dz = bx - ax, bz - az
    L = dx * dx + dz * dz
    t = 0.0 if L < 1e-9 else max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / L))
    return math.hypot(px - ax - t * dx, pz - az - t * dz)


def ring_dist(px, pz, ring) -> float:
    return min(seg_dist(px, pz, *ring[i], *ring[(i + 1) % len(ring)]) for i in range(len(ring)))


def height_grid():
    meta = json.loads((OUT / "meta.json").read_text())
    n = meta["heightGrid"]
    q = np.frombuffer((OUT / meta["heightFile"]).read_bytes(), dtype="<u2").reshape(n, n)
    return n, q, meta["heightMin"], meta["heightMax"]


def lake_level(ring, grid) -> float | None:
    """The flat ice level: most common height-model value inside the outline."""
    n, q, hmin, hmax = grid
    s = (n - 1) / SIZE
    img = Image.new("L", (n, n), 0)
    ImageDraw.Draw(img).polygon([((x + HALF) * s, (z + HALF) * s) for x, z in ring], fill=255)
    m = np.array(img) > 0
    if m.sum() < 1:
        return None
    vals, counts = np.unique(q[m], return_counts=True)
    v = int(vals[counts.argmax()])
    return round(hmin + v / 65535 * (hmax - hmin), 2)


def lakes_from_osm(nodes, ways):
    grid = height_grid()
    water = []
    for w in ways.values():
        t = w.get("tags", {})
        if t.get("natural") != "water":
            continue
        ids = w.get("nodes", [])
        if len(ids) < 4 or ids[0] != ids[-1]:
            continue
        ring = [nodes[i] for i in ids[:-1] if i in nodes]
        if len(ring) < 3:
            continue
        xs = [p[0] for p in ring]
        zs = [p[1] for p in ring]
        if max(xs) < -HALF or min(xs) > HALF or max(zs) < -HALF or min(zs) > HALF:
            continue
        water.append((w, t, ring))

    lakes = []
    for w, t, ring in water:
        area = poly_area(ring)
        if area < 150:  # puddles
            continue
        kind = t.get("water", "lake")
        kind = "river" if kind == "river" else "pond" if kind == "pond" else "lake"
        name = t.get("name", "")
        if not name:
            name = {"river": "River", "pond": "Pond"}.get(kind, "Lake")
        level = lake_level(ring, grid)
        if level is None:
            continue
        simp = simplify_ring(ring, 5.0 if area > 20000 else 2.5)
        # shore points touching another water body (a river mouth, a strait, the next lake)
        inlets = []
        for w2, t2, ring2 in water:
            if w2 is w:
                continue
            for x, z in ring2:
                if ring_dist(x, z, ring) < 12 and all(math.hypot(x - a, z - b) > 40 for a, b in inlets):
                    inlets.append((x, z))
        lakes.append({"id": f"lake{w['id']}", "name": name, "kind": kind, "level": level, "area": round(area),
                      "outline": [[r1(x), r1(z)] for x, z in simp],
                      "inlets": [[r1(x), r1(z)] for x, z in inlets[:8]]})
    lakes.sort(key=lambda l: -l["area"])
    return lakes


def main():
    import build_world as bw  # same OSM parsing / coordinates as the full build

    nodes, ways, _rels, _tagged = bw.load_osm()
    lakes = lakes_from_osm(nodes, ways)
    path = OUT / "features.json"
    feats = json.loads(path.read_text())
    feats["lakes"] = lakes
    path.write_text(json.dumps(feats, ensure_ascii=False, separators=(",", ":")))
    for l in lakes:
        print(f"  {l['id']:>16} {l['name']:<14} {l['kind']:<5} level {l['level']:7.2f}  area {l['area']:>8}  "
              f"pts {len(l['outline']):>3}  inlets {len(l['inlets'])}")
    print(f"{len(lakes)} lakes")


if __name__ == "__main__":
    main()
