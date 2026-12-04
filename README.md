# Levi Simulator

A comedic browser game about a ski trip to Levi, Finnish Lapland. You ski by day, do après-ski, and party at night.
The terrain, slopes, lifts and the town of Sirkka are built from real open map data.

## Run
```
cd game && npm install && npm run dev
```

## Data pipeline
```
cd tools
python3 -m venv .venv && .venv/bin/pip install numpy pillow pyproj tifffile imagecodecs certifi
.venv/bin/python fetch_nls.py    # ONE-TIME download (needs NLS_API_KEY in ../.env); never re-run
.venv/bin/python fetch_osm.py    # OpenStreetMap extract
.venv/bin/python build_world.py  # -> game/public/world/
```

## Attribution
- Elevation model and orthophotos: © National Land Survey of Finland (Maanmittauslaitos), CC BY 4.0
- Map data: © OpenStreetMap contributors, ODbL

## Deploy (Cloudflare)
```
cd game && npm run build && npx wrangler deploy
```
Live: https://levi-simulator.tirehill.workers.dev
