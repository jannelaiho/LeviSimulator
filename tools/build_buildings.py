"""Building appearance: storeys, wall height, roof form/pitch and colours for every building in features.json.

Local data only (never calls the NLS API):
  data/raw/levi_osm.json   OSM tags (building, building:levels, roof:levels, roof:shape, building/roof:colour, names)
  data/raw/ortho_2m.npy    2 m orthophoto (summer): roof colour sampled inside each footprint

Run standalone to update game/public/world/features.json in place (only building entries change):
  .venv/bin/python build_buildings.py
build_world.py also calls enrich() so a full rebuild keeps these fields.

Fields written per building (see BuildingData in game/src/types.ts):
  levels, height (wall height, m), roofLevels, roof ("gabled" | "hipped" | "flat" | "skillion" | "pyramidal"),
  pitch (deg), roofColor, wallColor (hex), logs (log-cabin walls), terrace (repeated unit gables), landmark.
Everything is deterministic per building id.
"""
import hashlib
import json
import math
import pathlib

import numpy as np
from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "game" / "public" / "world"
RAW_HALF = 3200.0   # raw orthophoto covers -3200..3200 m in game x/z at 2 m per pixel
ORTHO_RES = 2.0

# Orthophoto haze (dark-object, per channel) and the white point of asphalt/gravel roads (sampled once).
HAZE = np.array([20.0, 38.0, 52.0])
WHITE = np.array([208.0, 206.0, 205.0])

# Plausible Lapland roof colours (painted steel sheet / felt / membrane).
ROOF_PAL = {
    "black": (0.15, 0.155, 0.165), "charcoal": (0.23, 0.24, 0.25), "grey": (0.36, 0.37, 0.38),
    "lightgrey": (0.48, 0.49, 0.50), "brown": (0.30, 0.20, 0.15), "red": (0.45, 0.17, 0.13),
    "green": (0.22, 0.30, 0.22), "bluegrey": (0.24, 0.28, 0.33),
}

# Wall colours by type: (weight, hex). Dark stained logs and boards dominate in Levi; render on some hotels.
WALLS = {
    "log": [(5, "#4a3322"), (4, "#5b3d27"), (3, "#3d2a1c"), (2, "#7a6650"), (2, "#8a6d4a"), (1, "#2b2522"), (1, "#5e2e20")],
    "house": [(4, "#33302e"), (4, "#4a3527"), (2, "#6b2a20"), (2, "#55585a"), (2, "#6e5640"), (1, "#c8b48a"), (1, "#d9d3c6")],
    "apartments": [(4, "#3a2c22"), (3, "#4d3a2c"), (3, "#2f2f30"), (2, "#6b3326"), (2, "#5d5348"), (1, "#8a7a64"), (1, "#b9ab92")],
    "hotel": [(3, "#cdbf9f"), (2, "#ddd5c4"), (3, "#4a3a2e"), (2, "#6e4e36"), (2, "#3c3c3e"), (1, "#8c3a2a")],
    "commercial": [(3, "#8f8a82"), (3, "#5b4636"), (2, "#3e3b39"), (2, "#a8a39a"), (2, "#6e5440")],
    "industrial": [(3, "#6d6f73"), (2, "#7a6f63"), (2, "#5a3a2a"), (1, "#7d3226")],
    "other": [(1, "#7c6a58"), (1, "#6d6f73")],
}

