import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from map_overrides import apply_building_overrides, apply_road_overrides, load_overrides  # noqa: E402

HEIGHTS = {"house": 5.5, "cabin": 4.5, "apartments": 9, "hotel": 13, "commercial": 7, "industrial": 4.5}
try:
    import numpy as np
    from build_buildings import enrich
    BLANK = np.zeros((3200, 3200, 3), dtype=np.uint8)
except ImportError:
    enrich = None
SQUARE = [[0, 0], [10, 0], [10, 8], [0, 8]]


def osm(bid="b1"):
    return {"id": bid, "kind": "house", "height": 5.5, "levels": 1, "points": SQUARE}


class OverrideTests(unittest.TestCase):
    def test_add_building_gets_defaults(self):
        out = apply_building_overrides([osm()], {"buildings": {"add": [{"id": "ob1", "kind": "hotel", "points": SQUARE}]}}, HEIGHTS)
        added = out[-1]
        self.assertEqual((added["id"], added["kind"], added["_tags"]), ("ob1", "hotel", {}))
        self.assertEqual(added["_area"], 80)

    @unittest.skipUnless(enrich, "numpy and Pillow are not installed")
    def test_levels_set_height(self):
        out = apply_building_overrides([], {"buildings": {"add": [{"id": "ob1", "kind": "house", "levels": 2, "points": SQUARE}]}}, HEIGHTS)
        self.assertEqual(out[0]["_tags"], {"building:levels": "2"})
        enrich([out[0]], tags={}, ortho=BLANK)
        self.assertEqual(out[0]["levels"], 2)

    def test_patch_and_remove(self):
        out = apply_building_overrides([osm("b1"), osm("b2")], {"buildings": {"patch": {"b1": {"kind": "cabin"}}, "remove": ["b2"]}}, HEIGHTS)
        self.assertEqual([(b["id"], b["kind"]) for b in out], [("b1", "cabin")])

    @unittest.skipUnless(enrich, "numpy and Pillow are not installed")
    def test_patch_levels_survive_enrich(self):
        out = apply_building_overrides([osm()], {"buildings": {"patch": {"b1": {"levels": 3}}}}, HEIGHTS)
        enrich(out, tags={}, ortho=BLANK)
        self.assertEqual(out[0]["levels"], 3)

    def test_rejects_bad_input(self):
        bad = [
            {"buildings": {"remove": ["b9"]}},
            {"buildings": {"patch": {"b9": {"kind": "cabin"}}}},
            {"buildings": {"patch": {"b1": {"colour": "red"}}}},
            {"buildings": {"add": [{"id": "ob1", "kind": "castle", "points": SQUARE}]}},
            {"buildings": {"add": [{"id": "ob1", "kind": "house", "points": SQUARE[:2]}]}},
            {"buildings": {"add": [{"id": "b1", "kind": "house", "points": SQUARE}]}},
            {"buildings": {"add": [{"id": "ob1", "kind": "house", "points": SQUARE}] * 2}},
        ]
        for spec in bad:
            with self.subTest(spec=spec), self.assertRaises(ValueError):
                apply_building_overrides([osm()], spec, HEIGHTS)

    def test_roads(self):
        roads = apply_road_overrides([{"id": "r1"}], {"roads": {"add": [{"id": "or1", "kind": "path", "width": 2, "points": [[0, 0], [5, 5]]}]}})
        self.assertEqual([r["id"] for r in roads], ["r1", "or1"])
        with self.assertRaises(ValueError):
            apply_road_overrides([], {"roads": {"add": [{"id": "r2", "kind": "path", "width": 2, "points": [[0, 0], [5, 5]]}]}})

    def test_shipped_file_is_valid(self):
        overrides = load_overrides()
        apply_building_overrides([], {"buildings": {"add": overrides.get("buildings", {}).get("add", [])}}, HEIGHTS)
        apply_road_overrides([], overrides)


if __name__ == "__main__":
    unittest.main()
