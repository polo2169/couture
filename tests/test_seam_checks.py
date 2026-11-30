import copy
from math import dist
import unittest
from unittest.mock import patch

from atelier.pattern import pattern
from atelier import pdf_export


def handle(u, v, dx, dy, radius):
    return dict(u=u, v=v, dx=dx, dy=dy, radius=radius)


def indexes(draft):
    return ({p["id"]: p for p in draft["pieces"]}, {r["id"]: r for r in draft["seamChecks"]})


def run(points):
    return sum(dist(a, b) for a, b in zip(points, points[1:]))


class SeamAssemblyTests(unittest.TestCase):
    def shirt(self, model=None):
        p = {"garment": "shirt", "settings": {"sleeveCapEase": 1.5, "shapeEdits": {
            "front": [handle(0, .12, 0, 2, 12), handle(.85, .15, 1.5, 1, 10)],
            "sleeve": [handle(.28, .08, .3, .7, 8)],
            "stand": [handle(.75, 1, 0, .6, 6)]}}}
        if model:
            p["patternId"] = model
        return p

    def test_correct_after_retouch_each_half_and_balance_mark_without_losing_existing_handles(self):
        for model in (None, "overshirt", "band-blouse"):
            with self.subTest(model=model):
                p = self.shirt(model)
                before = pattern(p)
                b, r = indexes(before)
                self.assertFalse(r["neck"]["ok"])
                self.assertFalse(r["armhole"]["ok"])
                self.assertGreater(abs(r["neck"]["deltaCm"]), 1)
                edited = copy.deepcopy(p)
                edited["settings"]["seamMatches"] = ["neck", "armhole"]
                a, rows = indexes(pattern(edited))
                for key in ("armhole", "neck"):
                    self.assertTrue(rows[key]["ok"] and rows[key]["active"])
                for seg in rows["armhole"]["sections"]:
                    self.assertAlmostEqual(seg["mateCm"]-seg["referenceCm"], .75, delta=.01)
                    self.assertAlmostEqual(seg["mateNotchCm"], seg["expectedNotchCm"], delta=.01)
                    self.assertAlmostEqual(seg["mateCm"]-seg["mateNotchCm"],
                                           seg["referenceCm"]-seg["referenceNotchCm"], delta=.01)
                for key in ("stand", "sleeve"):
                    self.assertNotEqual(b[key]["seam"], a[key]["seam"])
                    self.assertNotEqual(b[key]["points"], a[key]["points"])
                    self.assertEqual(a[key]["editHandles"], p["settings"]["shapeEdits"][key])
                self.assertEqual(b["front"], a["front"])
                if model != "band-blouse":
                    self.assertNotEqual(b["collar"]["points"], a["collar"]["points"])
                self.assertEqual(pattern(p), before)

    def test_yoke_includes_both_sewn_sections_even_with_a_retouch_only_on_the_lower_section(self):
        p = {"garment":"shirt", "patternId":"band-blouse", "settings":{}}
        blocks, rows = indexes(pattern(p))
        rear = blocks["back"]
        i = rear["stitchRanges"]["armhole"][1]
        x, y = rear["seam"][i]
        x0, y0, x1, y1 = rear["editBounds"]
        p["settings"]["shapeEdits"] = {"back": [handle((x-x0)/(x1-x0), (y-y0)/(y1-y0), 1.5, 1, 7)]}
        changed, checks = indexes(pattern(p))
        arms = checks["armhole"]["sections"]
        length = 0
        for pid in ("back-yoke","back"):
            a, b = changed[pid]["stitchRanges"]["armhole"]
            length += run(changed[pid]["seam"][a:b+1])
        self.assertAlmostEqual(arms[1]["referenceCm"], length, places=2)
        self.assertEqual(arms[0], rows["armhole"]["sections"][0])
        self.assertFalse(checks["armhole"]["ok"])
        p["settings"]["seamMatches"] = ["armhole"]
        self.assertTrue(indexes(pattern(p))[1]["armhole"]["ok"])

    def test_printed_geometry_includes_each_accepted_correction(self):
        project = self.shirt()
        project["settings"]["seamMatches"] = ["neck", "armhole"]
        pieces, _ = indexes(pattern(project))
        with patch.object(pdf_export, "_sheets", wraps=pdf_export._sheets) as draw:
            self.assertTrue(pdf_export.export_pdf(project).startswith(b"%PDF-"))
        printed = {call.args[2]["id"]: call.args[2] for call in draw.call_args_list}
        for key in ("collar", "stand", "sleeve"):
            for field in ("seam", "points", "marks"):
                self.assertEqual(printed[key][field], pieces[key][field])

    def test_sides_of_split_skirt_and_separate_legs_are_measured_independently(self):
        skirt = {"settings": {"cut":{"panel":"front","centerY":30,"sideY":28},
                              "shapeEdits":{"front-lower":[handle(.96, 1, 0, 2, 8)]}}}
        self.assertFalse(indexes(pattern(skirt))[1]["side"]["ok"])
        for model in ("five-pocket-jeans", "chinos", "dress-trousers"):
            p = {"garment":"trousers", "patternId":model,"settings":{}}
            _, checks = indexes(pattern(p))
            self.assertTrue(checks["side"]["ok"] and checks["inseam"]["ok"])
            p["settings"]["shapeEdits"] = {"front:left-leg":[handle(.95, 1, 0, 3, 14)]}
            _, checks = indexes(pattern(p))
            self.assertFalse(checks["side:left-leg"]["ok"])
            self.assertTrue(checks["side:right-leg"]["ok"])

    def test_invalid_inputs_are_rejected(self):
        for invalid in ("neck", ["unknown"], ["neck","neck"], [42], [{}]):
            with self.assertRaises(ValueError):
                pattern({"garment":"shirt", "settings":{"seamMatches":invalid}})
        for invalid in (-.1, 4.1, "1", True):
            with self.assertRaises(ValueError):
                pattern({"garment":"shirt", "settings":{"sleeveCapEase":invalid}})
