"""Build game-ready world data from local raw data (never calls the NLS API).

Inputs : data/raw/dem_2m.npy, data/raw/ortho_2m.npy, data/raw/levi_osm.json
Outputs: game/public/world/{meta.json, height.bin, terrain.jpg, forest.png, features.json}
Format : see game/src/types.ts
"""
import json
import subprocess
import math
import pathlib
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from pyproj import Transformer

from area import E0, E1, N0, N1
from place import PLACE

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "game" / "public" / "world"

RAW_SIZE = E1 - E0           # 6400 m: area of the raw NLS download
CE, CN = E0 + RAW_SIZE / 2, N0 + RAW_SIZE / 2  # centre in EPSG:3067 (game origin)
SIZE = PLACE["area"]["playSize"]  # playable area: central village + slopes + surroundings
HALF = SIZE / 2
CROP = int((RAW_SIZE - SIZE) / 2 / 2.0)  # raw pixels to crop from each side

# Buildings are kept only in the central village or close to the slopes and lifts.
VILLAGE_CENTRE = (-1450.0, -1800.0)
VILLAGE_RADIUS = 750.0
SLOPE_RADIUS = 180.0
GRID = PLACE["area"]["heightGrid"]  # height samples per side
TEX = 4096                   # terrain texture size
PAINT = 8192                 # paint masks at 2x, downsample for soft edges
DEM_RES = 2.0

rng = random.Random(42)


# ---------------------------------------------------------------- helpers
def to_xz(e: float, n: float) -> tuple[float, float]:
    return e - CE, CN - n


def inside(x: float, z: float, margin: float = 0) -> bool:
    return -HALF - margin <= x <= HALF + margin and -HALF - margin <= z <= HALF + margin