# Hand-tuned landmarks (OSM way id -> overrides). Looks from general public knowledge only; the game shows
# parody venue names, never these real names.
LANDMARKS = {
    # Marian kappeli: white rendered walls, dark standing-seam roof planes sweeping almost to the ground, no ridge
    # belfry (a free-standing white lattice bell tower is drawn by town.ts), big glazed gable towards the fell  # (looks)
    392939441: dict(landmark="chapel", kind="other", levels=1, roofLevels=0, height=2.4, roof="gabled", pitch=60,
                    wallColor="#e9e7e1", roofColor="#3a3d41", logs=False,
                    was=dict(levels=1, roofLevels=1, height=4.6, roof="gabled", pitch=52, logs=True, landmark="chapel")),
    # big village hotels: 3-5 storeys, pitched roofs, light render or dark timber
    392937989: dict(landmark="hulluporo", levels=3, roofLevels=1, roof="gabled", pitch=20, wallColor="#e6e2da", roofColor="#34363a",  # (looks) white, red bands
                was=dict(levels=3, roofLevels=1, roof="gabled", pitch=28, landmark="hotel")),
    392938036: dict(landmark="hulluporo", levels=3, roofLevels=1, roof="gabled", pitch=20, wallColor="#e6e2da", roofColor="#34363a",  # (looks) white, red bands
                was=dict(levels=3, roofLevels=1, roof="gabled", pitch=28, landmark="hotel")),
    392938018: dict(landmark="hotel", levels=2, roofLevels=1, roof="gabled", pitch=30, wallColor="#4e3020", roofColor="#2d2f33", logs=True),
    392972631: dict(landmark="glass", levels=4, roof="flat", wallColor="#2e2c2b", roofColor="#3a3d42"),
    385245596: dict(landmark="hotel", levels=3, roofLevels=1, roof="hipped", pitch=24, wallColor="#d8cfbd", roofColor="#3c4046"),
    257182597: dict(landmark="hotel", levels=3, roof="hipped", pitch=20, wallColor="#c9b997", roofColor="#3b3e43"),
    # Hotel Levi Panorama on the front-slope ridge: 6 storeys, flat roof, dark timber, glazed stair core (town.ts)  # (looks)
    170492640: dict(landmark="panorama", levels=6, roofLevels=0, roof="flat", wallColor="#2d2925", roofColor="#2e3034",
                    was=dict(levels=3, roofLevels=1, height=9.9, roof="gabled", pitch=24, landmark="glass")),
    321501896: dict(landmark="hotel", levels=3, roofLevels=1, roof="gabled", pitch=27, wallColor="#6a4a34", roofColor="#34373b"),
    392937991: dict(landmark="hotel", levels=3, roofLevels=1, roof="gabled", pitch=27, wallColor="#6a4a34", roofColor="#34373b"),
    # Myllyn Pappa (parody venue): dark shingle roof, square sign cupola with a weather vane, red door columns (town.ts)  # (looks)
    385245602: dict(landmark="myllyn", levels=3, roofLevels=1, roof="hipped", pitch=25, wallColor="#bfb39a", roofColor="#2a2421"),
    1297324615: dict(landmark="hotel", levels=3, roof="gabled", pitch=22, wallColor="#3c3c3e", roofColor="#2b2d30"),
    # shopping / après-ski centre blocks on the main street: 2 storeys, glazed ground floor, low roofs
    # Zero Point (parody venue "Cafe Nolla"): dark vertical boards, three parallel gables facing the lift street, red
    # accents, lit name sign and the balcony (town.ts)  # (looks)
    385245599: dict(landmark="zeropoint", levels=2, roof="flat", wallColor="#2e2e30", roofColor="#2a2c2f",
                    was=dict(levels=2, roofLevels=0, height=7.4, roof="hipped", pitch=14, landmark="glass")),
    392939495: dict(landmark="glass", levels=2, roofLevels=1, roof="gabled", pitch=26, wallColor="#5b4636"),
    27718370: dict(landmark="glass", levels=2, roof="hipped", pitch=14, wallColor="#6e5440"),
    299638522: dict(landmark="glass", levels=1, height=5.4, roof="flat", wallColor="#b8b2a6", roofColor="#9a9c9e"),
    400419464: dict(levels=1, height=6.0, roof="flat", wallColor="#8f8a82"),
    385245598: dict(landmark="hall", levels=2, height=8.5, roof="gabled", pitch=12, wallColor="#3a2c24", roofColor="#2b2d30"),
    # gondola stations (big glazed halls; the base station building has a restaurant on top)
    394316246: dict(landmark="station", kind="commercial", levels=2, height=8.0, roof="gabled", pitch=16, wallColor="#5a5c5f", roofColor="#3b3e42"),
    27617502: dict(landmark="station", levels=3, roof="hipped", pitch=14, wallColor="#4a4038", roofColor="#34373b"),
    394316225: dict(landmark="station", levels=1, height=6.5, roof="gabled", pitch=14, wallColor="#5a5c5f", roofColor="#3b3e42"),
    394316247: dict(landmark="station", levels=1, height=6.5, roof="gabled", pitch=14, wallColor="#5a5c5f", roofColor="#3b3e42"),
    170492646: dict(landmark="station", kind="commercial", levels=2, height=7.0, roof="gabled", pitch=18, wallColor="#5a5c5f", roofColor="#3b3e42"),
    394316248: dict(landmark="station", levels=1, height=6.5, roof="gabled", pitch=14, wallColor="#5a5c5f", roofColor="#3b3e42"),
    378960979: dict(landmark="glass", levels=2, roof="gabled", pitch=18, wallColor="#4a3a2e"),
    # Levin tori (the square in front of the spawn hotel, user reference photo 2019): 4-5 storeys, low-pitched gables
    # with deep eaves and dark fascias, facades banded in warm brown timber / white panel / dark slate over a split-stone
    # ground floor, glass-panel balconies (town.ts `levintori`)  # (looks)
    262829640: dict(landmark="levintori", levels=5, roofLevels=0, height=16.1, roof="gabled", pitch=16, wallColor="#7a4a2a", roofColor="#2c2e31",
                    was=dict(levels=4, roofLevels=1, height=13.0, roof="hipped", pitch=26, landmark="hotel")),
    262829638: dict(landmark="levintori", levels=4, roofLevels=0, height=12.2, roof="gabled", pitch=16, wallColor="#7d4c2b", roofColor="#2c2e31",
                    was=dict(levels=2, roofLevels=0, height=6.4, roof="gabled", pitch=22.0, landmark=None)),
    262829639: dict(landmark="levintori", levels=4, roofLevels=0, height=12.8, roof="gabled", pitch=16, wallColor="#764828", roofColor="#2c2e31",
                    was=dict(levels=2, roofLevels=0, height=7.4, roof="hipped", pitch=14.0, landmark=None)),
    262829631: dict(landmark="levintori", levels=4, roofLevels=0, height=12.2, roof="gabled", pitch=16, wallColor="#7a4a2a", roofColor="#2c2e31",
                    was=dict(levels=2, roofLevels=0, height=6.4, roof="gabled", pitch=22.0, landmark=None)),
    # Old Pals (parody pub, corner of Keskuskuja; user reference photo 2023): 2.5 storeys, dark brown logs, wide steep gable
    # with deep white eaves, black-and-gold pub front, slate corner pier, white balconies (town.ts `oldpals`)  # (looks)
    392939477: dict(landmark="oldpals", levels=2, roofLevels=1, height=6.6, roof="gabled", pitch=40, wallColor="#4b3121", roofColor="#3a3c40", logs=True,
                    was=dict(levels=2, roofLevels=0, height=7.4, roof="gabled", pitch=15.5, logs=False, landmark=None)),
    # Bar Iihku (parody of the corner bar at the start of the pedestrian street; user reference photo 2023): 3 storeys,
    # steep gable with deep white eaves, falu-red timber over a stone-speckled white ground floor (town.ts `iihku`)  # (looks)
    392939450: dict(landmark="iihku", levels=3, roofLevels=0, height=8.9, roof="gabled", pitch=38, wallColor="#7a2620", roofColor="#3a3c40",
                    was=dict(levels=2, roofLevels=0, height=7.4, roof="gabled", pitch=15.6, landmark=None)),
}
# (looks) `was`: the appearance fields a landmark had before its (looks) rebuild. town.ts draws that old shape into a
# throwaway sink first so the village's shared random sequence (doors, icicles, trim, props) stays exactly as it was.


