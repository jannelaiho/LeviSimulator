"""(audit) Add OSM-derived fields to an existing features.json without regenerating anything else.

Adds, keyed by the existing ids (nothing is reordered or renumbered):
  pistes[].ref, pistes[].lit   OSM ref / piste:ref and lit=yes|no (absent when OSM has no tag)
  roads[].name                 OSM street name (absent when unnamed)
  lifts[].ref, lifts[].label   official lift ref (OSM ref) and the short name used on the resort's piste map
  runs[]                       pistes grouped into the resort's named runs (tools/piste_runs.py)
  busStops[], taxiStands[]     from data/raw/levi_busstops_osm.json (OSM bus_stop / taxi nodes, ODbL)

Inputs : data/raw/levi_osm.json, data/raw/levi_busstops_osm.json, game/public/world/features.json
Output : game/public/world/features.json (in place). Pure Python (no pyproj); never calls any API.
Usage  : python3 tools/augment_features.py      (build_world.py also calls augment() before it writes)
"""
import json
import math
import pathlib

from area import CE, CN
from piste_runs import group_runs
from place import PLACE

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "game" / "public" / PLACE["world"]
HALF = PLACE["area"]["playSize"] / 2

# Short lift names as printed on the official 2026-27 piste map (refs come from OSM `ref`).
LIFT_LABEL = {
    "Gondoli 2000": "Gondoli2000", "Express gondoli": "Express", "North tuolihissi": "North",
    "South tuolihissi": "South", "Levi West": "West",
}
# official map ref where OSM has none
LIFT_REF = {"Etelä": "8"}

# ---- EPSG:4326 -> EPSG:3067 (ETRS-TM35FIN: GRS80, lon0 27 E, k0 0.9996, FE 500000), Krueger series
_a = 6378137.0
_f = 1 / 298.257222101
_n = _f / (2 - _f)
_A = _a / (1 + _n) * (1 + _n ** 2 / 4 + _n ** 4 / 64)
_al = (_n / 2 - 2 * _n ** 2 / 3 + 5 * _n ** 3 / 16, 13 * _n ** 2 / 48 - 3 * _n ** 3 / 5, 61 * _n ** 3 / 240)
_c = 2 * math.sqrt(_n) / (1 + _n)


def to_game(lat: float, lon: float) -> tuple[float, float]:
    phi, dl = math.radians(lat), math.radians(lon - 27.0)
    t = math.sinh(math.atanh(math.sin(phi)) - _c * math.atanh(_c * math.sin(phi)))
    xi = math.atan(t / math.cos(dl))
    eta = math.atanh(math.sin(dl) / math.sqrt(1 + t * t))
    e = 500000 + 0.9996 * _A * (eta + sum(a * math.cos(2 * j * xi) * math.sinh(2 * j * eta) for j, a in enumerate(_al, 1)))
    n = 0.9996 * _A * (xi + sum(a * math.sin(2 * j * xi) * math.cosh(2 * j * eta) for j, a in enumerate(_al, 1)))
    return e - CE, CN - n


def augment(feats: dict) -> dict:
    osm = json.load(open(RAW / "levi_osm.json"))["elements"]
    ways = {e["id"]: e.get("tags", {}) for e in osm if e["type"] == "way"}

    def wid(s: str, prefix: str) -> int | None:
        try:
            return int(s[len(prefix):])
        except ValueError:
            return None

    for p in feats["pistes"]:
        t = ways.get(wid(p["id"], "piste"), {})
        ref = t.get("ref") or t.get("piste:ref")
        if ref:
            p["ref"] = ref
        lit = t.get("lit") or t.get("piste:lit")
        if lit in ("yes", "no"):
            p["lit"] = lit == "yes"
    for r in feats["roads"]:
        name = ways.get(wid(r["id"], "r"), {}).get("name")
        if name:
            r["name"] = name
    for lf in feats["lifts"]:
        t = ways.get(wid(lf["id"], "lift"), {})
        ref = t.get("ref") or LIFT_REF.get(lf["name"])
        if ref:
            lf["ref"] = ref
            lf["label"] = LIFT_LABEL.get(lf["name"], lf["name"])

    # Downhill piste ways in the raw OSM that the current features.json lacks (G.2 Levi Black, the World Cup slope, and
    # a G.1 connector): appended with their OSM ids, so every existing entry keeps its index and id.
    nodes = {e["id"]: (e["lat"], e["lon"]) for e in osm if e["type"] == "node" and "lat" in e}
    rel_name = {}
    for r in osm:
        if r["type"] == "relation" and r.get("tags", {}).get("piste:type") and r["tags"].get("name"):
            for m in r.get("members", []):
                if m["type"] == "way":
                    rel_name.setdefault(m["ref"], r["tags"]["name"].replace(" SL", ""))
    have = {p["id"] for p in feats["pistes"]}
    for e in osm:
        t = e.get("tags", {})
        if e["type"] != "way" or t.get("piste:type", "").split(";")[0] != "downhill" or f"piste{e['id']}" in have:
            continue
        pts = [to_game(*nodes[n]) for n in e.get("nodes", []) if n in nodes]
        if len(pts) < 2 or not any(abs(x) <= HALF and abs(z) <= HALF for x, z in pts) or e["nodes"][0] == e["nodes"][-1]:
            continue
        diff = t.get("piste:difficulty", "unknown")
        if diff not in ("novice", "easy", "intermediate", "advanced", "expert", "freeride"):
            diff = "unknown"
        p = {"id": f"piste{e['id']}", "name": rel_name.get(e["id"]) or t.get("name") or "", "type": "downhill", "difficulty": diff,
             "area": False, "points": [[round(x, 1), round(z, 1)] for x, z in pts]}
        if t.get("ref") or t.get("piste:ref"):
            p["ref"] = t.get("ref") or t.get("piste:ref")
        if t.get("lit") in ("yes", "no"):
            p["lit"] = t["lit"] == "yes"
        if p.get("ref") == "G.2":
            p["name"] = "Levi Black"
        feats["pistes"].append(p)

    stops, taxis = [], []
    src = RAW / "levi_busstops_osm.json"
    if src.exists():
        for e in json.load(open(src))["elements"]:
            t = e.get("tags", {})
            x, z = to_game(e["lat"], e["lon"])
            if abs(x) > HALF or abs(z) > HALF:
                continue
            if t.get("highway") == "bus_stop":
                stops.append({"id": f"bus{e['id']}", "name": t.get("name", ""), "x": round(x, 1), "z": round(z, 1),
                              "shelter": t.get("shelter") == "yes"})
            elif t.get("amenity") == "taxi":
                taxis.append({"id": f"taxi{e['id']}", "x": round(x, 1), "z": round(z, 1)})
    feats["busStops"] = stops
    feats["taxiStands"] = taxis
    feats["runs"] = group_runs(feats["pistes"])
    return feats


if __name__ == "__main__":
    path = OUT / "features.json"
    feats = augment(json.load(open(path)))
    path.write_text(json.dumps(feats, ensure_ascii=False, separators=(",", ":")))
    print("pistes ref", sum("ref" in p for p in feats["pistes"]), "lit", sum("lit" in p for p in feats["pistes"]),
          "roads named", sum("name" in r for r in feats["roads"]), "lift refs", sum("ref" in l for l in feats["lifts"]),
          "bus stops", len(feats["busStops"]), "taxi", len(feats["taxiStands"]))
