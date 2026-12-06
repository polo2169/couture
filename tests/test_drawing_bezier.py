import math
import unittest

from atelier.pattern import pattern
from atelier.pdf_export import export_pdf
from atelier.drawing_development import develop_piece
from atelier.piece_library import make_drawing


class CubicDrawingTest(unittest.TestCase):
    def test_inflected_edge_and_internal_curve_print_in_centimetres(self):
        source = {"id":"p","name":"Devant","vertices":[[0,0],[20,0],[20,20],[0,20]],
                  "curves":{"0":[[4,-8],[16,8]]},
                  "internalLines":[[[2,9],[4,16],[15,2],[18,10]]]}
        project = {"garment":"custom","settings":{"customPieces":[source]}}
        paper = pattern(project)["pieces"][0]
        for path,controls in ((paper["edgePaths"][0],[[0,0],[4,-8],[16,8],[20,0]]),
                              (paper["marks"][0]["points"],source["internalLines"][0])):
            self.assertGreater(len(path),10)
            for i,point in enumerate(path):
                t=i/(len(path)-1)
                expected=[(1-t)**3*a+3*(1-t)**2*t*b+3*(1-t)*t*t*c+t**3*d for a,b,c,d in zip(*controls)]
                self.assertLess(math.dist(point,expected),.000008)
        self.assertEqual(paper["marks"][0]["label"],"Bézier interne 1")
        self.assertAlmostEqual(sum(math.dist(p,q) for p,q in zip(paper["edgePaths"][0],paper["edgePaths"][0][1:])),
                               paper["edgeLengths"][0],3)
        self.assertTrue(export_pdf(project).startswith(b"%PDF-"))
        source["internalLines"]=[[[2,10],[3,-50],[10,10],[18,10]]]
        with self.assertRaisesRegex(ValueError,"doit rester"):
            pattern(project)

    def test_two_anchor_contour_accepts_two_curved_edges_and_rejects_retracing(self):
        piece={"id":"p","name":"Amande","vertices":[[0,0],[12,0]],
               "curves":{"0":[[3,-4],[9,-4]],"1":[[9,4],[3,4]]}}
        project={"garment":"custom","settings":{"customPieces":[piece]}}
        draft=pattern(project)["pieces"][0]
        self.assertEqual(len(draft["edgePaths"]),2)
        self.assertGreater(len(draft["points"]),20)
        for malformed in ([[1,2],None], [[1,2]], [[1,2],[900,0]]):
            piece["curves"]["0"]=malformed
            with self.assertRaises(ValueError):
                pattern(project)
        piece["curves"]["0"]=[[16,0],[-8,0]]
        with self.assertRaisesRegex(ValueError,"revient sur lui-même"):
            pattern(project)

    def test_unfold_reflects_both_tangents_and_reverses_their_order(self):
        project = make_drawing({"name":"Chemise","garment":"shirt","patternId":"overshirt",
                                "profile":"femme","settings":{},"measures":{}})
        panel = next(p for p in project["settings"]["customPieces"] if p["id"] == "back-yoke")
        project["settings"].update(customPieces=[panel], customSeams=[])
        panel["curves"] = {"0":[[.2,2.1],[.6,2.25]]}
        grown = develop_piece(project,panel["id"])
        unfolded = grown["settings"]["customPieces"][0]
        reflected_edge = 2*len(panel["vertices"])-3
        self.assertEqual(unfolded["curves"][str(reflected_edge)], [[-.6,2.25],[-.2,2.1]])
        edges = pattern(grown)["pieces"][0]["edgePaths"]
        self.assertEqual(edges[reflected_edge], [[-x,y] for x,y in reversed(edges[0])])