def h01(s: str, salt: str = "") -> float:
    """Deterministic 0..1 from the building id."""
    return int(hashlib.md5((s + salt).encode()).hexdigest()[:8], 16) / 0xFFFFFFFF


def pick(opts, u: float) -> str:
    tot = sum(w for w, _ in opts)
    x = u * tot
    for w, c in opts:
        x -= w
        if x < 0:
            return c
    return opts[-1][1]


def hexc(c) -> str:
    return "#" + "".join(f"{int(round(max(0, min(1, v)) * 255)):02x}" for v in c)


def poly_area(p) -> float:
    return abs(sum(p[i][0] * p[i - 1][1] - p[i - 1][0] * p[i][1] for i in range(len(p)))) / 2


def obb_dims(p):
    """Width and length of the minimum-area rectangle (hull-edge directions)."""
    best = None
    for i in range(len(p)):
        ax, az = p[i - 1]; bx, bz = p[i]
        l = math.hypot(bx - ax, bz - az)
        if l < 0.3:
            continue
        ux, uz = (bx - ax) / l, (bz - az) / l
        us = [x * ux + z * uz for x, z in p]; vs = [-x * uz + z * ux for x, z in p]
        a, b = max(us) - min(us), max(vs) - min(vs)
        if best is None or a * b < best[0] * best[1]:
            best = (a, b)
    if best is None:
        return 1.0, 1.0
    return min(best), max(best)


