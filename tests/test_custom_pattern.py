"""Exercise the free-drawing workbench through the same pattern, guide and PDF entry points."""
from copy import deepcopy
import math
import unittest

from atelier.guide import sewing_guide
from atelier.pattern import _inside, pattern
from atelier.pdf_export import export_pdf, export_guide_pdf


def design():
    return {"name": "Gilet dessiné", "garment": "custom", "profile": "femme", "measures": {},
            "settings": {"customPieces": [
                {"id": "devant", "name": "Devant", "quantity": 2, "vertices": [[0, 0], [20, 0], [20, 30], [0, 30]],
                 "curves": {"1": [15, 10]}},
                {"id": "dos", "name": "Dos", "vertices": [[10, 0], [10, 30], [30, 30], [30, 0]]}
            ], "customSeams": [{"a": {"pieceId": "devant", "edge": 1}, "b": {"pieceId": "dos", "edge": 0}}]}}


class DrawnPatternTests(unittest.TestCase):
    def test_curves_winding_allowance_assemblies_and_copies(self):
        project = design()
        before = deepcopy(project)
        d = pattern(project)
        self.assertEqual(before, project)
        self.assertEqual(d["patternId"], "custom")
        f, b = d["pieces"]
        self.assertGreater(len(f["edgePaths"][1]), 3)
        for p, source in zip((f,b), before["settings"]["customPieces"]):
            for index, path in enumerate(p["edgePaths"]):
                self.assertEqual(path[0], source["vertices"][index])
                self.assertEqual(path[-1], source["vertices"][(index + 1) % 4])
                self.assertAlmostEqual(sum(math.dist(x,y) for x,y in zip(path, path[1:])), p["edgeLengths"][index], places=3)
            self.assertEqual(p["marks"][0]["label"], "Assemblage 1")
            self.assertTrue(_inside(p["marks"][0]["points"][1], p["seam"]))
            self.assertTrue(all(_inside(x, p["seam"]) for x in p["grain"]))
        self.assertEqual(set(map(tuple,b["points"])), {(9,-1),(31,-1),(31,31),(9,31)})
        seam = d["customSeams"][0]
        self.assertEqual(seam["lengthB"], 30)
        self.assertGreater(seam["lengthA"], 30)
        self.assertEqual(len(d["layout"]["placements"]), 3)
        self.assertEqual(d["layout"]["purchaseCm"], 32)
        steps = sewing_guide(project, d)["steps"]
        self.assertEqual(steps[1]["pieces"], ["devant", "dos"])
        self.assertIn("bord 2", steps[1]["text"])
        self.assertIn("écart", steps[1]["text"])
        self.assertIn(b"/PrintScaling /None", export_pdf(project))
        self.assertIn(b"%PDF-", export_guide_pdf(project))

    def test_open_works_in_progress_are_kept_off_the_cutting_table(self):
        p = design()
        p["settings"]["customSeams"] = []
        p["settings"]["customPieces"][0].update(closed=False, vertices=[[1,2]], curves={})
        draft = pattern(p)
        self.assertEqual(draft["openPieceCount"], 1)
        self.assertEqual([x["id"] for x in draft["pieces"]], ["dos"])
        for export in (export_pdf, export_guide_pdf):
            with self.assertRaisesRegex(ValueError, "Fermez"):
                export(p)
        p["settings"]["customPieces"] = []
        self.assertEqual(pattern(p)["layout"]["placements"], [])
        with self.assertRaisesRegex(ValueError, "Fermez"):
            export_pdf(p)

    def test_concave_and_wider_than_fabric(self):
        p = design()
        p["settings"].update(customSeams=[], customPieces=[{"id":"angle", "name":"Angle",
                            "vertices":[[0,0],[60,0],[60,5],[5,5],[5,30],[0,30]]}], allowance=0)
        piece = pattern(p)["pieces"][0]
        self.assertEqual(piece["points"], piece["seam"])
        self.assertTrue(all(_inside(point, piece["seam"]) for point in piece["grain"]))
        p["settings"].update(fabricWidth=75, fabricFold=True)
        draft = pattern(p)
        self.assertIn("laize", draft["layoutError"])
        self.assertTrue(draft["pieces"])
        with self.assertRaisesRegex(ValueError, "laize"):
            export_pdf(p)
        p["settings"]["fabricFold"] = False
        self.assertNotIn("layoutError", pattern(p))

    def test_cannot_print_crossings_or_degenerate_polygons(self):
        contours = [[[0,0],[2,3],[0,3],[3,0]], [[0,0],[1,1],[2,2]],
                    [[0,0],[3,0],[3,3],[1,0],[0,3]], [[0,0],[3,0],[1,0],[1,3],[0,3]],
                    [[0,0],[0,.0001],[4,3]], [[0,0],[1,0],[float("nan"),2]]]
        for vertices in contours:
            with self.subTest(vertices=vertices), self.assertRaises(ValueError):
                pattern({"garment":"custom", "settings":{"customPieces":[{"id":"test","name":"Test","vertices":vertices}]}})
        for bad in ({"closed":"oui"}, {"quantity":True}, {"curves":{"45":[0,4]}}, {"name":" "}, {"id":"dessin/3"}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                p = design()
                p["settings"]["customPieces"][0].update(bad)
                pattern(p)

    def test_seams_need_two_free_closed_edges_and_can_join_one_closed_piece(self):
        for bad in ({"pieceId":"absente","edge":0}, {"pieceId":"dos","edge":-1}, {"pieceId":"devant","edge":1}):
            p = design()
            p["settings"]["customSeams"][0]["b"] = bad
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                pattern(p)
        p = design()
        p["settings"]["customSeams"].append(deepcopy(p["settings"]["customSeams"][0]))
        with self.assertRaisesRegex(ValueError, "déjà"):
            pattern(p)
        p["settings"]["customSeams"] = [{"a":{"pieceId":"dos","edge":0}, "b":{"pieceId":"dos","edge":2}}]
        d = pattern(p)
        self.assertEqual(len(d["pieces"][1]["marks"]), 2)
        step = sewing_guide(p,d)["steps"][1]
        self.assertEqual(step["pieces"], ["dos"])
        self.assertNotIn("écart", step["text"])
