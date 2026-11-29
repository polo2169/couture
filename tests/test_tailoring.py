"""Regressions for FreeSewing pieces, workshop exports and material cutting plans."""
from collections import Counter
from math import sqrt
import json
import re
import unittest
from pathlib import Path
from xml.etree import ElementTree

from atelier.guide import sewing_guide
from atelier.pattern import _inside, pattern
from atelier.pdf_export import export_guide_pdf, export_pdf


def garment(family, **data):
    return {"garment": family, "profile": "homme", **data}


def pieces_by_id(draft):
    return {piece["id"]: piece for piece in draft["pieces"]}


class TailoringTest(unittest.TestCase):
    def test_patterns_for_three_profiles_preserve_native_pieces_and_grain(self):
        for family, design, count in (("waistcoat", "wahid", 8), ("jacket", "jaeger", 17)):
            for profile in ("femme", "homme", "enfant"):
                with self.subTest(family=family, profile=profile):
                    draft = pattern(garment(family, profile=profile))
                    pieces = pieces_by_id(draft)
                    self.assertEqual(draft["sourceDesign"], design)
                    self.assertEqual(len(pieces), count)
                    self.assertTrue(pieces["back"]["pair"])
                    self.assertIn("dart", [m["type"] for m in pieces["front"]["marks"]])
                    for piece in pieces.values():
                        self.assertGreaterEqual(len(piece["points"]), 4)
                        self.assertAlmostEqual(piece["grain"][0][0], piece["grain"][1][0], places=2)
                        self.assertNotEqual(piece["grain"][0], piece["grain"][1])
                    guide = sewing_guide(garment(family), draft)
                    self.assertTrue(all(set(step["pieces"]) <= pieces.keys() for step in guide["steps"]))

    def test_two_shell_and_lining_backs_and_single_layer_collar(self):
        for folded in (True, False):
            draft = pattern(garment("jacket", settings={"reserve": 15, "fabricFold": folded}))
            layouts = {entry["material"]: entry["layout"] for entry in draft["materialLayouts"]}
            self.assertEqual(set(layouts), {"canvas", "lining", "specialty"})
            self.assertTrue(all(v["reserveCm"] == 0 for v in layouts.values()))
            self.assertEqual(draft["layout"]["reserveCm"], 15)
            layouts["fabric"] = draft["layout"]
            for piece in draft["pieces"]:
                for cut in piece["materialCuts"]:
                    copies = [p for p in layouts[cut["material"]]["placements"] if p["pieceId"] == piece["id"]]
                    self.assertEqual(cut["quantity"], sum(p["quantity"] for p in copies))
                    if cut["quantity"] == 1:
                        self.assertIn("une seule épaisseur", piece["cutInstruction"])
                        self.assertEqual(copies[0]["note"], "Une épaisseur")
            parts = pieces_by_id(draft)
            self.assertEqual({c["material"]: c["quantity"] for c in parts["back"]["materialCuts"]},
                             {"fabric": 2, "lining": 2})
            self.assertIn("pocketInterfacing", pieces_by_id(pattern(garment("waistcoat"))))

    def test_jaeger_pocket_transfer_vent_stops_and_canvas_bias(self):
        for vents in (0, 1, 2):
            draft = pattern(garment("jacket", settings={"backVents": vents}))
            parts = pieces_by_id(draft)
            marked = lambda p, name: [m for m in parts[p]["marks"] if m["label"] == name]
            self.assertEqual(len(marked("back", "Arrêt de fente")), int(vents > 0))
            self.assertEqual(len(marked("side", "Arrêt de fente")), int(vents == 2))
            self.assertTrue(marked("front", "Poche poitrine · gauche porté"))
            self.assertFalse(any("intérieure" in m["label"] for m in parts["front"]["marks"]))
            pocket = marked("frontFacing", "Poche intérieure · gauche porté")
            self.assertTrue(pocket)
            for record in pocket:
                self.assertTrue(all(_inside(pt, parts["frontFacing"]["points"]) for pt in record["points"]))
            for name in ("chestPocketBag", "chestPocketWelt", "innerPocketBag"):
                self.assertEqual(parts[name]["quantity"], 1)
            self.assertEqual(parts["innerPocketWelt"]["quantity"], 2)
            self.assertEqual(draft["style"]["sleeveButtons"], 4)
            canvas = next(row["layout"] for row in draft["materialLayouts"] if row["material"] == "canvas")
            self.assertEqual({p["pieceId"] for p in canvas["placements"]}, {"chestPiece", "front", "underCollar"})
            for copy in canvas["placements"]:
                seam = parts[copy["pieceId"]]["seam"]
                bias_x = [(x - y) / sqrt(2) for x, y in seam]
                bias_y = [(x + y) / sqrt(2) for x, y in seam]
                self.assertAlmostEqual(copy["width"], max(bias_x) - min(bias_x), places=4)
                self.assertAlmostEqual(copy["height"], max(bias_y) - min(bias_y), places=4)

    def test_independent_lining_placement(self):
        project = garment("jacket")
        before = pattern(project)
        lining = next(v["layout"] for v in before["materialLayouts"] if v["material"] == "lining")
        piece = lining["placements"][0]
        move = {"base": lining["signature"], "moves": {piece["id"]: {"x": 0, "y": lining["lengthCm"] + 1}}}
        after = pattern({**project, "settings": {"materialPlacements": {"lining": move}}})
        self.assertEqual(after["layout"], before["layout"])
        other = next(v["layout"] for v in after["materialLayouts"] if v["material"] == "lining")
        self.assertTrue(other["manual"])
        self.assertGreater(other["lengthCm"], lining["lengthCm"])
        with self.assertRaises(ValueError):
            pattern({**project, "settings": {"materialPlacements": []}})

    def test_shoulders_waist_sleeve_and_options_change_real_contours(self):
        base = pattern(garment("jacket"))
        altered = pattern(garment("jacket", measures={"hpsToWaistBack": 49, "armLength": 66},
                                  settings={"backVents": 2, "chestEasePercent": 15, "tailoringButtons": 3}))
        self.assertGreater(altered["length"], base["length"])
        self.assertEqual(altered["style"]["backVents"], 2)
        self.assertGreater(altered["style"]["sleeveLength"], base["style"]["sleeveLength"])
        self.assertEqual(altered["finishedChest"], 115)
        self.assertEqual(len(altered["style"]["buttonDepths"]), 3)
        for key in ("front", "back", "side", "topsleeve"):
            self.assertNotEqual(pieces_by_id(altered)[key]["seam"], pieces_by_id(base)[key]["seam"])
        self.assertEqual(pattern(garment("jacket", settings={"backVents": 0}))["style"]["ventLength"], 0)
        waistcoat = pattern(garment("waistcoat", settings={"tailoringButtons": 4}))
        self.assertEqual(len(waistcoat["style"]["buttonDepths"]), 4)
        for data in ({"patternId": "tailored-waistcoat"}, {"settings": {"backVents": 0.5}},
                     {"measures": {"shoulderToElbow": 53, "armLength": 45}}):
            with self.assertRaises(ValueError):
                pattern(garment("jacket", **data))

    def test_reference_svg_and_scene_trace_same_draft_as_custom_workshop(self):
        library = Path(__file__).resolve().parents[1] / "public" / "vendor-patterns"
        catalog = {item["id"]: item for item in json.loads((library / "index.json").read_text())}
        for design, family in (("wahid", "waistcoat"), ("jaeger", "jacket")):
            ref = json.loads((library / f"{design}.json").read_text())
            project = garment(family, measures=ref["measures"], settings=ref["settings"])
            draft = pattern(project)
            self.assertEqual(draft["style"], ref["draft"]["style"])
            count = catalog[design]["pieceCount"]
            self.assertEqual(count, len(draft["pieces"]))
            selector = ElementTree.parse(library / f"{design}-pieces.svg")
            self.assertEqual(Counter(el.get("data-piece") for el in selector.iter() if el.get("data-piece")),
                             Counter(p["id"] for p in draft["pieces"]))
            native = (library / f"{design}.svg").read_text()
            self.assertIn("MIT License", native)
            if design == "jaeger":
                self.assertIn("Couper 1 au pli", native)  # The reference retains upstream annotations.
            for export in (export_pdf, export_guide_pdf):
                pdf = export(project)
                self.assertIn(b"/PrintScaling /None", pdf)
                boxes = re.findall(rb"/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)", pdf)
                self.assertTrue(boxes)
                self.assertTrue(all(abs(float(x) - 595.2756) < 0.01 and abs(float(y) - 841.8898) < 0.01
                                    for x, y in boxes))
