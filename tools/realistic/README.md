# Realistic style: how the assets were made

Prototype scripts, kept as they ran (paths under `/tmp` are scratch folders). They write `game/public/realistic/` and `game/src/realistic/reindeerMesh.ts`.

| Asset | Source | Licence |
|---|---|---|
| Body shapes, face targets, skin, eye, brow, lash and hair pictures | MakeHuman core assets (Data Collection AB, Joel Palmius, Jonas Hauquier), read from the npm package `ara3d-data` 1.4.0 | CC0 1.0 |
| Jacket, trousers, hat, helmet, goggles, gloves, boots, reindeer | Made for this project by these scripts | Project |
| Fabric, snow, wood, spruce, fire, sky | Computed in the game's own shaders and code, no pictures | Project |

Tools only, nothing of theirs ships: Blender's `bpy` (cloth simulation, remeshing, baked shade), scikit-image, scipy.

`WHO=guide` before `garment.py pants f`, `jacket.py f` and `LV=1 assemble.py f` builds the snowmobile guide the player is drawn as (`person-guide`); `WHO=mech` with `m` builds an older lift mechanic that is not in the game. `shoot-round2.mjs` takes the round two pictures.

Order: `garment.py`, `jacket.py`, then `assemble.py m|f` with `LV=1` (player), `LV=0` (near people) or `FAR=1 LV=0` (crowd); `reindeer.py` stands alone.