def sample_roof(ortho, pts):
    """Median colour inside the footprint, haze-corrected, snapped to a plausible roof colour. None if unsure."""
    pp = [((x + RAW_HALF) / ORTHO_RES, (z + RAW_HALF) / ORTHO_RES) for x, z in pts]
    xs = [p[0] for p in pp]; ys = [p[1] for p in pp]
    x0, y0 = max(0, int(min(xs)) - 1), max(0, int(min(ys)) - 1)
    x1, y1 = min(ortho.shape[1], int(max(xs)) + 2), min(ortho.shape[0], int(max(ys)) + 2)
    if x1 - x0 < 2 or y1 - y0 < 2:
        return None
    m = Image.new("L", ((x1 - x0) * 4, (y1 - y0) * 4), 0)
    ImageDraw.Draw(m).polygon([((x - x0) * 4, (y - y0) * 4) for x, y in pp], fill=255)
    m = np.asarray(m.resize((x1 - x0, y1 - y0), Image.BOX)) > 190   # pixels fully inside
    px = ortho[y0:y1, x0:x1][m].astype(np.float32)
    if len(px) < 3:
        return None
    lum = px.mean(1)
    veg = (px[:, 1] > px[:, 0] + 8) & (px[:, 1] > px[:, 2] + 2)      # trees overhanging the roof
    keep = px[(~veg) & (lum > 28)]
    if len(keep) < 3:
        return None
    c = np.clip((np.median(keep, 0) - HAZE) / (WHITE - HAZE), 0, 1)
    L = float(c.mean())
    r, g, b = c
    chroma = float(c.max() - c.min())
    if chroma > 0.09 and r > g + 0.05 and r > b + 0.06:
        name = "red" if r - g > 0.14 and L > 0.22 else "brown"
    elif chroma > 0.09 and g > r + 0.03 and g >= b:
        name = "green"
    elif chroma > 0.12 and b > r + 0.08:
        name = "bluegrey" if L < 0.4 else "grey"
    else:
        name = "black" if L < 0.3 else "charcoal" if L < 0.46 else "grey" if L < 0.66 else "lightgrey"
    base = np.array(ROOF_PAL[name])
    # keep a little of the measured brightness so neighbouring roofs differ
    k = np.clip((0.35 + L * 0.6) / (base.mean() + 0.2), 0.8, 1.25)
    return hexc(base * k), name


def num(t, k):
    try:
        return float(str(t.get(k, "")).split()[0].replace(",", "."))
    except (ValueError, IndexError):
        return None


