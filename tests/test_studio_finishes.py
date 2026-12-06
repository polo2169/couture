import copy
import unittest

from atelier.custom_pattern import custom_pattern, construction_steps
from atelier.fabrics import validate_fabric
from atelier.piece_library import make_drawing
from atelier.server import render_pattern_pdf


def panel(pid):
    return {"id": pid, "name": pid.upper(), "vertices":[[0,0],[32,0],[32,40],[0,40]]}


def drawing(*finishes):
    front, back = panel("front"), panel("back")
    front["finishes"] = [{**f,"id":"fin-"+str(i)} for i,f in enumerate(finishes)]
    return {"name":"Essayage", "garment":"custom","profile":"femme","measures":{},
            "settings":{"customPieces":[front,back],"allowance":1}}


class StudioFinishTests(unittest.TestCase):
    def test_pairing_an_existing_row_uses_its_own_positions_and_preserves_partial_closures(self):
        project = drawing({"type":"button","position":[8,7],"count":3,"buttonStates":[True,False,True],
                           "target":{"pieceId":"back","holeId":"holes"}},
                          {"type":"fly","position":[6,8],"length":12,"zipPosition":.35,
                           "target":{"pieceId":"back","position":[9,10],"angle":-90}})
        front, back = project["settings"]["customPieces"]
        back["finishes"] = [{"type":"buttonhole","id":"holes","count":3,"spacing":6,"position":[7,5]}]
        result = custom_pattern(project)
        row,zipper = result["finishLinks"]
        self.assertEqual(row["targetPoints"],[[7,5],[7,11],[7,17]])
        self.assertEqual(row["buttonStates"],[True,False,True])
        self.assertEqual(len([m for m in result["pieces"][1]["finishMarks"] if m["type"]=="buttonhole"]),3)
        self.assertEqual(zipper["zipPosition"],.35)
        self.assertEqual(zipper["targetPoints"][-1],[21,10])
        for part in result["pieces"][2:]:
            self.assertTrue(any("ruban" in m["label"] for m in part["marks"]))
        self.assertTrue(render_pattern_pdf(project).startswith(b"%PDF-"))
        for key,value in (("buttonStates",[True]),("buttonStates",[True,1,False])):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError,"chaque bouton"):
                custom_pattern(drawing({**front["finishes"][0],key:value,"target":{"pieceId":"back","position":[7,5]}}))
        back["finishes"][0]["count"]=2
        with self.assertRaisesRegex(ValueError,"une boutonnière par bouton"):
            custom_pattern(project)

    def test_outer_hem_and_lining_have_distinct_cutlines_and_separate_bolts(self):
        for reflected in (False,True):
            p = drawing({"type":"hem","edge":2,"depth":3},{"type":"lining"})
            if reflected:
                p["settings"]["customPieces"][0]["vertices"] = [[-x,y] for x,y in panel("p")["vertices"]]
            d = custom_pattern(p)
            front,_,lining = d["pieces"]
            self.assertEqual(d["openPieceCount"],0)
            self.assertEqual(max(y for x,y in front["points"]),44)
            self.assertEqual(max(y for x,y in lining["points"]),41)
            self.assertEqual(front["seam"],lining["seam"])
            self.assertEqual(d["materialLayouts"][0]["material"],"lining")
            self.assertEqual([x["pieceId"] for x in d["materialLayouts"][0]["layout"]["placements"]],[lining["id"]])
            self.assertFalse(any(m["type"]=="finish" for m in lining["marks"]))
            self.assertEqual(lining["finishSource"],front["id"])
            self.assertTrue(render_pattern_pdf(p).startswith(b"%PDF-"))

    def test_hardware_references_both_panels_and_is_separate_from_ordinary_seams(self):
        mate={"pieceId":"back", "position":[12,8],"angle":30}
        p=drawing({"type":"button", "count":3, "diameter":1.8,"position":[7,5],"spacing":4,"target":mate,"closed":False},
                  {"type":"fly", "length":12,"width":3,"position":[2,9],"target":{"pieceId":"back","position":[4,8]}})
        d=custom_pattern(p)
        front,back,facing,shield=d["pieces"]
        button,zipper=d["finishLinks"]
        self.assertFalse(button["closed"])
        self.assertEqual(button["points"],[[7,5],[7,9],[7,13]])
        self.assertEqual(len([m for m in back["finishMarks"] if m["type"]=="buttonhole"]),3)
        self.assertEqual(button["targetPoints"][0],[12,8])
        self.assertTrue(zipper["closed"])
        self.assertEqual(zipper["targetPoints"][-1],[4,20])
        self.assertEqual(len(facing["seam"]),5)
        self.assertEqual(shield["marks"][0]["type"],"fold")
        self.assertEqual(d["customSeams"],[])
        self.assertIn("3 bouton", " ".join(d["supplies"]))
        p["settings"]["customPieces"][1]["closed"]=False
        self.assertEqual(custom_pattern(p)["finishLinks"],[])

    def test_pocket_and_collar_are_cut_to_the_finished_measurements(self):
        p=drawing({"type":"pocket","position":[14,17],"width":10,"height":14,"depth":2.5,"shape":"round"},
                  {"type":"collar","edge":0,"height":2.8})
        d=custom_pattern(p)
        pocket,collar=d["pieces"][2:]
        self.assertEqual(min(y for x,y in pocket["points"]),-3.5)
        self.assertEqual(collar["seam"],[[0,0],[32,0],[32,5.6],[0,5.6]])
        self.assertTrue(any("Entrée" in m["label"] for m in d["pieces"][0]["marks"]))
        self.assertTrue(any("Col droit" in row["title"] for row in construction_steps(d)))
        self.assertEqual(pocket["marks"][0]["points"],pocket["seam"][:2])
        p["settings"]["customPieces"][0]["finishes"][0]["position"]=[2,2]
        with self.assertRaisesRegex(ValueError,"dépasse"):
            custom_pattern(p)

    def test_imported_native_lining_is_not_duplicated_or_charged_for_outer_finishes(self):
        p=make_drawing({"name":"Robe","profile":"femme","garment":"dress","patternId":"strapless-dress","settings":{},"measures":{}})
        raw=p["settings"]["customPieces"][0]
        before=custom_pattern(p)["pieces"][0]
        raw["finishes"]=[{"id":"f","type":"lining"}]
        with self.assertRaisesRegex(ValueError,"déjà doublée"):
            custom_pattern(p)
        coords=raw["vertices"]
        edge=max(range(len(coords)-1),key=lambda i:(coords[i][1]+coords[i+1][1])/2)
        raw["finishes"]=[{"id":"f","type":"hem","edge":edge,"depth":1}]
        d=custom_pattern(p)
        front=next(q for q in d["pieces"] if q["id"]==raw["id"])
        liner=next(q for q in d["pieces"] if q.get("finishSource")==raw["id"])
        self.assertEqual(liner["points"],before["points"])
        self.assertEqual(front["quantity"],1)
        self.assertEqual(liner["materialCuts"][0]["quantity"],1)
        self.assertEqual([cut["material"] for cut in front["materialCuts"]],["fabric"])

    def test_custom_material_of_a_derived_cut_is_valid_and_used_on_its_own_plan(self):
        p=drawing({"type":"lining"})
        p["settings"]["pieceFabrics"]={"lining/front:fin-0-lining":{"kind":"satin","color":"#b3a896"}}
        validate_fabric(p["settings"],None)
        d=custom_pattern(p)
        self.assertTrue(any(p["pieceId"]=="front:fin-0-lining" for plan in d["materialLayouts"] for p in plan["layout"]["placements"]))
        self.assertTrue(render_pattern_pdf(p).startswith(b"%PDF-"))

    def test_same_finish_ref_on_duplicated_panels_has_distinct_cut_ids(self):
        p=drawing({"type":"pocket","position":[13,14]})
        p["settings"]["customPieces"][1]["finishes"]=copy.deepcopy(p["settings"]["customPieces"][0]["finishes"])
        cut_ids=[x["id"] for x in custom_pattern(p)["pieces"]]
        self.assertEqual(len(cut_ids),len(set(cut_ids)))

    def test_jacket_dedicated_front_lining_and_existing_old_drawings_are_identified_by_reference(self):
        p=make_drawing({"name":"Veste","garment":"jacket","patternId":"suit-jacket","profile":"femme","settings":{},"measures":{}})
        raw=p["settings"]["customPieces"]
        liner=next(item for item in raw if item["id"]=="frontLining")
        self.assertEqual(liner["nativeLiningFor"],"front")
        liner.pop("nativeLiningFor")
        front=next(item for item in raw if item["id"]=="front")
        draft=custom_pattern(p)
        piece=next(x for x in draft["pieces"] if x["id"]=="front")
        self.assertEqual(piece["nativeLiningId"],"frontLining")
        front["finishes"]=[{"type":"lining","id":"my-lining"}]
        with self.assertRaisesRegex(ValueError,"déjà doublée"):
            custom_pattern(p)
        raw.remove(liner)
        self.assertIn("front:my-lining-lining",[x["id"] for x in custom_pattern(p)["pieces"]])
        # An unrelated free drawing named like a catalogue front does not acquire a native layer.
        free=drawing({"id":"f","type":"lining"})
        free["settings"]["customPieces"][0]["id"]="front"
        free["settings"]["customPieces"].append(liner)
        self.assertNotIn("nativeLiningId",custom_pattern(free)["pieces"][0])

    def test_rounded_shirt_tail_can_take_a_hem_across_multiple_sampled_edges(self):
        p=make_drawing({"name":"Chemise","garment":"shirt","patternId":"overshirt","profile":"femme","settings":{},"measures":{}})
        piece=next(x for x in p["settings"]["customPieces"] if x["id"]=="front")
        source=piece["vertices"]
        y=max(pt[1] for pt in source)
        edges=[i for i in range(len(source)) if (source[i][1]+source[(i+1)%len(source)][1])/2>y-4]
        piece["finishes"]=[{"type":"hem","id":"bas","edges":edges,"depth":2.5}]
        d=custom_pattern(p)
        self.assertGreater(max(pt[1] for pt in d["pieces"][0]["points"]),max(pt[1] for pt in piece["paper"]["points"]))

    def test_jacket_front_hem_keeps_native_vent_intersections_but_rejects_a_new_crossing(self):
        from atelier.custom_pattern import _turn
        def crossings(points):
            edges=list(zip(map(tuple,points),map(tuple,points[1:]+points[:1])))
            return {(a,b,c,d) for i,(a,b) in enumerate(edges) for c,d in edges[i+2:]
                    if _turn(a,b,c)*_turn(a,b,d)<0 and _turn(c,d,a)*_turn(c,d,b)<0}
        p=make_drawing({"name":"Veste","garment":"jacket","patternId":"suit-jacket","profile":"femme","settings":{},"measures":{}})
        raw=next(x for x in p["settings"]["customPieces"] if x["id"]=="front")
        before=next(x for x in custom_pattern(p)["pieces"] if x["id"]=="front")["points"]
        self.assertTrue(crossings(before))
        last=len(raw["vertices"])-1
        raw["finishes"]=[{"type":"hem","edge":last,"depth":3,"id":"bas"}]
        after=next(x for x in custom_pattern(p)["pieces"] if x["id"]=="front")["points"]
        self.assertNotEqual(before,after)
        self.assertEqual(crossings(after),crossings(before))
        self.assertTrue(render_pattern_pdf(p).startswith(b"%PDF-"))
        raw["finishes"][0]["edge"]=last-1
        with self.assertRaisesRegex(ValueError,rf"bord {last} de « Devant » recoupe"):
            custom_pattern(p)
