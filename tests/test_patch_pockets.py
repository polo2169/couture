"""A patch pocket has one finished outline for the mannequin, the placement and the pattern."""
import unittest

from atelier.guide import sewing_guide
from atelier.patch_pockets import span_at
from atelier.pattern import pattern
from atelier.pdf_export import export_pdf

MODELS = [
    ("skirt", None), ("shirt", None), ("shirt", "band-blouse"), ("shirt", "overshirt"),
    ("trousers", None), ("trousers", "wide-trousers"), ("trousers", "five-pocket-jeans"),
    ("trousers", "chinos"), ("trousers", "dress-trousers"), ("jacket", "suit-jacket"),
]


def project(garment, model=None, profile="femme", **settings):
    return {"garment": garment, "profile": profile, "settings": {"pocket": True, **settings},
            **({"patternId": model} if model else {})}


class PatchPocketTests(unittest.TestCase):
    def test_sewn_outline_and_marks_match_for_each_base_and_profile(self):
        for garment, model in MODELS:
            if garment == "jacket":
                continue  # its matched lining, facing and split marks are tested below.
            for profile in ("femme", "homme", "enfant"):
                p = project(garment, model, profile)
                stock = pattern(p)
                spec = stock["patchPocket"]
                for shape in ("square", "round", "point"):
                    with self.subTest(garment=garment, model=model, profile=profile, shape=shape):
                        config = {"shape": shape, "x": spec["x"] - .35, "y": spec["y"] + 1,
                                  "width": spec["width"] - .75, "height": spec["height"] - 1.25}
                        p["settings"]["patchPocket"] = config
                        r = pattern(p)
                        parts = {v["id"]: v for v in r["pieces"]}
                        design = r["patchPocket"]
                        self.assertEqual(design["shape"], shape)
                        outline = design["outline"]
                        top = outline[0]
                        piece = parts.get("back-patch", parts.get("pocket"))
                        self.assertEqual([list(map(lambda n: round(n, 5), (x - top[0], y - top[1])))
                                          for x, y in outline], piece["seam"])
                        self.assertAlmostEqual((top[0] + outline[1][0]) / 2, config["x"], places=4)
                        self.assertAlmostEqual(max(y for _, y in outline) - top[1], config["height"], places=4)
                        self.assertTrue(any(mark["points"] == outline + [top]
                                            for mark in parts[design["target"]]["marks"]))
                        steps = sewing_guide(p, r)["steps"]
                        self.assertTrue(all(set(s["pieces"]) <= parts.keys() for s in steps))
                        self.assertIn("cm finis", " ".join(s["text"] for s in steps))

    def test_switching_a_welt_changes_the_cutting_list_and_guide(self):
        for model in ("chinos", "dress-trousers"):
            p = project("trousers", model)
            original = pattern(p)
            self.assertEqual(original["patchPocket"]["shape"], "welt")
            self.assertIn("rearWelt", original["style"])
            custom = project("trousers", model, patchPocket={"shape": "point"})
            r = pattern(custom)
            self.assertNotIn("rearWelt", r["style"])
            self.assertEqual(r["style"]["rearPatchPocket"], r["patchPocket"]["outline"])
            ids = {p["id"] for p in r["pieces"]}
            self.assertIn("back-patch", ids)
            self.assertTrue({"rear-welt", "rear-bag-short", "rear-bag-long"}.isdisjoint(ids))
            self.assertIn("pocket-entry-bag", ids)
            titles = " ".join(s["title"] for s in sewing_guide(custom, r)["steps"])
            self.assertIn("Plaquer les deux poches dos", titles)
            self.assertNotIn("passepoil", titles)
            self.assertNotIn("rivets", titles)
            self.assertEqual(pattern(p), original)

    def test_jacket_pockets_cross_princess_seam_and_line_up_with_their_lining(self):
        for profile in ("homme", "femme", "enfant"):
            for shape in ("round", "square", "point"):
                with self.subTest(profile=profile, shape=shape):
                    p = project("jacket", "suit-jacket", profile, patchPocket={"shape": shape})
                    r = pattern(p)
                    parts = {v["id"]: v for v in r["pieces"]}
                    spec = r["patchPocket"]
                    self.assertEqual(spec["outline"][:2], r["style"]["waistPocket"])
                    left = parts["pocket"]["seam"]
                    right = parts["pocketLining"]["seam"]
                    self.assertEqual(left[2:], right[2:])
                    self.assertAlmostEqual(left[0][1], -right[0][1], places=4)
                    for pid in ("front", "side"):
                        marks = [m["points"] for m in parts[pid]["marks"] if m["type"] == "pocket-position"]
                        self.assertTrue(marks)
                        for line in marks:
                            for x, y in line:
                                low, high = span_at(parts[pid]["seam"], y)
                                self.assertLessEqual(low - .002, x)
                                self.assertLessEqual(x, high + .002)
                    self.assertIn("pocketLining", {t["pieceId"] for m in r["materialLayouts"] for t in m["layout"]["placements"]})
        self.assertTrue(export_pdf(p).startswith(b"%PDF-"))

    def test_construction_limits_and_splitting_the_host_panel(self):
        for config in ({"shape": "triangle"}, {"width": float("nan")}, {"width": False}, {"height": 0},
                       {"x": 45}, {"y": 55}, {"unknown": 3}):
            with self.subTest(config=config), self.assertRaises(ValueError):
                pattern(project("skirt", patchPocket=config))
        for enabled in (True, False):
            p = project("skirt", patchPocket={"shape": "round", "width": 8, "height": 8, "x": 14, "y": 9},
                        pocket=enabled, cut={"panel": "front", "centerY": 33, "sideY": 34})
            r = pattern(p)
            upper = next(x for x in r["pieces"] if x["id"] == "front-upper")
            self.assertEqual(any(m["type"] == "pocket-position" for m in upper["marks"]), enabled)
            self.assertEqual("patchPocket" in r, enabled)
        p["settings"].update(pocket=True, cut={"panel": "front", "centerY": 12, "sideY": 13})
        with self.assertRaisesRegex(ValueError, "traverse le repère"):
            pattern(p)
        self.assertNotIn("patchPocket", pattern(project("waistcoat")))