def enrich_one(b, tags, ortho):
    bid = b["id"]
    wid = int(bid[1:]) if bid[1:].isdigit() else -1
    t = tags or {}
    pts = b["points"]
    area = poly_area(pts)
    width, length = obb_dims(pts)
    kind = b["kind"]
    btag = t.get("building", "yes")
    u = lambda salt: h01(bid, salt)  # noqa: E731

    lm = LANDMARKS.get(wid, {})
    if "kind" in lm:
        kind = b["kind"] = lm["kind"]

    # ---- storeys and loft
    lv = num(t, "building:levels")
    rl = num(t, "roof:levels")
    shed = btag in ("shed", "garage", "garages", "carport", "roof", "hut") or area < 22
    if lv:
        levels = max(1, int(round(lv)))
        roof_levels = int(round(rl)) if rl is not None else (1 if kind in ("cabin", "house") else 0)
    elif shed:
        levels, roof_levels = 1, 0
    elif kind == "cabin":
        levels, roof_levels = 1, (1 if area > 40 else 0)
    elif kind == "house":
        levels, roof_levels = (1, 1) if area < 170 or u("lv") < 0.55 else (2, 0)
    elif kind == "apartments":
        levels = 2 if area > 380 or u("lv") < 0.45 else 1
        roof_levels = 1 if levels == 1 or u("rl") < 0.5 else 0
    elif kind == "hotel":
        levels = 3 if area < 1200 else 4
        roof_levels = 1 if u("rl") < 0.5 else 0
    elif kind == "commercial":
        levels = 1 if area < 250 else 2
        roof_levels = 0
    else:
        levels, roof_levels = 1, 0
    levels = int(lm.get("levels", levels))
    roof_levels = int(lm.get("roofLevels", roof_levels))

    storey = {"hotel": 3.1, "commercial": 3.4, "industrial": 4.6}.get(kind, 2.9)
    if shed:
        height = 2.5 if btag in ("carport", "roof") else 2.6
    else:
        height = levels * storey + 0.6
    tag_h = num(t, "height")
    if tag_h and not lm.get("height"):
        height = max(2.4, tag_h - (2.5 if roof_levels else 0.5))
    height = float(lm.get("height", height))

    # ---- roof form and pitch
    shape_tag = t.get("roof:shape", "")
    big = area > 1400
    if btag in ("carport", "roof"):
        roof, pitch = "skillion", 8
    elif shed:
        roof, pitch = ("skillion", 12) if u("sk") < 0.45 else ("gabled", 24)
    elif kind == "cabin":
        roof, pitch = "gabled", 33 + u("p") * 9
    elif kind == "house":
        roof, pitch = ("hipped", 24) if (width > 10 and length / width < 1.3 and u("h") < 0.5) else ("gabled", 26 + u("p") * 8)
    elif kind == "apartments":
        roof, pitch = "gabled", 24 + u("p") * 8
    elif kind == "hotel":
        sq = length / max(width, 1) < 1.5
        roof = "hipped" if sq or u("h") < 0.35 else "gabled"
        pitch = 20 + u("p") * 8
    elif kind == "commercial":
        if big:
            roof, pitch = "flat", 0
        else:
            roof, pitch = ("gabled", 14 + u("p") * 8) if u("h") < 0.7 else ("hipped", 14)
    elif kind == "industrial":
        roof, pitch = ("gabled", 10 + u("p") * 6) if area < 900 else ("flat", 0)
    else:
        roof, pitch = "gabled", 25
    if roof_levels and roof in ("gabled", "hipped"):
        pitch = max(pitch, 33 + u("p2") * 7)   # usable loft needs a steeper roof
    if width > 14 and roof in ("gabled", "hipped"):
        pitch = min(pitch, 30 - min(8, (width - 14) * 0.5))   # wide blocks: tall roofs would tower over the walls
    shape_map = {"gabled": "gabled", "hipped": "hipped", "flat": "flat", "skillion": "skillion", "pyramidal": "pyramidal",
                 "half-hipped": "hipped", "gambrel": "gabled", "mansard": "hipped"}
    if shape_tag in shape_map:
        roof = shape_map[shape_tag]
        if roof == "flat":
            pitch = 0
    roof = lm.get("roof", roof)
    pitch = float(lm.get("pitch", pitch if roof != "flat" else 0))

    # ---- colours
    logs = kind == "cabin" and not shed and u("log") < 0.8
    if kind == "house" and area < 160 and u("log2") < 0.3:
        logs = True
    logs = bool(lm.get("logs", logs))
    wall = t.get("building:colour", "")
    if not wall.startswith("#") or len(wall) != 7:
        group = "log" if logs else kind if kind in WALLS else "other"
        wall = pick(WALLS[group], u("wall"))
    wall = lm.get("wallColor", wall)

    roof_col = None
    rtag = t.get("roof:colour", "")
    named = {"black": "#26282b", "grey": "#55585c", "gray": "#55585c", "red": "#7a2e22", "brown": "#4a3328", "green": "#3e4f3c"}
    if rtag.startswith("#") and len(rtag) == 7:
        roof_col = rtag
    elif rtag in named:
        roof_col = named[rtag]
    elif ortho is not None:
        s = sample_roof(ortho, pts)
        if s:
            roof_col = s[0]
    if not roof_col:
        roof_col = pick([(4, "#2b2d30"), (3, "#3a3d42"), (1, "#4a3328"), (1, "#6e2a22")], u("roof"))
    roof_col = lm.get("roofColor", roof_col)

    # terraced holiday houses ("rivitalo"): a long, narrow block gets one small gable per unit
    terrace = (kind in ("apartments", "house", "cabin") and roof == "gabled" and not lm and length >= 16
               and 6 <= width <= 13 and length / width >= 2.0 and levels <= 2)

    b["levels"] = levels
    b["height"] = round(height, 1)
    b["roofLevels"] = roof_levels
    b["roof"] = roof
    b["pitch"] = round(pitch, 1)
    b["roofColor"] = roof_col
    b["wallColor"] = wall
    if logs:
        b["logs"] = True
    else:
        b.pop("logs", None)
    if terrace:
        b["terrace"] = True
    else:
        b.pop("terrace", None)
    if lm.get("landmark"):
        b["landmark"] = lm["landmark"]
    else:
        b.pop("landmark", None)
    if lm.get("was"):  # (looks)
        b["was"] = lm["was"]
    else:
        b.pop("was", None)


