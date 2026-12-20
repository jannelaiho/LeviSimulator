"""Hand-made corrections merged into the OSM-derived features by build_world.py, after the slope and village filter.
Levels and height travel as OSM-style tags so build_buildings.enrich honours them (height is the total, as in OSM).

places/<id>/overrides.json:
  buildings.add     extra footprints: {id "ob<n>", kind, points [[x, z], ...], levels?, height?}
  buildings.patch   OSM building id -> {kind?, levels?, height?}
  buildings.remove  OSM building ids to drop
  roads.add         extra roads: {id "or<n>", kind, width, points}
Positions are game metres. Ids are append-only and never reused.
"""
import json

from place import ROOT, PLACE_ID

BUILDING_KINDS = {"house", "cabin", "apartments", "hotel", "commercial", "industrial"}
ROAD_KINDS = {"main", "street", "service", "path", "track"}
PATCH_FIELDS = {"kind", "levels", "height"}


def load_overrides():
    path = ROOT / "places" / PLACE_ID / "overrides.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def _apply_fields(building, fields):
    if "kind" in fields:
        building["kind"] = fields["kind"]
    tags = dict(building.get("_tags") or {})
    if "levels" in fields:
        tags["building:levels"] = str(int(fields["levels"]))
    if "height" in fields:
        tags["height"] = str(float(fields["height"]))
    building["_tags"] = tags


def _check_points(item, minimum):
    pts = item.get("points")
    if not isinstance(pts, list) or len(pts) < minimum or any(len(p) != 2 for p in pts):
        raise ValueError(f"override {item.get('id')}: needs at least {minimum} [x, z] points")


def _area(pts):
    s = 0.0
    for i in range(len(pts)):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % len(pts)]
        s += x1 * z2 - x2 * z1
    return abs(s) / 2


def _check_new_ids(items, prefix, existing):
    seen = set(existing)
    for item in items:
        iid = item.get("id", "")
        if not iid.startswith(prefix) or iid in seen:
            raise ValueError(f"override id {iid!r} must start with {prefix!r} and be unique")
        seen.add(iid)


def apply_building_overrides(buildings, overrides, default_height):
    spec = overrides.get("buildings", {})
    by_id = {b["id"]: b for b in buildings}
    for bid in spec.get("remove", []):
        if bid not in by_id:
            raise ValueError(f"override removes unknown building {bid}")
    removed = set(spec.get("remove", []))
    for bid, fields in spec.get("patch", {}).items():
        if bid not in by_id:
            raise ValueError(f"override patches unknown building {bid}")
        if not fields or set(fields) - PATCH_FIELDS:
            raise ValueError(f"override patch {bid}: only {sorted(PATCH_FIELDS)} allowed")
        if fields.get("kind", "house") not in BUILDING_KINDS:
            raise ValueError(f"override patch {bid}: unknown kind {fields['kind']}")
        _apply_fields(by_id[bid], fields)
    out = [b for b in buildings if b["id"] not in removed]
    added = spec.get("add", [])
    _check_new_ids(added, "ob", by_id)
    for item in added:
        _check_points(item, 3)
        if item.get("kind") not in BUILDING_KINDS:
            raise ValueError(f"override {item['id']}: unknown kind {item.get('kind')}")
        pts = [[round(float(x), 1), round(float(z), 1)] for x, z in item["points"]]
        building = {"id": item["id"], "kind": item["kind"], "height": default_height[item["kind"]], "levels": 1,
                    "points": pts, "_tags": {}, "_area": _area(pts)}
        _apply_fields(building, {k: item[k] for k in ("levels", "height") if k in item})
        out.append(building)
    return out


def apply_road_overrides(roads, overrides):
    added = overrides.get("roads", {}).get("add", [])
    _check_new_ids(added, "or", [r["id"] for r in roads])
    for item in added:
        _check_points(item, 2)
        if item.get("kind") not in ROAD_KINDS:
            raise ValueError(f"override {item['id']}: unknown road kind {item.get('kind')}")
        roads.append({"id": item["id"], "kind": item["kind"], "width": float(item["width"]),
                      "points": [[round(float(x), 1), round(float(z), 1)] for x, z in item["points"]]})
    return roads
