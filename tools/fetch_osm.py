"""Download OpenStreetMap data (pistes, lifts, buildings, roads) for the play area.

Data: (c) OpenStreetMap contributors, ODbL. Output: data/raw/levi_osm.json
"""
import json
import pathlib
import ssl
import time
import urllib.parse
import urllib.request

import certifi
from pyproj import Transformer

from area import E0, E1, N0, N1

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "raw" / "levi_osm.json"
URL = "https://overpass-api.de/api/interpreter"

t = Transformer.from_crs(3067, 4326, always_xy=True)
lons, lats = zip(*[t.transform(e, n) for e in (E0, E1) for n in (N0, N1)])
bbox = f"{min(lats)},{min(lons)},{max(lats)},{max(lons)}"

query = f"""[out:json][timeout:120];
(
  way["piste:type"]({bbox});
  relation["piste:type"]({bbox});
  way["aerialway"]({bbox});
  way["building"]({bbox});
  way["highway"]({bbox});
  way["natural"="water"]({bbox});
  node["amenity"]({bbox});
  node["tourism"]({bbox});
);
out body; >; out skel qt;"""

data = urllib.parse.urlencode({"data": query}).encode()
for attempt in range(6):
    try:
        req = urllib.request.Request(URL, data=data, headers={"User-Agent": "LeviSimulator-dev"})
        with urllib.request.urlopen(req, timeout=180, context=ssl.create_default_context(cafile=certifi.where())) as r:
            body = r.read()
        json.loads(body)
        OUT.write_bytes(body)
        print("saved", OUT, len(body), "bytes")
        break
    except Exception as ex:  # noqa: BLE001
        print(f"retry {attempt + 1}: {ex}")
        time.sleep(5 * 2 ** attempt)
else:
    raise SystemExit("Overpass failed")
