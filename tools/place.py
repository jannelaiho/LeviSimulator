"""Loads the place config: places/<id>/place.json, id from the PLACE environment variable (default levi)."""
import json
import os
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
PLACE_ID = os.environ.get("PLACE", "levi")
PLACE = json.loads((ROOT / "places" / PLACE_ID / "place.json").read_text(encoding="utf-8"))
