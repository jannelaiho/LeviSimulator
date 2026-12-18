#!/bin/sh
# One command to rebuild a place's world data and the game bundle: tools/build_place.sh [place id] (default levi).
# Needs data/raw/dem_2m.npy and ortho_2m.npy (fetched once with tools/fetch_nls.py by the owner) and the tools venv.
set -eu
cd "$(dirname "$0")/.."
PLACE="${1:-${PLACE:-levi}}"
export PLACE
[ -f "places/$PLACE/place.json" ] || { echo "build_place: no places/$PLACE/place.json" >&2; exit 2; }
[ -f data/raw/dem_2m.npy ] || { echo "build_place: data/raw/dem_2m.npy is missing; the owner fetches NLS data first" >&2; exit 2; }
PY=tools/.venv/bin/python
[ -x "$PY" ] || PY=python3
[ -f data/raw/levi_osm.json ] || "$PY" tools/fetch_osm.py
"$PY" tools/build_world.py
"$PY" tools/build_buildings.py
"$PY" tools/build_lakes.py
(cd game && npm run build)
