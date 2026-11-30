import copy
import unittest

from atelier.custom_pattern import custom_pattern
from atelier.drawing_template import reference
from atelier.pattern import _offset, _piece, _pleat_mark
from test_api import request


def drawing(fold=False):
    base = [[0, 0], [15, 0], [15, 20], [0, 20]]
    marks = [_pleat_mark([((x, 0), (x, 20)) for x in (4, 6, 8)]),
             {"type": "notch", "label": "Cran", "points": [[15, 8], [14, 8]]}]
    piece = _piece("test", "Panneau", base, [1, 2, 4, 0 if fold else .75], 1, marks,
                   "1 au pli" if fold else "1 pièce", fold)
    paper = reference(piece)
    raw = {"id": "test", "name": "Panneau", "quantity": 1, "closed":True, "vertices":copy.deepcopy(base), "paper": paper}
    return {"name":"Référence", "profile":"femme", "garment":"custom", "settings":{
        "customPieces":[raw], "fabricWidth":200,"fabricFold":False}, "measures": {}}


class TemplateGeometryTests(unittest.TestCase):
    def assert_path(self, actual, expected):
        self.assertEqual(len(actual), len(expected))
        for a,b in zip(actual, expected):
            self.assertAlmostEqual(a[0], b[0], places=4)
            self.assertAlmostEqual(a[1], b[1], places=4)

    def test_rotation_transports_cut_darts_marks_pleat_and_grain(self):
        for native_cut in (False, True):
            with self.subTest(native_cut=native_cut):
                p = drawing()
                raw = p["settings"]["customPieces"][0]
                paper = raw["paper"]
                if native_cut:
                    # Independent mitres and vent-like corners, not one cut vertex per stitching vertex.
                    paper["points"] = [[-1, -1], [15,-1], [17,0], [17,19], [16,24], [-1,24]]
                def rotate(point):
                    x,y = point
                    return [30-y, 5+x]
                raw["vertices"] = list(map(rotate, raw["vertices"]))
                result = custom_pattern(p)["pieces"][0]
                self.assert_path(result["points"], list(map(rotate, paper["points"])))
                self.assert_path(result["grain"], list(map(rotate, paper["grain"])))
                for a,b in zip(result["marks"],paper["marks"]):
                    self.assert_path(a["points"], list(map(rotate,b["points"])))
                a,b = result["marks"][0],paper["marks"][0]
                for guide, source in zip(a["guides"], b["guides"]):
                    self.assert_path(guide["points"], list(map(rotate,source["points"])))
                self.assertAlmostEqual(a["intakeCm"],4)

    def test_slanted_edge_retains_physical_allowance_and_marks_move_with_shear(self):
        p = drawing()
        raw = p["settings"]["customPieces"][0]
        def shear(point):
            x, y = point
            return [x+y*.3, y]
        raw["vertices"] = list(map(shear, raw["vertices"]))
        result = custom_pattern(p)["pieces"][0]
        self.assert_path(result["points"], _offset(raw["vertices"], [1,2,4,.75]))
        self.assert_path(result["grain"], list(map(shear,raw["paper"]["grain"])))
        self.assert_path(result["marks"][1]["points"], list(map(shear,raw["paper"]["marks"][1]["points"])))

    def test_curved_edge_with_inserted_vertex_has_no_margin_at_fold(self):
        p = drawing(fold=True)
        raw = p["settings"]["customPieces"][0]
        raw["vertices"].insert(2,[17,10])
        raw["paperPositions"] = [0,1,1.5,2,3]
        raw["curves"] = {"1":[18,4]}
        result = custom_pattern(p)["pieces"][0]
        seam = result["seam"]
        self.assertGreater(len(seam),len(raw["vertices"]))
        self.assert_path(result["points"], _offset(seam, [1]+[2]*(len(seam)-3)+[4,0]))
        self.assertEqual([result["points"][i][0] for i in (0,-1)], [0,0])


class InvalidPaperImportTests(unittest.IsolatedAsyncioTestCase):
    async def test_invalid_references_return_422_at_normal_http_entry(self):
        for case in ("all_equal","near_zero_edge","crossed_source","flat_cut","grain","short_pleat","guides_elsewhere",
                     "guide_type","net","materials","fold","not_pair","missing","open","lineage"):
            with self.subTest(case=case):
                p=drawing()
                raw=p["settings"]["customPieces"][0]
                paper=raw["paper"]
                if case=="all_equal":paper["vertices"]=[[1,1]]*4
                elif case=="near_zero_edge":paper["vertices"][1]=[1e-250,0]
                elif case=="crossed_source":paper["vertices"][1],paper["vertices"][2]=paper["vertices"][2],paper["vertices"][1]
                elif case=="flat_cut":paper["points"]=[[0,0],[2,0],[6,0]]
                elif case=="grain":paper["grain"]=[[1,1],[1,1]]
                elif case=="short_pleat":paper["marks"][0]["points"]=[[1,1]]
                elif case=="guides_elsewhere":paper["marks"][1]["guides"]=[{"error":1}]
                elif case=="guide_type":paper["marks"][0]["guides"][1]["points"] = [True]
                elif case=="net":paper["materialCuts"]=[dict(material="fabric", quantity=1, pair=False, net=[1])]
                elif case=="materials":paper["materialCuts"]=[dict(material="fabric", quantity=1, pair=False)]*2
                elif case=="fold":paper["fold"]=True
                elif case=="not_pair":paper["pair"]=True
                elif case=="missing":del paper["fold"]
                elif case=="open":raw["closed"]=False; paper["grain"]=[]
                elif case=="lineage":raw["paperPositions"]=[1,1,2,3]
                status, body, _ = await request("POST","/api/pattern",p)
                self.assertEqual(status, 422, body)
                self.assertIn(b"detail", body)