def load_tags():
    d = json.loads((RAW / "levi_osm.json").read_text())
    return {e["id"]: e.get("tags", {}) for e in d["elements"] if e["type"] == "way" and "building" in e.get("tags", {})}


def load_ortho():
    return np.load(RAW / "ortho_2m.npy")


def enrich(buildings, tags=None, ortho=None):
    """Add appearance fields to building dicts in place (ids are 'b<osm way id>')."""
    if tags is None:
        tags = load_tags()
    if ortho is None:
        ortho = load_ortho()
    for b in buildings:
        bid = b["id"]
        wid = int(bid[1:]) if bid[1:].isdigit() else -1
        enrich_one(b, b.get("_tags") or tags.get(wid), ortho)


def main():
    path = OUT / "features.json"
    feats = json.loads(path.read_text())
    enrich(feats["buildings"])
    path.write_text(json.dumps(feats, ensure_ascii=False, separators=(",", ":")))
    from collections import Counter
    bs = feats["buildings"]
    print("buildings", len(bs))
    print("roof", Counter(b["roof"] for b in bs))
    print("levels", Counter((b["kind"], b["levels"]) for b in bs).most_common(14))
    print("terrace", sum(1 for b in bs if b.get("terrace")), "logs", sum(1 for b in bs if b.get("logs")),
          "landmarks", sum(1 for b in bs if b.get("landmark")))
    print("roof colours", Counter(b["roofColor"] for b in bs).most_common(8))


if __name__ == "__main__":
    main()
