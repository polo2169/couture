import base64
import math
import re
import unittest
import zlib

from atelier.pattern import pattern, _place
from atelier.pdf_export import export_pdf


class SkirtPatternTest(unittest.TestCase):
    def test_pleats_widen_both_front_halves_and_show_the_full_fold(self):
        for profile in ("femme", "homme", "enfant"):
            for fly in (False, True):
                with self.subTest(profile=profile, fly=fly):
                    base = {"profile": profile, "settings": {"fly": fly, "fabricFold": True}}
                    plain = pattern(base)
                    pleated = pattern({**base, "settings": {**base["settings"], "pleats": True}})
                    before = plain["panels"][0]
                    after = pleated["panels"][0]
                    spec = pleated["pleats"]
                    intake = spec["intakePerPleatCm"]
                    self.assertIsNone(plain["pleats"])
                    self.assertEqual(spec["count"], 2)
                    self.assertEqual(pleated["finishedWaist"], plain["finishedWaist"])
                    self.assertEqual(pleated["panels"][1], plain["panels"][1])
                    self.assertNotIn("pleat", [mark["type"] for mark in before["marks"]])
                    for (x, y), (px, py) in zip(before["seam"][1:-1], after["seam"][1:-1]):
                        self.assertAlmostEqual(px - x, intake, places=5)
                        self.assertEqual(py, y)
                    for (x, y), (px, py) in zip(before["points"][1:-1], after["points"][1:-1]):
                        self.assertAlmostEqual(px - x, intake, places=5)
                        self.assertAlmostEqual(py, y, places=5)
                    self.assertAlmostEqual(spec["totalIntakeCm"], 2 * intake, places=4)
                    mark = next(mark for mark in after["marks"] if mark["type"] == "pleat")
                    self.assertEqual([g["code"] for g in mark["guides"]], list("ABC"))
                    self.assertEqual(mark["intakeCm"], intake)
                    self.assertEqual(mark["depthCm"], spec["depthCm"])
                    xs = [x for x, _ in mark["points"]]
                    self.assertAlmostEqual(xs[2] - xs[0], intake, places=5)
                    self.assertAlmostEqual(xs[1] - xs[0], intake / 2, places=5)
                    for x, guide in zip(xs, mark["guides"]):
                        self.assertEqual(guide["points"], [[x, 0], [x, pleated["bodyLength"]]])
                    for layout, result in ((plain["layout"], before), (pleated["layout"], after)):
                        front = next(p for p in layout["placements"] if p["pieceId"] == "front")
                        xs = [x for x, _ in result["points"]]
                        self.assertAlmostEqual(front["width"], max(xs) - min(xs), places=5)
                    self.assertIn("A sur C", " ".join(pleated["instructions"]))

    def test_pleat_guides_match_across_a_slanted_front_join(self):
        result = pattern({"settings": {"pleats": True, "cut": {"panel": "front", "centerY": 31, "sideY": 36}}})
        parts = {part["id"]: part for part in result["pieces"]}
        upper, lower = parts["front-upper"], parts["front-lower"]
        fold = lambda piece: next(m for m in piece["marks"] if m["type"] == "pleat")
        canvas = fold(result["panels"][0])
        slope = (36 - 31) / upper["seam"][-2][0]
        for full, top, bottom in zip(canvas["guides"], fold(upper)["guides"], fold(lower)["guides"]):
            self.assertEqual(full["code"], top["code"])
            self.assertEqual(top["code"], bottom["code"])
            x, y = top["points"][1]
            self.assertAlmostEqual(y, 31 + slope * x, places=5)
            self.assertEqual(top["points"][1], bottom["points"][0])
            self.assertEqual([top["points"][0], bottom["points"][1]], full["points"])

    def test_buttons_transfer_from_the_folded_front_to_the_flat_pattern(self):
        legacy = {"buttons": True, "waistband": False}
        original = pattern({"settings": legacy})["panels"][0]
        with_folds = pattern({"settings": {**legacy, "pleats": True}})["panels"][0]
        before = next(m["points"][0] for m in original["marks"] if m["type"] == "button")
        after = next(m["points"][0] for m in with_folds["marks"] if m["type"] == "button")
        amount = next(m["intakeCm"] for m in with_folds["marks"] if m["type"] == "pleat")
        self.assertAlmostEqual(after[0] - before[0], amount)
        self.assertEqual(after[1], before[1])
        for position, offset in (("front", 2), ("front", 11), ("front", -6), ("right", 5), ("left", 22)):
            cfg = dict(position=position, count=1, offset=offset, start=22)
            settings = dict(buttons=True, buttonConfig=cfg)
            plain = pattern({"settings": settings})
            pleated = pattern({"settings": {**settings, "pleats": True}})
            x_before, y_before = next(m["points"][0] for m in plain["panels"][0]["marks"] if m["type"] == "button")
            marks = pleated["panels"][0]["marks"]
            crease = next(m for m in marks if m["type"] == "pleat")
            x_after, y_after = next(m["points"][0] for m in marks if m["type"] == "button")
            self.assertAlmostEqual(x_after, x_before + (crease["intakeCm"] if x_before > crease["points"][0][0] else 0))
            self.assertEqual(y_after, y_before)
            self.assertEqual(plain["fasteners"]["buttons"]["points"], pleated["fasteners"]["buttons"]["points"])

        cfg = dict(mode="opening", count=3, orientation="diagonal", offset=2, start=20, spacing=4)
        project = {"settings": dict(buttons=True, buttonConfig=cfg, pleats=True)}
        with_pleats = pattern(project)
        without_pleats = pattern({"settings": {**project["settings"], "pleats": False}})
        sections = [m["points"] for m in with_pleats["panels"][0]["marks"] if m["type"] == "placket"]
        self.assertEqual(len(sections), 2)
        last, first = sections[0][-1], sections[1][0]
        self.assertAlmostEqual(first[0] - last[0], with_pleats["pleats"]["intakePerPleatCm"])
        self.assertEqual(last[1], first[1])
        pattern_pieces = lambda draft: {p["id"]: p for p in draft["pieces"] if p["id"] in ("button-stand", "buttonholes")}
        self.assertEqual(pattern_pieces(with_pleats), pattern_pieces(without_pleats))

    def test_finished_waist_includes_darts_pleats_and_excludes_overlap(self):
        for ease in (4, 2):
            for pleats in (False, True):
                draft = pattern({"measures": {"waist": 80}, "settings": {"ease": ease, "pleats": pleats}})
                sewn = 0
                for panel in draft["panels"]:
                    gross = panel["seam"][1][0] - panel["seam"][0][0]
                    for m in panel["marks"]:
                        if m["type"] in ("dart", "pleat"):
                            gross -= m["points"][-1][0] - m["points"][0][0]
                    sewn += 2 * gross
                self.assertAlmostEqual(sewn, 80 + ease, 4)
                belt = next(p for p in draft["pieces"] if p["id"] == "waistband")
                self.assertAlmostEqual(belt["seam"][2][1] - 3, sewn)

    def test_side_seams_same_length(self):
        for profile in ("enfant", "femme", "homme"):
            draft = pattern({"profile": profile, "settings": {"pleats": True, "flare": 8}})
            lengths = []
            for panel in draft["panels"]:
                side = panel["seam"][1:-1]
                lengths.append(sum(math.dist(a, b) for a, b in zip(side, side[1:])))
            self.assertAlmostEqual(*lengths, places=4)

    def test_all_features_add_actual_pieces_and_marks(self):
        settings = dict(pocket=True, loops=True, buttons=True, slit=True, fly=True, pleats=True)
        r = pattern({"settings": settings})
        pieces = {p["id"]: p for p in r["pieces"]}
        self.assertEqual(pieces["loops"]["quantity"], 5)
        self.assertEqual(pieces["pocket"]["quantity"], 2)
        self.assertIn("fly-facing", pieces)
        self.assertIn("fly-shield", pieces)
        self.assertFalse(pieces["front"]["fold"])
        self.assertIn("slit", [m["type"] for m in pieces["back"]["marks"]])
        self.assertIn("pleat", [m["type"] for m in pieces["front"]["marks"]])
        self.assertIn("buttonhole", [m["type"] for m in pieces["waistband"]["marks"]])
        pdf = export_pdf({"settings": settings})
        self.assertTrue(pdf.startswith(b"%PDF-"))

    def test_split_adds_matchable_edges_without_changing_assembled_shape(self):
        original = pattern({})
        r = pattern({"settings": {"cut": {"panel": "front", "centerY": 32, "sideY": 35}}})
        pieces = {p["id"]: p for p in r["pieces"]}
        top, bottom = pieces["front-upper"], pieces["front-lower"]
        self.assertEqual(r["panels"][0]["seam"], original["panels"][0]["seam"])
        self.assertEqual(top["seam"][-1], bottom["seam"][0])
        self.assertEqual(top["seam"][-2], bottom["seam"][1])
        self.assertLess(bottom["points"][0][1], bottom["seam"][0][1])
        self.assertGreater(top["points"][-1][1], top["seam"][-1][1])
        self.assertEqual(top["marks"][-1]["points"], bottom["marks"][-1]["points"])
        self.assertEqual({p["pieceId"] for p in r["layout"]["placements"]}, set(pieces))

    def test_colliding_cut_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "découpe traverse"):
            pattern({"settings": {"pocket": True, "cut": {"panel": "front", "centerY": 17, "sideY": 18}}})

    def test_fold_and_material_quantities(self):
        def rect(pid, width, height, fold=False, pair=False):
            return {"id": pid, "name": pid, "points": [[0, 0], [width, 0], [width, height], [0, height]],
                    "quantity": 2 if pair else 1, "fold": fold, "pair": pair}
        layout = _place([rect("fold", 40, 60, fold=True), rect("pair", 25, 60, pair=True)], 140, True)
        self.assertEqual(layout["workingWidthCm"], 70)
        self.assertEqual(layout["lengthCm"], 60)
        placement, pair = layout["placements"]
        self.assertEqual(placement["x"], 0)
        self.assertEqual(pair["quantity"], 2)
        self.assertEqual(pair["x"], 41)

    def test_layout_fits_and_never_double_counts_pieces(self):
        for fold in (False, True):
            settings = {"fabricFold": fold, "pocket": True, "loops": True, "reserve": 6.5}
            r = pattern({"settings": settings})
            lay = r["layout"]
            boxes = []
            for placement in lay["placements"]:
                x1, y1 = placement["x"], placement["y"]
                x2, y2 = x1 + placement["width"], y1 + placement["height"]
                self.assertLessEqual(x2, lay["workingWidthCm"] + 1e-5)
                self.assertLessEqual(y2, lay["lengthCm"] + 1e-5)
                for a, b, c, d in boxes:
                    self.assertFalse(x1 < c and x2 > a and y1 < d and y2 > b)
                boxes.append((x1,y1,x2,y2))
            for piece in r["pieces"]:
                self.assertEqual(sum(pl["quantity"] for pl in lay["placements"] if pl["pieceId"] == piece["id"]), piece["quantity"])
            self.assertEqual(lay["purchaseCm"], math.ceil(lay["lengthCm"] + 6.5))

    def test_invalid_inputs_explain_failure(self):
        for project in [
            {"settings": {"ease": float("nan")}},
            {"settings": {"pocket": "true"}},
            {"profile": "foo"},
            {"settings": {"fabricWidth": 25, "fabricFold": True}},
            {"settings": {"waistband": False, "loops": True}},
            {"settings": {"cut": {"panel": "front", "centerY": -4, "sideY": 20}}},
        ]:
            with self.subTest(project=project), self.assertRaises(ValueError):
                pattern(project)

    def test_manual_layout_validates_moves_and_recalculates_pdf(self):
        base = {"settings": {"fabricFold": True, "pocket": True}}
        lay = pattern(base)["layout"]
        piece = next(p for p in lay["placements"] if p["pieceId"] == "pocket")
        moved = {"base":lay["signature"], "moves":{piece["id"]:{"x":0,"y":lay["lengthCm"] + 3}}}
        base["settings"]["placement"] = moved
        new = pattern(base)["layout"]
        self.assertTrue(new["manual"])
        self.assertEqual(new["signature"], lay["signature"])
        self.assertGreater(new["lengthCm"], lay["lengthCm"])
        result = next(p for p in new["placements"] if p["id"] == piece["id"])
        self.assertAlmostEqual(min(x for x, y in result["points"]), 0)
        self.assertAlmostEqual(min(y for x, y in result["points"]), lay["lengthCm"] + 3)
        self.assertTrue(export_pdf(base).startswith(b"%PDF-"))
        base["settings"]["color"] = "#ffffff"
        self.assertTrue(pattern(base)["layout"]["manual"])
        base["settings"]["length"] = 65
        layout = pattern(base)["layout"]
        self.assertTrue(layout["placementStale"])
        self.assertFalse(layout["manual"])

    def test_manual_layout_rejects_intersection_fold_rotation_and_wrong_width(self):
        lay = pattern({"settings":{"fabricFold":True}})["layout"]
        folded = next(p for p in lay["placements"] if p["onFold"])
        other = next(p for p in lay["placements"] if not p["onFold"])
        drops = [
            (folded["id"], {"x":1, "y":0}, "pli"),
            (other["id"], {"x":folded["x"], "y":folded["y"]}, "Gardez"),
            (other["id"], {"x":lay["workingWidthCm"] - 0.1, "y":0}, "largeur"),
            (other["id"], {"x":0, "y":10, "angle":90}, "droit-fil"),
        ]
        for identifier, pos, why in drops:
            settings = {"fabricFold":True,"placement":{"base":lay["signature"],"moves":{identifier:pos}}}
            with self.subTest(why=why), self.assertRaisesRegex(ValueError, why):
                export_pdf({"settings":settings})

    def test_a4_vector_scaling_marks_and_calibration(self):
        pdf = export_pdf({"name": "Essai", "settings": {"buttons": True}})
        self.assertIn(b"/PrintScaling /None", pdf)
        boxes = re.findall(rb"/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)", pdf)
        self.assertGreater(len(boxes), 5)
        self.assertTrue(all(abs(float(w)-595.2756)<.01 and abs(float(h)-841.8898)<.01 for w,h in boxes))
        streams = []
        for data in re.findall(rb"stream\r?\n(.*?)endstream", pdf, flags=re.DOTALL):
            raw = data.strip()
            try:
                if raw.endswith(b"~>"):
                    raw = base64.a85decode(raw, adobe=True)
                streams.append(zlib.decompress(raw))
            except (ValueError, zlib.error):
                pass
        commands = b"\n".join(streams)
        # 100 mm is 283.4646 points. The rectangle operator draws the physical calibration square.
        self.assertRegex(commands, rb"283\.46\d* 283\.46\d* re")
        self.assertIn(b"(A1)", commands)
        self.assertIn(b"(A2)", commands)
        self.assertIn(b"(B1)", commands)


if __name__ == "__main__":
    unittest.main()
