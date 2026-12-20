#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
python3 -I - <<'PY'
import sys
sys.path.insert(0, ".")
from piste_runs import group_runs

def seg(i, ref="", name="", diff="easy", kind="downhill", pts=((0, 0), (0, 100))):
    d = {"id": f"piste{i}", "name": name, "type": kind, "difficulty": diff, "points": [list(p) for p in pts]}
    if ref:
        d["ref"] = ref
    return d

pistes = [
    seg(1, "7.1"), seg(2, "7.1", pts=((0, 100), (0, 250))),
    seg(3, "5.4;6.1", "Levi Black", "advanced"),
    seg(4, "6.1", diff="intermediate"),
    seg(5, "8-10", "Siirtymäreitti"),
    seg(6, "1-5;4.1", "Siirtymäreitti"),
    seg(7),
    seg(8, "N.1", kind="nordic"),
    seg(9, "7B.2"),
]
runs = {r["ref"]: r for r in group_runs(pistes)}
assert list(runs) == ["5.4", "6.1", "7.1", "7B.2"], list(runs)
assert runs["7.1"]["segments"] == ["piste1", "piste2"] and runs["7.1"]["length"] == 250
assert runs["7.1"]["id"] == "run7.1" and runs["7.1"]["color"] == "blue" and runs["7.1"]["name"] == "Run 7.1"
assert runs["5.4"]["name"] == "Levi Black" and runs["5.4"]["color"] == "black"
assert runs["6.1"]["segments"] == ["piste3", "piste4"]
assert all("piste5" not in r["segments"] and "piste6" not in r["segments"] for r in runs.values())
print("piste_runs ok")
PY
