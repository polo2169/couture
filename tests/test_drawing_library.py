import copy
import unittest

from atelier.custom_pattern import custom_pattern
from atelier.piece_library import make_drawing
from atelier.pattern import pattern
from atelier.server import render_pattern_pdf


def project(garment, model=None, settings=None):
    p = {"name":"Essayage","garment":garment,"profile":"femme","settings":settings or {}, "measures":{}}
    if model:
        p["patternId"] = model
    return p


class DrawingTemplatesTest(unittest.TestCase):
    def test_from_real_paper(self):
        for garment, model in (("skirt",None),("shirt","overshirt"),("shirt","band-blouse"),
                ("trousers","five-pocket-jeans"),("dress","strapless-dress"),("jacket","suit-jacket"),
                ("waistcoat","tailored-waistcoat")):
            with self.subTest(model=model):
                p = project(garment,model, {"pleats":True} if garment == "skirt" else {})
                prior = copy.deepcopy(p)
                original = pattern(p)
                drawing = make_drawing(p)
                new = custom_pattern(drawing)
                self.assertEqual(prior,p)
                self.assertEqual(new["layout"]["lengthCm"], original["layout"]["lengthCm"])
                self.assertEqual(len(original["pieces"]),len(new["pieces"]))
                for a,b in zip(original["pieces"],new["pieces"]):
                    for key in ("points","grain","marks","fold","pair","quantity","materialCuts"):
                        self.assertEqual(a.get(key), b.get(key), key)
                self.assertTrue(render_pattern_pdf(drawing).startswith(b"%PDF-"))

    def test_geometry_updates_copy_with_construction_and_layers(self):
        p = project("shirt","band-blouse")
        drawing = make_drawing(p)
        item = next(p for p in drawing["settings"]["customPieces"] if p["id"] == "front")
        piece = lambda: next(p for p in custom_pattern(drawing)["pieces"] if p["id"] == item["id"])
        before = piece()
        item["vertices"] = [[x+2,y] for x,y in item["vertices"]]
        after = piece()
        for a,b in zip(before["points"], after["points"]):
            self.assertAlmostEqual(a[0]+2,b[0],places=4)
            self.assertAlmostEqual(a[1],b[1],places=4)
        self.assertAlmostEqual(before["grain"][0][0]+2,after["grain"][0][0])
        self.assertTrue(after["marks"])

    def test_invalid_source(self):
        p = make_drawing(project("shirt","overshirt"))
        p["settings"]["customPieces"][0]["paper"]["points"] = []
        with self.assertRaises(ValueError):
            custom_pattern(p)
