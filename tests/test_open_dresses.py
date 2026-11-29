"""Seam lengths, cut quantities and real assembly instructions for the open-neck dresses."""
import math
import unittest

from atelier.guide import sewing_guide
from atelier.pattern import pattern
from atelier.pdf_export import export_pdf, export_guide_pdf


def walk(points):
    return sum(math.dist(a, b) for a, b in zip(points, points[1:]))


def draft(model, profile="femme", settings=None, measures=None):
    return pattern({"garment": "dress", "patternId": model, "profile": profile,
                    "settings": settings or {}, "measures": measures or {}})


class OpenDressTests(unittest.TestCase):
    def test_strap_strip_matches_the_anchor_and_bust_lining(self):
        for profile in ("femme", "homme", "enfant"):
            with self.subTest(profile=profile):
                d = draft("strappy-dress", profile, {"strapWidth": 1.8, "strapLength": 22})
                pcs = {p["id"]: p for p in d["pieces"]}
                strap = pcs["strap"]
                self.assertEqual(strap["quantity"], 2)
                xs, ys = zip(*strap["points"])
                self.assertAlmostEqual(max(xs) - min(xs), 4 * 1.8)
                self.assertAlmostEqual(max(ys) - min(ys), 22 + 2)
                for pid in ("front", "back"):
                    top = d["style"][pid + "TopEdge"]
                    seam = pcs[pid]["seam"][:len(top)]
                    self.assertEqual(seam, pcs["lining-" + pid]["seam"][:len(top)])
                    anchor = next(m["points"] for m in pcs[pid]["marks"] if m["type"] == "strap")
                    self.assertAlmostEqual(walk(anchor), 1.8)
                    self.assertTrue(all(pt in seam for pt in anchor))
                linear_zip = next(m["points"] for m in pcs["back"]["marks"] if m["type"] == "zip")
                self.assertAlmostEqual(walk(linear_zip), d["style"]["zipLength"], places=4)
                self.assertEqual({p["pieceId"] for p in d["materialLayouts"][0]["layout"]["placements"]},
                                 {"lining-front", "lining-back"})
                longer = draft("strappy-dress", profile, {"strapLength": 26})
                self.assertGreater(longer["style"]["frontStrapY"], d["style"]["frontStrapY"])
                self.assertGreater(longer["style"]["backStrapY"], d["style"]["backStrapY"])

    def test_princess_seams_boning_and_ungathered_skirt_match(self):
        for profile, bust_y in (("femme", 27.5), ("homme", 28), ("enfant", 20)):
            with self.subTest(profile=profile):
                d = draft("strapless-dress", profile, {"pocket": True}, {"hpsToBust": bust_y})
                pcs = {p["id"]: p for p in d["pieces"]}
                st = d["style"]
                self.assertEqual(st["bustY"], bust_y)
                self.assertEqual(d["patchPocket"]["target"], "skirt-front")
                sides = []
                for place in ("front", "back"):
                    center, side = pcs[place], pcs["side-" + place]
                    edge = center["seam"]
                    top = next(i for i, p in enumerate(edge) if abs(p[0] - st["princessX"]) < 1e-5)
                    center_edge = edge[top:-1]
                    edge = side["seam"]
                    waist = [i for i, p in enumerate(edge) if abs(p[1] - st["waistY"]) < 1e-5]
                    pair = [*edge[waist[1]:], edge[0]][::-1]
                    self.assertEqual(len(pair), len(center_edge))
                    for i in range(1, len(pair)):
                        self.assertAlmostEqual(math.dist(*pair[i-1:i+1]),
                                               math.dist(*center_edge[i-1:i+1]), places=4)
                    underarm = next(i for i,p in enumerate(edge) if abs(p[1] - st["sideTopY"]) < 1e-5)
                    sides.append(walk(edge[underarm:waist[0]+1]))
                    self.assertAlmostEqual(walk(pair) - 2, st[place + "BoneLength"], delta=.051)
                    self.assertAlmostEqual(sides[-1] - 2, st["sideBoneLength"], delta=.051)
                    quarter_waist = walk(center["seam"][-2:]) + walk(edge[waist[0]:waist[1]+1])
                    self.assertAlmostEqual(quarter_waist, walk(pcs["skirt-" + place]["seam"][:2]), places=4)
                    self.assertAlmostEqual(quarter_waist * 4, d["finishedWaist"], places=4)
                    for piece in (center, side):
                        self.assertEqual([q["material"] for q in piece["materialCuts"]], ["fabric", "lining"])
                        self.assertEqual(sum(q["quantity"] for q in piece["materialCuts"]), piece["quantity"])
                self.assertAlmostEqual(*sides, places=4)
                self.assertGreater(st["frontBoneLength"], st["backBoneLength"])
                self.assertFalse(any(m["type"] == "gather" for p in d["pieces"] for m in p["marks"]))
                zips = [m["points"] for pid in ("back", "skirt-back") for m in pcs[pid]["marks"] if m["type"] == "zip"]
                self.assertAlmostEqual(sum(walk(line) for line in zips), st["zipLength"], places=4)

    def test_previews_pdf_and_steps_cover_the_actual_pieces(self):
        for model, title in (("strappy-dress", "Robe à bretelles"), ("strapless-dress", "Robe bustier")):
            p = {"garment": "dress", "patternId": model, "settings": {"pocket": True, "patchPocket": {"shape":"round"}}}
            d = pattern(p)
            guide = sewing_guide(p, d)
            ids = {piece["id"] for piece in d["pieces"]}
            used = {pid for step in guide["steps"] for pid in step["pieces"]}
            self.assertEqual(ids, used)
            self.assertEqual(guide["model"], title)
            titles = " ".join(s["title"] for s in guide["steps"])
            self.assertNotIn("biais", titles)
            self.assertNotIn("épaules", titles)
            self.assertIn("bretelles" if model == "strappy-dress" else "baleines", titles)
            self.assertIn("fermeture invisible", titles)
            for output in (export_pdf(p), export_guide_pdf(p)):
                self.assertTrue(output.startswith(b"%PDF-"))
                self.assertIn(d["revision"].encode(), output)

    def test_body_specific_measurements_and_validation(self):
        m = {"upperBust": 88, "underBust": 79}
        d = draft("strapless-dress", measures=m)
        wider = draft("strapless-dress", measures={"upperBust": 91, "underBust": 81})
        self.assertAlmostEqual(wider["style"]["topCircumference"] - d["style"]["topCircumference"], 3)
        self.assertAlmostEqual(wider["style"]["underbustCircumference"] - d["style"]["underbustCircumference"], 2)
        self.assertNotEqual(wider["revision"], d["revision"])
        for model, options, measures in (("strappy-dress", {"strapWidth": 6}, {}),
                                         ("strappy-dress", {"strapLength": 60}, {}),
                                         ("strapless-dress", {"ease": 30}, {}),
                                         ("strapless-dress", {}, {"upperBust": 50, "chest": 100})):
            with self.subTest(model=model, options=options, measures=measures), self.assertRaises(ValueError):
                draft(model, settings=options, measures=measures)
