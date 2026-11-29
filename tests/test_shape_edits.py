import math
import unittest

from atelier.guide import sewing_guide
from atelier.pattern import pattern
from atelier.shape_edits import validate_shape_edits


def handle(u, v, dx=0, dy=0, radius=12):
    return dict(u=u, v=v, dx=dx, dy=dy, radius=radius)


def parts(draft):
    return {p["id"]: p for p in draft["pieces"]}


class PaperAlterationsTest(unittest.TestCase):
    def test_local_hem_moves_stitching_marks_cut_and_layout_but_keeps_the_fold(self):
        original = pattern({"settings": {"pleats": True, "fabricFold": False}})
        project = {"settings": {"pleats": True, "fabricFold": False, "hem": 3,
                                "shapeEdits": {"front": [handle(0, 1, 2, 4)]}}}
        draft = pattern(project)
        before, after = parts(original)["front"], parts(draft)["front"]
        self.assertEqual(after["editBounds"], before["editBounds"])
        self.assertEqual(after["editSeam"], before["seam"])
        self.assertEqual(after["editMarks"], before["marks"])
        self.assertEqual(after["editGrain"], before["grain"])
        self.assertEqual(after["seam"][-1], [0, before["seam"][-1][1] + 4])
        self.assertEqual(after["points"][-1][0], 0)
        self.assertEqual(after["points"][0][0], 0)
        self.assertEqual(after["seam"][0], before["seam"][0])
        self.assertGreater(len(after["seam"]), len(before["seam"]))
        for i, (a, b) in enumerate(zip(after["seam"], after["seam"][1:])):
            if a[1] >= 57 and b[1] >= 57:
                x, y = after["points"][i]
                distance = ((x-a[0])*(b[1]-a[1]) - (y-a[1])*(b[0]-a[0])) / math.dist(a, b)
                self.assertAlmostEqual(distance, 3, places=4)
        self.assertEqual(parts(draft)["back"], parts(original)["back"])
        self.assertEqual(draft["panels"], original["panels"])
        self.assertNotEqual(draft["layout"]["signature"], original["layout"]["signature"])
        heights = [next(p["height"] for p in d["layout"]["placements"] if p["pieceId"] == "front") for d in (original, draft)]
        self.assertGreater(heights[1], heights[0])
        pleat = next(m for m in after["marks"] if m["type"] == "pleat")
        self.assertEqual(len(pleat["points"]), 3)
        self.assertGreater(pleat["guides"][0]["points"][-1][1], 57)
        self.assertIn("raccords", sewing_guide(project, draft)["steps"][0]["title"])

    def test_edits_sum_in_original_coordinates_and_manual_layout_goes_stale(self):
        base = pattern({})
        x, y = 1, 1
        project = {"settings": {"shapeEdits": {"front": [handle(x, y, 1.5, 0), handle(x, y, 0, 2)]},
                                "placement": {"base": base["layout"]["signature"], "moves": {}}}}
        before = parts(base)["front"]
        after = parts(pattern(project))["front"]
        self.assertIn([before["editBounds"][2] + 1.5, before["editBounds"][3] + 2], after["seam"])
        self.assertEqual(after["editHandles"], project["settings"]["shapeEdits"]["front"])
        self.assertAlmostEqual(after["grain"][0][0], after["grain"][1][0])
        self.assertTrue(pattern(project)["layout"]["placementStale"])

    def test_handed_templates_reflect_shared_edit_and_keep_independent_edit_on_one_leg(self):
        project = {"garment": "trousers", "patternId": "five-pocket-jeans",
                   "settings": {"shapeEdits": {"back-patch": [handle(0, 0, 1, .5)],
                                               "back-patch:left-leg": [handle(0, 1, 0, 1)]}}}
        draft = pattern(project)
        left, right = (parts(draft)["back-patch:" + leg + "-leg"] for leg in ("left", "right"))
        self.assertTrue(left["sourceMirrored"])
        self.assertFalse(right["sourceMirrored"])
        self.assertEqual(left["editHandles"], [handle(1, 0, -1, .5), handle(0, 1, 0, 1)])
        self.assertEqual(right["editHandles"], [handle(0, 0, 1, .5)])
        self.assertIn("raccords", sewing_guide(project, draft)["steps"][0]["title"])
        for piece in (left, right):
            self.assertNotEqual(piece["seam"], piece["editSeam"])
            self.assertEqual(piece["quantity"], 1)

    def test_dart_only_and_native_hem(self):
        base = pattern({"garment": "skirt"})
        p = parts(base)["front"]
        point = next(m for m in p["marks"] if m["type"] == "dart")["points"][1]
        x, y, mx, my = p["editBounds"]
        edit = handle((point[0]-x)/(mx-x), (point[1]-y)/(my-y), .2, .15, radius=1)
        result = parts(pattern({"garment": "skirt", "settings": {"shapeEdits": {"front": [edit]}}}))["front"]
        self.assertNotEqual(result["marks"], p["marks"])
        self.assertEqual(result["seam"], p["seam"])
        self.assertEqual(result["points"], p["points"])
        native = parts(pattern({"garment": "jacket"}))["topsleeve"]
        x, y, mx, my = native["editBounds"]
        px, py = native["seam"][0]
        edit = handle((px-x)/(mx-x), (py-y)/(my-y), .5, .5, radius=12)
        project = {"garment": "jacket", "settings": {"shapeEdits": {"topsleeve": [edit]}}}
        sleeve = parts(pattern(project))["topsleeve"]
        self.assertNotEqual(sleeve["points"], native["points"])
        self.assertEqual(sleeve["materialCuts"], native["materialCuts"])

    def test_rejects_impossible_geometry_and_interior_only_nudges(self):
        for h in [handle(.6, .55, 1, 0, 1), handle(1, 1, -20, -20, 2)]:
            with self.subTest(h=h), self.assertRaisesRegex(ValueError, "retouche"):
                pattern({"settings": {"shapeEdits": {"front": [h]}}})
        for key, bad in (("u", float("nan")), ("v", False), ("radius", 0), ("dx", 21)):
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate_shape_edits({"shapeEdits": {"front": [{**handle(0, 0), key: bad}]}})
        with self.assertRaises(ValueError):
            validate_shape_edits({"shapeEdits": {"front": [handle(.5, .5)] * 33}})
        inactive = parts(pattern({"settings": {"shapeEdits": {"front": [handle(.5, .5)]}}}))["front"]
        self.assertNotIn("editSeam", inactive)
