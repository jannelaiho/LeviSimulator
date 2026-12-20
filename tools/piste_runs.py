"""Group downhill piste segments into the resort's named runs.

A segment's OSM ref lists one or more run refs separated by ";" (for example "5.4;6.1"). Each ref is a run, and a
run's id is "run" plus its ref, so ids stay stable across rebuilds. Segments named "Siirtymäreitti" (transfer route)
or with a range ref such as "8-10" are connectors, not runs.

Usage: python3 tools/piste_runs.py   (adds "runs" to game/public/world/features.json in place; build_world.py does the same)
"""
import json
import pathlib
from collections import Counter

from place import PLACE

CONNECTOR_NAME = "Siirtymäreitti"
COLOR = {"novice": "green", "easy": "blue", "intermediate": "red", "advanced": "black", "expert": "black",
         "freeride": "orange", "unknown": "grey"}


def run_refs(piste):
    if piste.get("type") != "downhill" or piste.get("name") == CONNECTOR_NAME:
        return []
    return [r for r in (x.strip() for x in piste.get("ref", "").split(";")) if r and "-" not in r]


def seg_len(points):
    return sum(((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5 for a, b in zip(points, points[1:]))


def ref_order(ref):
    head, _, tail = ref.partition(".")
    digits = "".join(c for c in head if c.isdigit())
    return (0, int(digits), head, tail) if digits else (1, 0, head, tail)


def group_runs(pistes):
    by_ref = {}
    for p in pistes:
        for r in run_refs(p):
            by_ref.setdefault(r, []).append(p)
    runs = []
    for r in sorted(by_ref, key=ref_order):
        segs = by_ref[r]
        names = Counter(p["name"] for p in segs if p.get("name"))
        diff = Counter(p["difficulty"] for p in segs).most_common(1)[0][0]
        runs.append({"id": f"run{r}", "ref": r, "name": names.most_common(1)[0][0] if names else f"Run {r}",
                     "difficulty": diff, "color": COLOR[diff], "segments": [p["id"] for p in segs],
                     "length": round(sum(seg_len(p["points"]) for p in segs))})
    return runs


if __name__ == "__main__":
    path = pathlib.Path(__file__).resolve().parent.parent / "game" / "public" / PLACE["world"] / "features.json"
    feats = json.load(open(path))
    feats["runs"] = group_runs(feats["pistes"])
    path.write_text(json.dumps(feats, ensure_ascii=False, separators=(",", ":")))
    print("runs", len(feats["runs"]))
