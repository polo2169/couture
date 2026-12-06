import json
import unittest
from itertools import combinations
from math import ceil, cos, radians, sin
from unittest.mock import patch

from reportlab.pdfgen.canvas import Canvas

from atelier.motif_match_pdf import paper_matches
from atelier.motif_matches import validate_matches
from atelier.pattern import _too_close, pattern
from atelier.pdf_export import export_pdf
from atelier.piece_library import make_drawing


def shirt(folded=True, kind="gingham", angle=0):
    return {
        "name": "Chemise raccordée",
        "garment": "shirt",
        "profile": "femme",
        "measures": {},
        "settings": {
            "fabric": {"kind": kind, "angle": angle},
            "fabricFold": folded,
            "pocket": True,
            "reserve": 3,
            "fabricWidth": 140,
        },
    }


def match_pockets(project, x=7, y=9, axes="both"):
    layout = pattern(project)["layout"]
    motif = layout["motif"]
    pairs = [
        {**pair, "feature": "pocket-mouth", "folded": layout["fabricFold"]} for pair in motif["pocketPairs"]
    ]
    project["settings"]["motifMatches"] = {
        motif["key"]: {"repeatX": x, "repeatY": y, "axes": axes, "pairs": pairs}
    }
    return pattern(project)


class MotifMatchesTests(unittest.TestCase):
    def test_studio_copy_keeps_pocket_matches_and_manual_placement_on_a_second_cloth(self):
        project = shirt(folded=False)
        project["settings"]["fabricZones"] = {"collar": {"kind": "stripe", "color": "#009955"}}
        source = match_pockets(project)
        collar = source["materialLayouts"][0]
        plan = collar["layout"]
        cut = plan["placements"][-1]
        move = {"base": plan["signature"], "moves": {cut["id"]: {"x": cut["x"], "y": plan["lengthCm"]+2}}}
        project["settings"]["materialPlacements"] = {collar["material"]: move}
        new = pattern(make_drawing(project))
        self.assertEqual(source["layout"]["motif"]["guides"], new["layout"]["motif"]["guides"])
        self.assert_matched(new["layout"])
        self.assertTrue(new["materialLayouts"][0]["layout"]["manual"])
        self.assertEqual(pattern(project)["materialLayouts"][0]["layout"]["placements"],
                         new["materialLayouts"][0]["layout"]["placements"])

    def assert_matched(self, plan):
        motif = plan["motif"]
        self.assertEqual(motif["warnings"], [])
        self.assertEqual(len(motif["guides"]), len(motif["pairs"]))
        for g in motif["guides"]:
            dx, dy = (b - a for a, b in zip(g["reference"], g["target"]))
            cs, sn = cos(radians(motif["angle"])), sin(radians(motif["angle"]))
            for axis, phase in [
                ("x", (cs * dx + sn * dy) / motif["repeatX"]),
                ("y", (-sn * dx + cs * dy) / motif["repeatY"]),
            ]:
                if motif["axes"] in (axis, "both"):
                    self.assertAlmostEqual(phase, round(phase), places=4)
        for a, b in combinations(plan["placements"], 2):
            self.assertFalse(_too_close(a["points"], b["points"], plan["spacingCm"]))
        for p in plan["placements"]:
            self.assertGreaterEqual(p["x"], 0)
            self.assertGreaterEqual(p["y"], 0)
            self.assertLessEqual(p["x"] + p["width"], plan["workingWidthCm"] + 1e-5)
            if p["onFold"]:
                self.assertEqual(p["x"], 0)

    def test_stripes_checks_and_angled_photo_folded_or_single_layer(self):
        for kind, angle, axes in [
            ("gingham", 35, "both"),
            ("stripe", 90, "x"),
            ("photo", -21, "both"),
            ("stripe", 0, "y"),
        ]:
            for folded in (False, True):
                with self.subTest(kind=kind, angle=angle, folded=folded):
                    p = shirt(folded, kind, angle)
                    if kind == "photo":
                        p["settings"]["fabric"].update(sampleId="a" * 64, name="Carreaux")
                    plan = match_pockets(p, 7.3, 9.1, axes)["layout"]
                    self.assert_matched(plan)
                    self.assertEqual(len(plan["motif"]["guides"]), 1 if folded else 2)
                    self.assertEqual(pattern(json.loads(json.dumps(p)))["layout"], plan)

    def test_yardage_and_different_bolt(self):
        p = shirt()
        p["settings"]["pieceFabrics"] = {"fabric/collar": {"kind": "stripe", "color": "#009955"}}
        base = pattern(p)
        d = match_pockets(p, 32, 32)
        plan = d["layout"]
        self.assertGreater(plan["lengthCm"], base["layout"]["lengthCm"])
        self.assertEqual(plan["purchaseCm"], ceil(plan["lengthCm"] + 3))
        self.assert_matched(plan)
        self.assertEqual(base["materialLayouts"], d["materialLayouts"])

    def test_paper_marks_follow_actual_finished_pocket_seam_and_adjustments(self):
        p = shirt()
        d = match_pockets(p)

        def marks(draft, pid):
            part = next(part for part in draft["pieces"] if part["id"] == pid)
            result, _ = paper_matches(draft, part, ["fabric"], None)
            return result[0]["points"][0]

        self.assertAlmostEqual(marks(d, "pocket")[1], 0, places=4)
        self.assertAlmostEqual(marks(d, "front")[1], d["patchPocket"]["y"], places=4)
        p["settings"]["patchPocket"] = {"y": d["patchPocket"]["y"] + 2}
        moved = pattern(p)
        self.assertAlmostEqual(marks(moved, "front")[1], marks(d, "front")[1] + 2, places=4)
        self.assert_matched(moved["layout"])
        with patch(
            "atelier.pdf_export.canvas.Canvas", lambda *a, **kw: Canvas(*a, **{**kw, "pageCompression": 0})
        ):
            pdf = export_pdf(p)
        self.assertIn(b"Motif de 7", pdf)
        self.assertIn(b"R1", pdf)
        self.assertIn(b"ex. 1", pdf)

    def test_invalid_moves_stale_fold_and_invalid_inputs(self):
        p = shirt()
        d = match_pockets(p)
        plan = d["layout"]
        target = next(cut for cut in plan["placements"] if cut["id"] == "pocket:1")
        p["settings"]["placement"] = {
            "base": plan["signature"],
            "moves": {"pocket:1": {"x": target["x"], "y": target["y"] + 999.1}},
        }
        with self.assertRaisesRegex(ValueError, "défait R1"):
            pattern(p)
        del p["settings"]["placement"]
        p["settings"]["fabricFold"] = False
        stale = pattern(p)["layout"]["motif"]
        self.assertEqual(stale["guides"], [])
        self.assertIn("suspendu", stale["warnings"][0])
        record = next(iter(p["settings"]["motifMatches"].values()))
        record["pairs"][0]["target"] = record["pairs"][0]["reference"]
        with self.assertRaisesRegex(ValueError, "dépendre"):
            validate_matches(p["settings"])
        record["repeatY"] = float("nan")
        with self.assertRaises(ValueError):
            validate_matches(p["settings"])
