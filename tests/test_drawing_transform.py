import unittest

from atelier.custom_pattern import custom_pattern
from atelier.drawing_development import develop_piece
from atelier.piece_library import make_drawing
from atelier.server import render_pattern_pdf


class DrawingTransformTests(unittest.TestCase):
    def test_unfold_maps_sketch_constraints_to_both_panels_and_drops_the_old_fold_edge(self):
        drawing = make_drawing({"name": "Chemise", "garment": "shirt", "patternId": "overshirt",
                                "profile": "femme", "settings": {}, "measures": {}})
        settings = drawing["settings"]
        piece = next(p for p in settings["customPieces"] if p["id"] == "back-yoke")
        n = len(piece["vertices"])
        settings.update(customPieces=[piece], customSeams=[])
        start, end = piece["paper"]["grain"]
        x, y = ((a+b)/2 for a, b in zip(start, end))
        piece["internalLines"] = [[[x-.1, y], [x+.1, y]]]
        piece["sketchGuides"] = [
            {"sketchRole": "axis", "vertices": [[0, 0], [0, 20]]},
            {"sketchRole": "projection", "vertices": [[3, 5], [6, 8]], "curves": {"0": [5, 5]}},
        ]
        piece["sketchConstraints"] = [
            {"type": "fix", "refs": [{"kind": "vertex", "index": 1}]},
            {"type": "fix", "refs": [{"kind": "vertex", "index": 0}]},
            {"type": "vertical", "refs": [{"kind": "edge", "index": n-1}]},
            {"type": "horizontal", "refs": [{"kind": "internal", "index": 0}]},
        ]
        grown = develop_piece(drawing, piece["id"])["settings"]["customPieces"][0]
        rules = grown["sketchConstraints"]
        self.assertEqual([(r["type"], r["refs"][0]["index"]) for r in rules],
                         [("fix", 1), ("fix", 2*n-3), ("fix", 0), ("horizontal", 0), ("horizontal", 1)])
        self.assertEqual(len(piece["sketchConstraints"]), 4)
        self.assertEqual(len(grown["sketchGuides"]), 3)
        self.assertEqual(grown["sketchGuides"][-1]["curves"], {"0": [-5, 5]})

    def test_reflected_folded_template_keeps_its_fold_on_the_cut_table_and_unfolds_about_the_new_axis(self):
        drawing = make_drawing({"name":"Chemise","garment":"shirt","patternId":"overshirt","profile":"femme",
                                "settings":{}, "measures":{}})
        settings = drawing["settings"]
        piece = next(p for p in settings["customPieces"] if p["id"]=="back-yoke")
        settings.update(customPieces=[piece],customSeams=[],fabricFold=True)
        old = custom_pattern(drawing)["pieces"][0]
        reflect = lambda p: [16-p[0], p[1]]
        piece["vertices"] = list(map(reflect,piece["vertices"]))
        center = [(old["grain"][0][d]+old["grain"][1][d])/2 for d in (0,1)]
        piece["internalLines"] = [{"type":"ellipse","center":reflect(center),"radii":[.4,.15]}]
        out = custom_pattern(drawing)
        seen = out["pieces"][0]
        for key in ("points","seam","grain"):
            for actual, expected in zip(seen[key],map(reflect,old[key])):
                self.assertAlmostEqual(actual[0],expected[0],delta=.002)
                self.assertAlmostEqual(actual[1],expected[1],delta=.002)
        self.assertTrue(out["layout"]["placements"][0]["mirrored"])
        self.assertEqual(out["layout"]["placements"][0]["points"][0][0],0)
        settings["fabricFold"] = False
        full = custom_pattern(drawing)["layout"]["placements"][0]
        self.assertAlmostEqual(full["width"],2 * out["layout"]["placements"][0]["width"],places=4)
        grown = develop_piece(drawing,piece["id"])["settings"]["customPieces"][0]
        self.assertAlmostEqual(grown["internalLines"][1]["center"][0],32-piece["internalLines"][0]["center"][0])
        self.assertTrue(render_pattern_pdf(drawing).startswith(b"%PDF-"))

    def test_transformed_ellipse_is_printed_with_true_extrema_and_rejected_across_a_concavity(self):
        piece = {"id":"p","name":"Devant","vertices":[[0,0],[20,0],[20,20],[12,20],[12,10],[9,10],[9,20],[0,20]],
                 "internalLines":[{"type":"ellipse","center":[7,6],"radii":[6,2]}]}
        drawing={"name":"Ellipse","garment":"custom","profile":"femme","measures":{},"settings":{"customPieces":[piece]}}
        mark = custom_pattern(drawing)["pieces"][0]["marks"][0]
        self.assertEqual(mark["label"], "Ellipse interne 1 · 12 × 4 cm")
        self.assertEqual(min(p[0] for p in mark["points"]),1)
        self.assertEqual(max(p[1] for p in mark["points"]),8)
        self.assertTrue(render_pattern_pdf(drawing).startswith(b"%PDF-"))
        piece["internalLines"][0]["center"] = [7,11]
        with self.assertRaisesRegex(ValueError,"entièrement"):
            custom_pattern(drawing)

    def test_oblique_ellipse_fits_and_prints_at_its_selected_angle(self):
        mark={"type":"ellipse","center":[7,5],"radii":[4,1],"angle":45}
        piece={"id":"p","name":"Devant","vertices":[[0,0],[16,0],[16,12],[0,12]],"internalLines":[mark]}
        drawing={"name":"Ellipse","garment":"custom","profile":"femme","measures":{},"settings":{"customPieces":[piece]}}
        points=custom_pattern(drawing)["pieces"][0]["marks"][0]["points"]
        self.assertAlmostEqual(points[0][0],7+4*(.5**.5),places=4)
        self.assertAlmostEqual(points[0][1],5+4*(.5**.5),places=4)
        self.assertTrue(render_pattern_pdf(drawing).startswith(b"%PDF-"))
        mark["center"]=[7,2]
        with self.assertRaisesRegex(ValueError,"entièrement"):
            custom_pattern(drawing)
