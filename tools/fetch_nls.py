"""Download NLS Finland 2 m DEM + colour orthophoto for the Levi area.

Data: (c) National Land Survey of Finland (Maanmittauslaitos), CC BY 4.0.
Reads NLS_API_KEY from ../.env. Output: data/raw/dem_2m.npy, data/raw/ortho_2m.npy
"""
import io
import ssl
import pathlib
import sys
import time
import urllib.request

import numpy as np
import certifi
import tifffile

from area import E0, E1, N0, N1

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
WCS = "https://avoin-karttakuva.maanmittauslaitos.fi/ortokuvat-ja-korkeusmallit/wcs/v2"
SSL = ssl.create_default_context(cafile=certifi.where())
TILE = 800  # metres per request
RES = 2.0   # metres per pixel for both layers


def api_key() -> str:
    for line in (ROOT / ".env").read_text().splitlines():
        if line.startswith("NLS_API_KEY="):
            return line.split("=", 1)[1].strip()
    sys.exit("NLS_API_KEY missing from .env")


def get(coverage: str, e0, e1, n0, n1, key: str, scale: float | None) -> np.ndarray:
    url = (f"{WCS}?service=WCS&version=2.0.1&request=GetCoverage&CoverageID={coverage}"
           f"&SUBSET=E({e0},{e1})&SUBSET=N({n0},{n1})&format=image/tiff&api-key={key}")
    if scale:
        url += f"&SCALEFACTOR={scale}"
    for attempt in range(5):
        try:
            with urllib.request.urlopen(url, timeout=120, context=SSL) as r:
                return tifffile.imread(io.BytesIO(r.read()))
        except Exception as ex:  # noqa: BLE001
            print(f"  retry {attempt + 1}: {ex}")
            time.sleep(2 ** attempt)
    raise RuntimeError(f"failed: {coverage} {e0},{n0}")


def fetch(coverage: str, out: str, scale: float | None, channels: int) -> None:
    if (RAW / out).exists():
        print(out, "already downloaded, skipping")
        return
    key = api_key()
    w = int((E1 - E0) / RES)
    h = int((N1 - N0) / RES)
    shape = (h, w, channels) if channels > 1 else (h, w)
    dtype = np.uint8 if channels > 1 else np.float32
    img = np.zeros(shape, dtype)
    px = int(TILE / RES)
    for n in range(N0, N1, TILE):
        for e in range(E0, E1, TILE):
            print(f"{coverage} E{e} N{n}")
            a = get(coverage, e, e + TILE, n, n + TILE, key, scale)
            a = a[:px, :px]
            row = int((N1 - (n + TILE)) / RES)  # image row 0 = north
            col = int((e - E0) / RES)
            img[row:row + a.shape[0], col:col + a.shape[1]] = a
    np.save(RAW / out, img)
    print("saved", out, img.shape)


if __name__ == "__main__":
    # Fetch from the NLS API only once: never re-download if the data already exists.
    RAW.mkdir(parents=True, exist_ok=True)
    if (RAW / "dem_2m.npy").exists() and (RAW / "ortho_2m.npy").exists():
        sys.exit("NLS data already downloaded (data/raw). Not fetching again.")
    fetch("korkeusmalli_2m", "dem_2m.npy", None, 1)
    fetch("ortokuva_vari", "ortho_2m.npy", 0.25, 3)
