"""Playable area in ETRS-TM35FIN (EPSG:3067), metres, read from the place config (places/<id>/place.json)."""
from place import PLACE

E0, E1 = PLACE["area"]["e0"], PLACE["area"]["e1"]
N0, N1 = PLACE["area"]["n0"], PLACE["area"]["n1"]