def bilinear(img: np.ndarray, px: np.ndarray, py: np.ndarray) -> np.ndarray:
    h, w = img.shape[:2]
    px = np.clip(px, 0, w - 1.001)
    py = np.clip(py, 0, h - 1.001)
    x0 = px.astype(int); y0 = py.astype(int)
    fx = px - x0; fy = py - y0
    if img.ndim == 3:
        fx = fx[..., None]; fy = fy[..., None]
    a = img[y0, x0]; b = img[y0, x0 + 1]; c = img[y0 + 1, x0]; d = img[y0 + 1, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def poly_area(pts) -> float:
    s = 0.0
    for i in range(len(pts)):
        x1, z1 = pts[i]; x2, z2 = pts[(i + 1) % len(pts)]
        s += x1 * z2 - x2 * z1
    return abs(s) / 2


def point_in_poly(x, z, pts) -> bool:
    c = False
    j = len(pts) - 1
    for i in range(len(pts)):
        xi, zi = pts[i]; xj, zj = pts[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi:
            c = not c
        j = i
    return c


def closest_on_segment(px, pz, ax, az, bx, bz):
    dx, dz = bx - ax, bz - az
    l2 = dx * dx + dz * dz
    t = 0 if l2 == 0 else max(0, min(1, ((px - ax) * dx + (pz - az) * dz) / l2))
    return ax + t * dx, az + t * dz


def closest_on_poly(px, pz, pts):
    best = None
    for i in range(len(pts)):
        ax, az = pts[i]; bx, bz = pts[(i + 1) % len(pts)]
        cx, cz = closest_on_segment(px, pz, ax, az, bx, bz)
        d = (cx - px) ** 2 + (cz - pz) ** 2
        if best is None or d < best[0]:
            best = (d, cx, cz)
    return best[1], best[2]


def r1(v: float) -> float:
    return round(v, 1)


# ---------------------------------------------------------------- terrain height
def build_height(dem: np.ndarray) -> tuple[float, float]:
    m = np.arange(GRID) * (SIZE / (GRID - 1))
    p = m / DEM_RES - 0.5
    px, py = np.meshgrid(p, p)
    h = bilinear(dem, px, py)
    hmin, hmax = float(h.min()), float(h.max())
    q = np.round((h - hmin) / (hmax - hmin) * 65535).astype("<u2")
    (OUT / "height.bin").write_bytes(q.tobytes())
    return hmin, hmax


# ---------------------------------------------------------------- OSM parsing
def load_osm():
    d = json.load(open(RAW / "levi_osm.json"))
    t = Transformer.from_crs(4326, 3067, always_xy=True)
    nodes = {}
    for e in d["elements"]:
        if e["type"] == "node" and "lat" in e:
            en, nn = t.transform(e["lon"], e["lat"])
            nodes[e["id"]] = to_xz(en, nn)
    ways = {e["id"]: e for e in d["elements"] if e["type"] == "way"}
    rels = [e for e in d["elements"] if e["type"] == "relation"]
    tagged_nodes = [e for e in d["elements"] if e["type"] == "node" and e.get("tags")]
    return nodes, ways, rels, tagged_nodes


def way_pts(w, nodes):
    return [nodes[n] for n in w.get("nodes", []) if n in nodes]


LIFT_TYPES = {"gondola": "gondola", "mixed_lift": "gondola", "cable_car": "gondola", "chair_lift": "chair_lift",
              "t-bar": "t-bar", "j-bar": "t-bar", "platter": "platter", "magic_carpet": "magic_carpet",
              "drag_lift": "drag_lift", "rope_tow": "drag_lift"}
LIFT_LABEL = {"gondola": "Gondola", "chair_lift": "Chairlift", "t-bar": "T-bar", "platter": "Platter lift",
              "magic_carpet": "Magic carpet", "drag_lift": "Drag lift"}

ROAD_KIND = {"motorway": ("main", 10), "trunk": ("main", 10), "primary": ("main", 9), "secondary": ("main", 8),
             "tertiary": ("main", 7.5), "residential": ("street", 6), "unclassified": ("street", 6),
             "living_street": ("street", 5), "service": ("service", 4.5), "pedestrian": ("path", 4),
             "footway": ("path", 2.5), "path": ("path", 2), "cycleway": ("path", 2.5), "steps": ("path", 2),
             "track": ("track", 3.5)}

BUILDING_KIND = {"house": "house", "detached": "house", "semidetached_house": "house", "bungalow": "cabin",
                 "cabin": "cabin", "hut": "cabin", "terrace": "apartments", "residential": "apartments",
                 "apartments": "apartments", "hotel": "hotel", "retail": "commercial", "commercial": "commercial",
                 "supermarket": "commercial", "office": "commercial", "public": "commercial", "school": "commercial",
                 "kindergarten": "commercial", "industrial": "industrial", "warehouse": "industrial",
                 "service": "industrial", "shed": "industrial", "carport": "industrial", "garage": "industrial",
                 "garages": "industrial", "roof": "industrial", "greenhouse": "industrial"}
DEFAULT_HEIGHT = {"house": 5.5, "cabin": 4.5, "apartments": 9, "hotel": 13, "commercial": 7, "industrial": 4.5, "other": 5}

# Venues get a parody of their real OSM name (close to the original, but not the real brand).
# Unknown or unnamed venues get a plain generic label, so a real name can never slip through.
PARODY = {
    "Ravintola V'inkkari": "Ravintola W'inkkari", "Kotipizza": "Kotipötsi", "Hullu Poro": "Hullu Porsas",
    "Hullu Poro Areena": "Hullu Porsas Areena", "Palovartija": "Kahvivartija", "Ravintola Draivi": "Ravintola Kraivi",
    "Rinneravintola Sivakka": "Rinneravintola Siwakka", "Gondoliravintolat": "Gondolikrapulat",
    "Bar Ihku": "Bar Iihku", "Horizont": "Horizzzont", "Sokos Hotel Levi": "Sokkelo Hotel Levi",
    "Bistro": "Bistro", "Panimo": "Panimö", "Ravintola Taivas": "Ravintola Taiwas",
    "Lapland Hotels Sirkantähti": "Lapland Hotellit Sirkkatähti", "K5 Levi": "K6 Levi", "Riihi": "Riihimies",
    "Pizza Factory": "Pitsa Factory", "Taika": "Taiga", "Myllyn Äijä": "Myllyn Pappa",
    "Burger Xpress": "Burgeri Xpressi", "Tuikku": "Tuikkuu", "Burger King": "Burger Kuningas",
    "Káfet - Food & Café": "Kahvet - Food & Café", "Cafe Zero": "Cafe Nolla", "King Crab House": "Queen Crab House",
    "Old Mates": "Old Pals", "Subway": "Sabwei", "Boneless LEVI South Point": "Bonefull Levi South Point",
    "Pannukakkutalo": "Pannukakkutalli", "Hölmöla": "Hölmöländ", "Lift Après Ski & Night Club": "Hissi Après Ski & Night Club",
    "Sirkan Tähti": "Sirkan Tähdet", "Utsu": "Utsuu", "Hotel Levi Panorama": "Hotel Levi Panodraama",
    "Levi Chalets 1": "Levi Chalettes 1", "S-market": "Ä-market", "Pihvipirtti": "Pihvipörtti",
    "Ravintola Messi": "Ravintola Mässy", "Hotel Lost in Levi": "Hotel Lost in Lappi",
    "Lomakurun Keidas": "Lomakurun Keitaat", "Poron Bensis": "Porsaan Bensis",
}
GENERIC_NAME = {"bar": "Bar", "club": "Nightclub", "restaurant": "Restaurant", "cafe": "Café",
                "hotel": "Hotel", "shop": "Shop"}
OSM_VENUE = {("amenity", "bar"): "bar", ("amenity", "pub"): "bar", ("amenity", "nightclub"): "club",
             ("amenity", "restaurant"): "restaurant", ("amenity", "fast_food"): "restaurant",
             ("amenity", "cafe"): "cafe", ("tourism", "hotel"): "hotel", ("shop", "supermarket"): "shop"}


def build_features(nodes, ways, rels, tagged_nodes, heightfn):
    # Names from piste route relations, applied to member ways without names.
    rel_name = {}
    for r in rels:
        t = r.get("tags", {})
        if "piste:type" in t and t.get("name"):
            for m in r.get("members", []):
                if m["type"] == "way":
                    rel_name.setdefault(m["ref"], t["name"])

    lifts, pistes, buildings, roads = [], [], [], []
    for w in ways.values():
        t = w.get("tags", {})
        pts = way_pts(w, nodes)
        if len(pts) < 2 or not any(inside(x, z) for x, z in pts):
            continue
        closed = w["nodes"][0] == w["nodes"][-1]
        if "aerialway" in t and t["aerialway"] in LIFT_TYPES:
            typ = LIFT_TYPES[t["aerialway"]]
            if heightfn(*pts[0]) > heightfn(*pts[-1]):
                pts = pts[::-1]
            lifts.append({"id": f"lift{w['id']}", "name": t.get("name") or LIFT_LABEL[typ], "type": typ,
                          "points": [[r1(x), r1(z)] for x, z in pts]})
        if "piste:type" in t:
            pt = t["piste:type"].split(";")[0]
            typ = pt if pt in ("downhill", "nordic", "snow_park", "sled") else "other"
            diff = t.get("piste:difficulty", "unknown")
            if diff not in ("novice", "easy", "intermediate", "advanced", "expert", "freeride"):
                diff = "unknown"
            is_area = closed and (t.get("area") == "yes" or typ == "snow_park")
            p = pts[:-1] if closed and is_area else pts
            pistes.append({"id": f"piste{w['id']}", "name": t.get("name") or t.get("piste:name") or rel_name.get(w["id"], ""),
                           "type": typ, "difficulty": diff, "area": is_area,
                           "points": [[r1(x), r1(z)] for x, z in p]})
        if "building" in t and closed and len(pts) >= 4:
            p = pts[:-1]
            area = poly_area(p)
            b = t["building"]
            kind = BUILDING_KIND.get(b)
            if t.get("tourism") == "chalet":
                kind = "cabin"
            elif t.get("tourism") in ("hotel",):
                kind = "hotel"
            elif t.get("tourism") == "apartment" and kind is None:
                kind = "apartments"
            if kind is None:
                kind = "cabin" if area < 110 else "house" if area < 300 else "apartments" if area < 900 else "commercial"
            levels = 0
            try:
                levels = int(float(t.get("building:levels", "0")))
            except ValueError:
                pass
            try:
                height = float(str(t.get("height", "0")).split()[0])
            except ValueError:
                height = 0
            if not height:
                height = levels * 3.0 + 1 if levels else DEFAULT_HEIGHT[kind]
                if area < 25:
                    height = min(height, 2.8)
            if not levels:
                levels = max(1, round((height - 1) / 3))
            buildings.append({"id": f"b{w['id']}", "kind": kind, "height": r1(height), "levels": levels,
                              "points": [[r1(x), r1(z)] for x, z in p], "_tags": t, "_area": area})
        if "highway" in t and t["highway"] in ROAD_KIND:
            kind, width = ROAD_KIND[t["highway"]]
            roads.append({"id": f"r{w['id']}", "kind": kind, "width": width,
                          "points": [[r1(x), r1(z)] for x, z in pts]})
    return lifts, pistes, buildings, roads


def densify(pts, step=20.0):
    out = []
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        n = max(1, int(math.hypot(bx - ax, bz - az) / step))
        out += [(ax + (bx - ax) * i / n, az + (bz - az) * i / n) for i in range(n)]
    return out + [tuple(pts[-1])]


def filter_buildings(buildings, pistes, lifts):
    slope_pts = [p for pi in pistes if pi["type"] in ("downhill", "snow_park") for p in densify(pi["points"])]
    slope_pts += [p for l in lifts for p in densify(l["points"])]
    sp = np.array(slope_pts)
    cell = SLOPE_RADIUS
    grid = {}
    for x, z in sp:
        grid.setdefault((int(x // cell), int(z // cell)), []).append((x, z))
    keep = []
    for b in buildings:
        xs = [p[0] for p in b["points"]]; zs = [p[1] for p in b["points"]]
        cx, cz = sum(xs) / len(xs), sum(zs) / len(zs)
        if math.hypot(cx - VILLAGE_CENTRE[0], cz - VILLAGE_CENTRE[1]) < VILLAGE_RADIUS:
            keep.append(b); continue
        gx, gz = int(cx // cell), int(cz // cell)
        near = any(math.hypot(cx - x, cz - z) < SLOPE_RADIUS
                   for dx in (-1, 0, 1) for dz in (-1, 0, 1) for x, z in grid.get((gx + dx, gz + dz), ()))
        if near:
            keep.append(b)
    print(f"buildings kept {len(keep)} / {len(buildings)}")
    return keep


def building_index(buildings):
    for b in buildings:
        xs = [p[0] for p in b["points"]]; zs = [p[1] for p in b["points"]]
        b["_bbox"] = (min(xs), min(zs), max(xs), max(zs))
        b["_c"] = (sum(xs) / len(xs), sum(zs) / len(zs))


def find_building(x, z, buildings, maxd=25):
    best, bd = None, maxd * maxd
    for b in buildings:
        x0, z0, x1, z1 = b["_bbox"]
        if x0 - maxd <= x <= x1 + maxd and z0 - maxd <= z <= z1 + maxd:
            if point_in_poly(x, z, b["points"]):
                return b
            cx, cz = closest_on_poly(x, z, b["points"])
            d = (cx - x) ** 2 + (cz - z) ** 2
            if d < bd:
                best, bd = b, d
    return best


def build_venues(tagged_nodes, nodes, buildings, roads, pistes, lifts):
    road_pts = np.array([p for r in roads if r["kind"] in ("main", "street", "service", "path") for p in r["points"]])
    def make_door(b, x, z):
        if b is None:
            return [r1(x), r1(z)]
        cx, cz = b["_c"]
        d = np.hypot(road_pts[:, 0] - cx, road_pts[:, 1] - cz)
        rx, rz = road_pts[int(d.argmin())]
        px, pz = closest_on_poly(rx, rz, b["points"])
        dx, dz = rx - px, rz - pz
        ln = math.hypot(dx, dz) or 1
        if ln < 0.5:  # road touches the building: push outward from the centre instead
            dx, dz = px - cx, pz - cz
            ln = math.hypot(dx, dz) or 1
        return [r1(px + dx / ln * 1.5), r1(pz + dz / ln * 1.5)]

    sources = []
    for e in tagged_nodes:
        if e["id"] in nodes:
            sources.append((e["tags"], *nodes[e["id"]]))
    for b in buildings:
        sources.append((b["_tags"], *b["_c"]))

    venues, taken = [], set()
    for tags, x, z in sources:
        kind = None
        for (k, val), vk in OSM_VENUE.items():
            if tags.get(k) == val:
                kind = vk
                break
        if kind is None or not inside(x, z):
            continue
        b = find_building(x, z, buildings)
        if b is not None and b["id"] in taken:
            continue
        vid = f"v{len(venues)}"
        if b is not None:
            taken.add(b["id"]); b["venueId"] = vid
            x, z = b["_c"]
        real = (tags.get("name") or "").strip()
        if real and real not in PARODY:
            print(f"  WARNING: no parody for {real!r} -> generic label")
        venues.append({"id": vid, "name": PARODY.get(real) or GENERIC_NAME[kind], "kind": kind, "x": r1(x), "z": r1(z),
                       "door": [float(c) for c in make_door(b, x, z)]})

    # Front Slope base (Zero Point) = bottom station of the gondola/chairlift closest to the village bars.
    bars = [v for v in venues if v["kind"] in ("bar", "club")] or venues
    vx = sum(v["x"] for v in bars) / len(bars); vz = sum(v["z"] for v in bars) / len(bars)
    big = [l for l in lifts if l["type"] in ("gondola", "chair_lift")]
    base = tuple(min((l["points"][0] for l in big), key=lambda p: (p[0] - vx) ** 2 + (p[1] - vz) ** 2))

    def add_synthetic(kind, name, near, avoid_taken=True):
        cands = sorted((b for b in buildings if b["id"] not in taken and b["_area"] > 80 and b["kind"] != "industrial"),
                       key=lambda b: (b["_c"][0] - near[0]) ** 2 + (b["_c"][1] - near[1]) ** 2)
        b = cands[0]
        vid = f"v{len(venues)}"
        taken.add(b["id"]); b["venueId"] = vid
        x, z = b["_c"]
        venues.append({"id": vid, "name": name, "kind": kind, "x": r1(x), "z": r1(z), "door": [float(c) for c in make_door(b, x, z)]})
        return venues[-1]

    # Prefer a real named hotel as the player's hotel (fallback: synthetic).

    rental = add_synthetic("rental", "Ski Rental", base)
    hotels = [v for v in venues if v["kind"] == "hotel"]
    if hotels:
        home = min(hotels, key=lambda v: (v["x"] - base[0]) ** 2 + (v["z"] - base[1]) ** 2)
    else:
        home = add_synthetic("hotel", "Hotel Snowdrift", base)
    home["name"] = f'{home["name"]} (your hotel)'
    sauna = add_synthetic("sauna", "Public Sauna", (home["x"], home["z"]))
    return venues, base, rental, home, sauna


# ---------------------------------------------------------------- texture
def m2p(x, z, res):
    return ((x + HALF) / SIZE * res, (z + HALF) / SIZE * res)


def paint_mask(items, res, width_of, fill_areas=False):
    img = Image.new("L", (res, res), 0)
    dr = ImageDraw.Draw(img)
    k = res / SIZE
    for it in items:
        pts = [m2p(x, z, res) for x, z in it["points"]]
        if fill_areas and it.get("area", False) or "kind" in it and it.get("_poly"):
            dr.polygon(pts, fill=255)
        else:
            w = max(1, int(width_of(it) * k))
            dr.line(pts, fill=255, width=w, joint="curve")
            r = w / 2
            for px, py in (pts[0], pts[-1]):
                dr.ellipse([px - r, py - r, px + r, py + r], fill=255)
    return img


def build_texture(dem, ortho, pistes, roads, buildings):
    print("texture: base")
    o = np.asarray(Image.fromarray(ortho).resize((TEX, TEX), Image.BICUBIC)).astype(np.float32) / 255
    r, g, b = o[..., 0], o[..., 1], o[..., 2]
    lum = (r + g + b) / 3
    water = (b > g + 0.02) & (b > r + 0.03) & (lum < 0.4)
    forest = np.clip((0.42 - lum) / 0.2, 0, 1) * (~water)
    forest = np.asarray(Image.fromarray((forest * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2))).astype(np.float32) / 255

    # Hillshade from DEM, light from the south-south-west, low (polar sun / twilight).
    d = np.asarray(Image.fromarray(dem).resize((TEX, TEX), Image.BILINEAR))
    px = SIZE / TEX
    gy, gx = np.gradient(d, px)
    nx, ny, nz = -gx, gy, np.ones_like(d)  # image y grows southward
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    L = np.array([-0.35, -0.75, 0.55]); L /= np.linalg.norm(L)  # from SSW
    shade = np.clip((nx * L[0] - ny * L[1] + nz * L[2]) / ln, 0, 1)
    shade = 0.82 + 0.25 * (shade - shade.mean())

    snow = np.array([0.93, 0.95, 0.98])
    detail = (lum - lum.mean())[..., None] * 0.25           # keep a hint of the photo texture
    open_snow = snow + detail
    spruce = o * 0.55 + np.array([0.02, 0.05, 0.04])           # darkened conifers
    forest_col = spruce * 0.7 + snow * 0.3                   # snow-loaded trees (tykky)
    f = forest[..., None]
    col = open_snow * (1 - f) + forest_col * f

    print("texture: painting OSM")
    def soft(mask):
        return np.asarray(mask.resize((TEX, TEX), Image.LANCZOS)).astype(np.float32)[..., None] / 255

    dh = [p for p in pistes if p["type"] in ("downhill", "snow_park", "sled")]
    piste_m = soft(paint_mask(dh, PAINT, lambda p: 38, fill_areas=True))
    nordic_m = soft(paint_mask([p for p in pistes if p["type"] == "nordic"], PAINT, lambda p: 4))
    road_main = soft(paint_mask([r for r in roads if r["kind"] in ("main", "street", "service")], PAINT, lambda r: r["width"]))
    road_path = soft(paint_mask([r for r in roads if r["kind"] in ("path", "track")], PAINT, lambda r: r["width"]))
    bimg = Image.new("L", (PAINT, PAINT), 0); bd = ImageDraw.Draw(bimg)
    for bl in buildings:
        bd.polygon([m2p(x, z, PAINT) for x, z in bl["points"]], fill=255, outline=255)
    bmask = soft(bimg.filter(ImageFilter.MaxFilter(5)))

    groomed = np.array([0.98, 0.985, 1.0])
    col = col * (1 - piste_m) + groomed * piste_m
    col = col * (1 - nordic_m * 0.8) + np.array([0.86, 0.9, 0.97]) * nordic_m * 0.8
    col = col * (1 - road_path) + np.array([0.88, 0.88, 0.9]) * road_path
    col = col * (1 - road_main) + np.array([0.74, 0.72, 0.71]) * road_main
    col = col * (1 - bmask) + np.array([0.70, 0.70, 0.72]) * bmask
    col = col * shade[..., None]
    Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)).save(OUT / "terrain.jpg", quality=85)

    print("texture: forest mask")
    clear = np.clip(piste_m[..., 0] * 1.5 + road_main[..., 0] * 2 + road_path[..., 0] + bmask[..., 0] * 2 + nordic_m[..., 0], 0, 1)
    fm = forest * (1 - clear) * (~water)
    fimg = Image.fromarray((fm * 255).astype(np.uint8)).resize((1024, 1024), Image.BOX)
    fimg.save(OUT / "forest.png")


# ---------------------------------------------------------------- main
HEIGHT = None


def main():
    global HEIGHT
    OUT.mkdir(parents=True, exist_ok=True)
    dem = np.load(RAW / "dem_2m.npy")[CROP:-CROP, CROP:-CROP]
    ortho = np.load(RAW / "ortho_2m.npy")[CROP:-CROP, CROP:-CROP]

    print("height")
    hmin, hmax = build_height(dem)

    def heightfn(x, z):
        return float(bilinear(dem, np.array([(x + HALF) / DEM_RES - 0.5]), np.array([(z + HALF) / DEM_RES - 0.5]))[0])
    HEIGHT = heightfn

    print("features")
    nodes, ways, rels, tagged = load_osm()
    lifts, pistes, buildings, roads = build_features(nodes, ways, rels, tagged, heightfn)
    buildings = filter_buildings(buildings, pistes, lifts)
    building_index(buildings)
    # appearance: storeys, roof form/pitch, roof colour from the orthophoto, landmarks (tools/build_buildings.py)
    from build_buildings import enrich as enrich_buildings
    enrich_buildings(buildings, ortho=np.load(RAW / "ortho_2m.npy"))
    venues, base, rental, home, sauna = build_venues(tagged, nodes, buildings, roads, pistes, lifts)

    peak = np.unravel_index(int(dem.argmax()), dem.shape)
    sx, sz = peak[1] * DEM_RES + 1 - HALF, peak[0] * DEM_RES + 1 - HALF
    spawns = [
        {"id": "village", "name": "Your hotel, Sirkka", "x": home["door"][0], "z": home["door"][1]},
        {"id": "frontslope", "name": "Eturinne (Front Slope) base", "x": rental["door"][0], "z": rental["door"][1]},
        {"id": "summit", "name": "Levitunturi summit", "x": r1(sx + 15), "z": r1(sz + 15)},
    ]
    black = [p for p in pistes if "Black" in p["name"]]
    if black:
        top = max((p for b in black for p in b["points"]), key=lambda p: heightfn(*p))
        spawns.append({"id": "leviblack", "name": "Levi Black (World Cup slalom) start", "x": top[0], "z": top[1]})
    for lf in lifts:
        if lf["type"] in ("gondola", "chair_lift"):
            spawns.append({"id": lf["id"], "name": f"{lf['name']} (bottom)", "x": lf["points"][0][0], "z": lf["points"][0][1]})

    build_texture(dem, ortho, pistes, roads, buildings)

    for b in buildings:
        for k in [k for k in b if k.startswith("_")]:
            del b[k]
    feats = {"lifts": lifts, "pistes": pistes, "buildings": buildings, "roads": roads, "venues": venues, "spawns": spawns}
    from build_lakes import lakes_from_osm  # frozen lakes (uses the height.bin written above)
    feats["lakes"] = lakes_from_osm(nodes, ways)
    from augment_features import augment  # (audit) piste ref/lit, street names, lift refs, bus stops (keyed by id)
    feats = augment(feats)
    (OUT / "features.json").write_text(json.dumps(feats, ensure_ascii=False, separators=(",", ":")))
    # the worker ships only this short piste id list, cut from the file above
    subprocess.run(["node", str(OUT.parent.parent / "tools" / "ghost-pistes.mjs")], check=True)
    meta = {"size": SIZE, "heightGrid": GRID, "heightMin": round(hmin, 2), "heightMax": round(hmax, 2),
            "heightFile": "height.bin", "terrainTexture": "terrain.jpg", "forestMask": "forest.png",
            "attribution": ["Elevation model and orthophoto © National Land Survey of Finland (Maanmittauslaitos), CC BY 4.0",
                            "Map data © OpenStreetMap contributors, ODbL"]}
    (OUT / "meta.json").write_text(json.dumps(meta, indent=2))
    print(f"lifts {len(lifts)} pistes {len(pistes)} buildings {len(buildings)} roads {len(roads)} venues {len(venues)}")
    for v in venues:
        print("  ", v["kind"], v["name"], v["door"])
    print("spawns", spawns[:3])


if __name__ == "__main__":
    main()
