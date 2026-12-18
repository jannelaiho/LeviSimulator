"""Playable area in ETRS-TM35FIN (EPSG:3067), metres, read from the place config (places/<id>/place.json)."""
from place import PLACE

E0, E1 = PLACE["area"]["e0"], PLACE["area"]["e1"]
N0, N1 = PLACE["area"]["n0"], PLACE["area"]["n1"]
# game origin: x = E - CE, z = CN - N, at the centre of the raw download
CE, CN = (E0 + E1) / 2, (N0 + N1) / 2
