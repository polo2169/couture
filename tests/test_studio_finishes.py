import copy
import json
import math
from pathlib import Path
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
    def test_cuff_paper_matches_sleeve_and_has_its_own_fabric_and_marks(self):
        for style, ratio in (("band", 1), ("rib", .8)):
            p = drawing({"type":"cuff", "edge":2, "height":4.5, "style":style, "ratio":ratio,
                         "rows":2, "threadColor":"#B07041", "stitchLength":.35})
            p["settings"]["pieceFabrics"] = {"fabric/front:fin-0-cuff":{"kind":"satin","color":"#b3a896"}}
            validate_fabric(p["settings"], None)
            draft = custom_pattern(p)
            owner = draft["pieces"][0]
            cuff = next(cut for cut in draft["pieces"] if "cuffPaper" in cut)
            self.assertAlmostEqual(max(pt[0] for pt in cuff["seam"]), 32*ratio)
            self.assertEqual(max(pt[1] for pt in cuff["seam"]), 9)
            self.assertEqual(cuff["cuffPaper"], {"height":4.5,"length":32*ratio})
            self.assertEqual(sum(m["type"]=="notch" for m in cuff["marks"]), 3)
            self.assertEqual(sum(m.get("printRole")=="stitch" for m in cuff["marks"]), 2)
            mark, = owner["finishMarks"]
            self.assertEqual(mark["cutId"], cuff["id"])
            self.assertEqual(mark["threadColor"], "#b07041")
            self.assertEqual(mark["stitchLength"], .35)
            self.assertEqual(len(mark["stitchOffsets"]), 2)
            self.assertTrue(render_pattern_pdf(p).startswith(b"%PDF-"))
        with self.assertRaisesRegex(ValueError, "existe déjà"):
            custom_pattern(drawing({"type":"cuff","edge":2}, {"type":"hem","edge":2}))

    def test_buttoned_cuff_keeps_tab_outside_the_sleeve_length(self):
        cuff = {"type":"cuff","edge":2,"style":"buttoned","overlap":3,"diameter":1.3}
        project = drawing(cuff)
        draft = custom_pattern(project)
        cut = next(p for p in draft["pieces"] if p.get("cuffPaper"))
        self.assertEqual(cut["cuffPaper"]["length"], 35)
        self.assertEqual([m["points"][0][0] for m in cut["marks"] if m["type"]=="notch"], [8,16,24,32])
        button, hole = [m for m in cut["marks"] if m.get("printRole") in ("button","buttonhole")]
        self.assertEqual(button["center"], [1.5,2.5])
        self.assertEqual(hole["points"], [[32.7,2.5],[34.3,2.5]])
        mark = next(p for p in draft["pieces"] if p["id"]=="front")["finishMarks"][0]
        self.assertEqual(mark["slit"], hole["points"])
        track = next(m for m in cut["marks"] if m.get("printRole")=="stitch")["points"]
        self.assertEqual(mark["cuffStitches"], [track])
        self.assertEqual(track[0], track[-1])
        self.assertTrue(render_pattern_pdf(project).startswith(b"%PDF-"))
        with self.assertRaisesRegex(ValueError, "croisure"):
            custom_pattern(drawing({**cuff,"diameter":2.9}))

    def test_double_hem_replaces_allowance_once_and_leaves_lining_intact(self):
        p = drawing({"type":"lining"}, {"type":"hem","edge":2,"depth":3,"style":"double","turnUnder":1.2,"rows":2})
        for margin in (.5, 1, 2):
            p["settings"]["allowance"] = margin
            draft = custom_pattern(p)
            front = draft["pieces"][0]
            lining = next(x for x in draft["pieces"] if x.get("material")=="lining")
            self.assertAlmostEqual(max(y for x,y in front["points"]), 44.2)
            self.assertAlmostEqual(max(y for x,y in lining["points"]), 40+margin)
            paths = front["finishMarks"][-1]["paths"]
            self.assertEqual([m["role"] for m in paths], ["fold","fold","stitch","stitch"])
            self.assertEqual(paths[1]["points"][0][1],43)

    def test_mandarin_stand_and_italian_collar_are_separate_cuts(self):
        for shape in ("mandarin", "spread", "point", "round", "straight"):
            draft = custom_pattern(drawing({"type":"collar","edge":0,"height":3,"shape":shape,"rows":2}))
            trims = [part for part in draft["pieces"] if "collarPaper" in part]
            self.assertEqual(len(trims), 1 if shape in ("mandarin", "straight") else 2)
            mark, = draft["pieces"][0]["finishMarks"]
            self.assertEqual(mark.get("standOnly",False), shape=="mandarin")
            self.assertEqual(sum(m.get("printRole")=="stitch" for part in trims for m in part["marks"]), 2)
            if shape=="mandarin":
                self.assertTrue(all(s[1]==0 for s in mark["collarProfile"]))
                self.assertTrue(mark["cutId"].endswith("-stand"))
            if shape=="spread":
                self.assertGreater(abs(mark["collarProfile"][0][2]), 3)

    def test_vertical_slits_follow_the_paired_row_and_validate_overlap(self):
        button = {"type":"button","position":[8,7],"buttonMaterial":"pearl","thickness":.24,
                  "sewing":"cross","threadColor":"#E1D7C8","count":3,"holeLength":2,
                  "slitDirection":"vertical","target":{"pieceId":"back","position":[9,5]}}
        front, back = custom_pattern(drawing(button))["pieces"]
        self.assertEqual(front["finishMarks"][0]["threadColor"],"#e1d7c8")
        self.assertEqual(front["finishMarks"][1]["sewing"],"cross")
        self.assertEqual(front["finishMarks"][1]["thickness"],.24)
        self.assertEqual(back["finishMarks"][1]["paths"][0]["points"],[[9,9],[9,11]])
        for bad in ({"spacing":2},{"buttonMaterial":"invalid"},{"thickness":2},{"threadColor":"x"}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                custom_pattern(drawing({**button,**bad}))

    def test_invalid_folding_settings_are_rejected(self):
        for f in ({"type":"hem","style":"double","depth":1,"turnUnder":2},
                  {"type":"hem","style":"turnup","rows":True},{"type":"cuff","rows":3},
                  {"type":"cuff","style":"rib","ratio":.5},{"type":"collar","stitchLength":0}):
            with self.subTest(f=f), self.assertRaises(ValueError):
                custom_pattern(drawing({**f,"edge":2}))

    def test_both_tapes_share_hardware_stops_and_number_of_teeth(self):
        for style in ("metal", "molded", "coil", "invisible"):
            zip_def = {"type":"zipper","edge":1,"target":{"pieceId":"back","edge":3},
                       "zipStyle":style,"chainWidth":.6,"tapeWidth":1.25,"zipPull":"ring",
                       "tapeColor":"#414956","teethColor":"#9238ad","sliderColor":"#CDCDCD",
                       "rows":2,"stitchLength":.45}
            project = drawing(zip_def)
            # A small fit difference must not create an extra tooth on one side.
            project["settings"]["customPieces"][1]["vertices"][3][1] = 40.9
            result = custom_pattern(project)
            a,b = [p["finishMarks"][0] for p in result["pieces"]]
            link, = result["finishLinks"]
            self.assertEqual(a["toothCount"], b["toothCount"])
            self.assertEqual(link["separable"], style!="invisible")
            self.assertEqual(len(link["tapePoints"]),len(link["points"]))
            self.assertAlmostEqual(link["tapePoints"][0][0],30.75)
            self.assertAlmostEqual(link["targetTapePoints"][0][0],1.25)
            for mark in (a,b):
                self.assertEqual(mark["zipStyle"],style)
                self.assertEqual(mark["zipPull"],"ring")
                self.assertEqual(mark["sliderColor"],"#cdcdcd")
                self.assertEqual(mark["stitchLength"],.45)
                self.assertEqual([p["role"] for p in mark["paths"]],["zipper","stitch","stitch","notch","notch"])
            self.assertTrue(any("6 mm" in x and "12.5 mm" in x for x in result["supplies"]))
            self.assertTrue(render_pattern_pdf(project).startswith(b"%PDF-"))

    def test_zipper_hardware_validation_and_concealed_sewn_side(self):
        zipper = {"type":"zipper","edge":1,"target":{"pieceId":"back","edge":3}}
        for bad in ({"zipStyle":"x"}, {"zipPull":"x"}, {"tapeWidth":.7,"chainWidth":1},
                    {"sliderColor":"#acf"}, {"teethColor":None}, {"separable":1}, {"chainWidth":True},
                    {"zipStyle":"invisible","separable":True}, {"rows":3}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                custom_pattern(drawing({**zipper,**bad}))
        draft = custom_pattern(drawing({**zipper,"zipStyle":"invisible"}))
        for p in draft["pieces"]:
            self.assertFalse(any(path["role"]=="stitch" for path in p["finishMarks"][0]["paths"]))

    def test_fly_has_fixed_bottom_stop_and_one_strip_on_each_facing(self):
        project = drawing({"type":"fly","position":[6,8],"length":12,"zipStyle":"coil","zipPosition":0,
                           "tapeWidth":1.2,"target":{"pieceId":"back","position":[11,8]}})
        draft = custom_pattern(project)
        self.assertIs(draft["finishLinks"][0]["separable"],False)
        marks=[p["finishMarks"][0] for p in draft["pieces"] if p["id"] in ("front","back")]
        self.assertEqual(marks[0]["toothCount"],marks[1]["toothCount"])
        self.assertAlmostEqual(marks[0]["tapeEdge"][0][0],7.2)
        self.assertAlmostEqual(marks[1]["tapeEdge"][0][0],9.8)
        self.assertTrue(all(m["zipStyle"]=="coil" for m in marks))

    def test_edge_zipper_walks_opposite_contours_and_prints_each_tape(self):
        project = drawing({"type":"zipper", "edges":[1], "target":{"pieceId":"back", "edges":[3,4]},
                           "zipPosition":.35})
        back = project["settings"]["customPieces"][1]
        back["vertices"].append([0,31])
        draft = custom_pattern(project)
        first, second = draft["pieces"]
        link, = draft["finishLinks"]
        self.assertEqual(link["zipPosition"], .35)
        self.assertEqual(link["points"][0], [32,0])
        self.assertEqual(link["targetPoints"][-1], [0,40])
        self.assertEqual([p[1] for p in link["points"]], [p[1] for p in link["targetPoints"]])
        self.assertEqual(first["finishMarks"][0]["id"], "fin-0")
        self.assertEqual(second["finishMarks"][0]["id"], "front:fin-0")
        for panel in [first, second]:
            self.assertTrue(any("ruban" in m["label"] for m in panel["marks"]))
        self.assertTrue(any("40 cm" in supply for supply in draft["supplies"]))
        self.assertTrue(render_pattern_pdf(project).startswith(b"%PDF-"))
        project["settings"]["customPieces"][0]["finishes"][0]["target"]["reverse"] = False
        reversed_link, = custom_pattern(project)["finishLinks"]
        self.assertEqual(reversed_link["targetPoints"][0], [0,40])
        back["vertices"] = [[-x,y] for x,y in back["vertices"]]
        mirrored = custom_pattern(project)["pieces"][1]["finishMarks"][0]["paths"][1]
        self.assertTrue(all(x<0 for x,y in mirrored["points"]))

    def test_short_zipper_ends_and_optional_seam_follow_the_two_selected_paths(self):
        ref = {"type":"zipper", "edges":[1], "zipRange":[.1,.65], "zipPosition":0, "sewBelow":True,
               "target":{"pieceId":"back", "edges":[3,4], "zipRange":[.1,.65]}}
        project = drawing(ref)
        project["settings"]["customPieces"][1]["vertices"].append([0,17])
        draft = custom_pattern(project)
        link, = draft["finishLinks"]
        self.assertFalse(link["separable"])
        self.assertEqual(link["points"][0], [32,4])
        self.assertEqual(link["points"][-1], [32,26])
        self.assertEqual(link["targetPoints"][0], [0,4])
        self.assertEqual(link["targetPoints"][-1], [0,26])
        self.assertEqual(link["sewnPoints"][-1], [32,40])
        self.assertEqual(link["targetSewnPoints"][-1], [0,40])
        self.assertEqual(len(link["sewnPoints"]), len(link["targetSewnPoints"]))
        for p in draft["pieces"]:
            marks = {m["label"]:m for m in p["marks"] if m.get("finishType")=="zipper"}
            self.assertEqual(marks["Haut du zip"]["points"][0][1], 4)
            self.assertEqual(marks["Base du zip"]["points"][0][1], 26)
            self.assertEqual(marks["Couture sous le zip"]["points"][0][1], 26)
        self.assertTrue(any("22 cm" in supply for supply in draft["supplies"]))
        self.assertTrue(render_pattern_pdf(project).startswith(b"%PDF-"))

    def test_partial_zipper_with_curve_uses_arclength_and_can_be_reversed(self):
        ref = {"type":"zipper","edge":1, "zipRange":[.15,.75],
               "target":{"pieceId":"back","edge":1,"reverse":True,"zipRange":[.25,.85]}}
        project = drawing(ref)
        for p in project["settings"]["customPieces"]:
            p["curves"] = {"1":[44,20]}
        draft = custom_pattern(project)
        link, = draft["finishLinks"]
        a,b = [p["finishMarks"][0]["paths"][0]["points"] for p in draft["pieces"]]
        self.assertGreater(len(a), 2)
        self.assertEqual(a,list(reversed(b)))
        self.assertGreater(a[0][0], 32)
        self.assertNotIn("sewnPoints",link)
        length = sum(math.dist(i,j) for i,j in zip(a,a[1:]))
        self.assertAlmostEqual(length, .6*draft["pieces"][0]["edgeLengths"][1], places=3)

    def test_invalid_short_zipper_ranges_and_lower_seams_are_refused(self):
        ref = {"type":"zipper", "edge":1, "target":{"pieceId":"back", "edge":3}}
        for limits in (None,[.2],[.2,0],[True,1],[0,1.1],[0,.002],["a",.3],[-1,.2]):
            with self.subTest(limits=limits), self.assertRaises(ValueError):
                custom_pattern(drawing({**ref, "zipRange":limits}))
        for bad in ({"sewBelow":True},{"sewBelow":"yes"},{"sewBelow":True,"separable":True},
                    {"sewBelow":True,"zipRange":[0,.5],"target":{**ref["target"],"zipRange":[.1,.6]}}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                custom_pattern(drawing({**ref,**bad}))

    def test_edge_zipper_rejects_missing_mismatched_closed_and_sewn_edges(self):
        ref = {"type":"zipper", "edge":1, "target":{"pieceId":"back", "edge":3}}
        for item in ({**ref, "target":None}, {**ref, "target":{"pieceId":"back", "edge":2}},
                     {**ref, "edges":[0,1,2,3]}, {**ref, "zipPosition":2}):
            with self.subTest(item=item), self.assertRaises(ValueError):
                custom_pattern(drawing(item))
        with self.assertRaisesRegex(ValueError, "déjà cousu ou zippé"):
            custom_pattern(drawing(ref, ref))
        project = drawing(ref)
        project["settings"]["customSeams"] = [{"a":{"pieceId":"front","edge":1}, "b":{"pieceId":"back","edge":1}}]
        with self.assertRaisesRegex(ValueError, "déjà cousu ou zippé"):
            custom_pattern(project)

    def test_double_topstitch_follows_both_orientations_without_changing_the_cut(self):
        project = drawing({"type":"topstitch","edges":[1,2],"offset":.5,"spacing":.25,
                           "rows":2,"color":"#56789a","name":"Bas de manche"})
        for reflected in (False,True):
            if reflected:
                project["settings"]["customPieces"][0]["vertices"] = [[-x,y] for x,y in panel("front")["vertices"]]
            result = custom_pattern(project)
            host, _ = result["pieces"]
            detail, = host["finishMarks"]
            self.assertEqual((detail["spacing"], detail["color"]), (.25, "#56789a"))
            for path, distance in zip(detail["paths"], [.5,.9], strict=True):
                inner_x = (32-distance)*(-1 if reflected else 1)
                self.assertEqual(path["points"], [[inner_x,0],[inner_x,40-distance],[0,40-distance]])
            self.assertEqual(max(y for x,y in host["points"]),41)
            self.assertTrue(any("Bas de manche" in step["title"] for step in construction_steps(result)))
        self.assertTrue(render_pattern_pdf(project).startswith(b"%PDF-"))

    def test_topstitch_ends_at_angled_outline_and_validates_thread(self):
        project = drawing({"type":"topstitch","edge":0,"offset":1})
        project["settings"]["customPieces"][0]["vertices"] = [[0,0],[20,0],[15,10],[5,10]]
        host = custom_pattern(project)["pieces"][0]
        self.assertEqual(host["finishMarks"][0]["paths"][0]["points"], [[.5,1],[19.5,1]])
        for patch in ({"color":"orange"},{"rows":True},{"offset":0},{"spacing":2}):
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                custom_pattern(drawing({"type":"topstitch","edge":1,**patch}))

    def test_button_markings_follow_the_row_angle_and_use_its_hardware(self):
        project = drawing({"type":"button","position":[8,7],"angle":90,"diameter":2,"holes":2,"color":"#DD8866","count":2})
        rows = custom_pattern(project)["pieces"][0]["finishMarks"]
        for mark in rows:
            self.assertEqual(mark["color"],"#dd8866")
            self.assertEqual(mark["holes"],2)
            self.assertEqual([path["role"] for path in mark["paths"]], ["outline","perforation","perforation"])
            self.assertEqual(mark["axis"],[mark["center"][0],mark["center"][1]+.5])
        for patch in ({"color":"bleu"},{"holes":3},{"holes":True}):
            with self.subTest(patch=patch), self.assertRaisesRegex(ValueError,"bouton"):
                custom_pattern(drawing({"type":"button","position":[8,7],**patch}))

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

    def test_shaped_collars_share_their_sewing_line_and_fit_the_selected_neckline(self):
        for shape in ("round", "point"):
            p = drawing({"type":"collar","edge":0,"shape":shape,"height":3,"fallHeight":5})
            p["settings"]["customPieces"][0]["curves"] = {"0":[16,9]}
            p["settings"]["pieceFabrics"] = {"fabric/front:fin-0-stand":{"kind":"satin","color":"#badede"}}
            validate_fabric(p["settings"],None)
            host, _, stand, collar = custom_pattern(p)["pieces"]
            mark = host["finishMarks"][0]
            self.assertEqual((mark["standCutId"],mark["cutId"]),(stand["id"],collar["id"]))
            self.assertEqual((stand["quantity"],collar["quantity"]),(2,2))
            profile = mark["collarProfile"]
            neckline = stand["seam"][:len(profile)]
            length = lambda points: sum(math.dist(a,b) for a,b in zip(points,points[1:]))
            self.assertAlmostEqual(length(neckline),length(host["edgePaths"][0]),places=3)
            self.assertEqual(collar["seam"][:len(profile)],stand["seam"][len(profile):][::-1])
            self.assertAlmostEqual(max(row[1] for row in profile),5)
            mid = profile[len(profile)//2]
            self.assertEqual(mid[0],.5)
            if shape == "round":
                self.assertLess(profile[0][1], mid[1]*.4)
                self.assertEqual(profile[0][2],0)
            else:
                self.assertGreater(profile[0][1],mid[1])
                self.assertLess(profile[0][2],0)
            self.assertTrue(render_pattern_pdf(p).startswith(b"%PDF-"))

    def test_retouching_a_collar_changes_its_paper_and_mounted_profile(self):
        project = drawing({"type":"collar","shape":"point","height":3,"edge":0})
        finish = project["settings"]["customPieces"][0]["finishes"][0]
        base_host, _, base_stand, base_leaf = custom_pattern(project)["pieces"]
        finish["contourEdits"] = {"stand":[[0,0],[0,0],[0,1.2],[0,0],[0,0]],
                                  "leaf":[[.4,1.1],[0,0],[0,0],[0,0],[0,0]]}
        host, _, stand, leaf = custom_pattern(project)["pieces"]
        self.assertEqual(len(leaf["collarPaper"]["controls"]),5)
        width = len(host["finishMarks"][0]["collarProfile"])
        self.assertEqual(stand["seam"][:width], base_stand["seam"][:width])
        self.assertEqual(leaf["seam"][:width], stand["seam"][width:][::-1])
        self.assertNotEqual(base_leaf["points"], leaf["points"])
        self.assertAlmostEqual(stand["collarPaper"]["controls"][2]["point"][1] -
                               base_stand["collarPaper"]["controls"][2]["point"][1], 1.2)
        first = base_host["finishMarks"][0]["collarProfile"]
        last = host["finishMarks"][0]["collarProfile"]
        self.assertAlmostEqual(last[0][1] - first[0][1],1.1)
        self.assertAlmostEqual(last[0][2] - first[0][2],.4)
        self.assertAlmostEqual(next(row[3] for row in last if row[0]==.5),4.2)
        project["settings"]["customPieces"][0]["vertices"][1][0] = 38
        longer = custom_pattern(project)["pieces"]
        self.assertGreater(longer[-2]["collarPaper"]["controls"][-1]["point"][0],stand["collarPaper"]["controls"][-1]["point"][0])
        self.assertAlmostEqual(next(row[3] for row in longer[0]["finishMarks"][0]["collarProfile"] if row[0]==.5),4.2)
        self.assertTrue(render_pattern_pdf(project).startswith(b"%PDF-"))

    def test_straight_collar_keeps_its_fold_and_validates_retouches(self):
        project = drawing({"type":"collar","height":2.5,"edge":0})
        finish = project["settings"]["customPieces"][0]["finishes"][0]
        finish["contourEdits"] = {"leaf":[[0,0],[0,0],[0,1.4],[0,0],[0,0]]}
        host, _, leaf = custom_pattern(project)["pieces"]
        self.assertEqual(leaf["marks"][0]["points"], [[0,2.5],[32,2.5]])
        self.assertIn([16,6.4],leaf["seam"])
        self.assertEqual(leaf["collarPaper"]["controls"][2]["point"], [16,6.4])
        self.assertAlmostEqual(next(row[1] for row in host["finishMarks"][0]["collarProfile"] if row[0]==.5),3.9)
        finish["contourEdits"]["leaf"][2][1]=-10
        with self.assertRaisesRegex(ValueError,"cassure"):
            custom_pattern(project)

    def test_collar_mounts_from_opening_to_opening_on_three_distinct_panels(self):
        project = drawing()
        a = dict(id="left",name="Pan 1",vertices=[[0,4],[6,0],[15,2],[15,25],[0,25]])
        b = dict(id="right",name="Pan 2",vertices=[[0,6],[0,25],[-15,25],[-15,2],[-8,0]])
        back = dict(id="back",name="Dos",vertices=[[-15,2],[-8,0],[6,0],[15,2],[15,25],[-15,25]])
        f = dict(id="collar",type="collar",edge=0,backNeck=dict(pieceId="back",edge=1),otherFront=dict(pieceId="right",edge=4))
        a["finishes"]=[f]
        project["settings"].update(customPieces=[a,back,b], customSeams=[
            {"a":dict(pieceId="left",edge=1),"b":dict(pieceId="back",edge=2)},
            {"a":dict(pieceId="right",edge=3),"b":dict(pieceId="back",edge=0)}])
        for shape in ("point","round","straight"):
            f["shape"]=shape
            draft=custom_pattern(project)
            fa,rear,fb,*cuts=draft["pieces"]
            marks=[part["finishMarks"][0] for part in (fa,rear,fb)]
            self.assertEqual([m["collarSection"] for m in marks],[0,1,2])
            self.assertEqual([m["splitFront"] for m in marks],[True,False,True])
            self.assertEqual([m["paths"][0]["points"] for m in marks],[[[0,4],[6,0]],[[6,0],[-8,0]],[[-8,0],[0,6]]])
            self.assertEqual({m["cutId"] for m in marks},{cuts[-1]["id"]})
            run = math.hypot(4,6)+14+10
            self.assertEqual(len(cuts),1 if shape=="straight" else 2)
            if shape=="straight":
                self.assertAlmostEqual(cuts[0]["seam"][1][0],run,places=4)
            else:
                neckline=cuts[0]["seam"][:len(cuts[0]["seam"])//2]
                self.assertAlmostEqual(sum(math.dist(u,v) for u,v in zip(neckline,neckline[1:])),run,places=4)
            self.assertTrue(render_pattern_pdf(project).startswith(b"%PDF-"))
        f["otherFront"]["pieceId"]="left"
        with self.assertRaisesRegex(ValueError,"pan devant distinct"):
            custom_pattern(project)

    def test_complete_collar_starts_at_center_front_and_uses_both_tee_necklines(self):
        project = json.loads((Path(__file__).resolve().parents[1]/"atelier/studio-starter.json").read_text())
        front, back = project["settings"]["customPieces"][:2]
        finish = dict(id="shirt-collar",type="collar",edge=3,shape="point",backNeck=dict(pieceId="back",edges=[3]))
        front["finishes"] = [finish]
        project["settings"]["pieceFabrics"] = {"fabric/front:shirt-collar-stand":{"kind":"satin","color":"#eccdda"}}
        validate_fabric(project["settings"],None)
        length = lambda pts: sum(math.dist(a,b) for a,b in zip(pts,pts[1:]))
        def neckline(mark):
            return mark["paths"][0]["points"]
        for shape in ("point","round"):
            finish["shape"] = shape
            draft = custom_pattern(project)
            host, rear, _, _, stand, collar = draft["pieces"]
            first,last = host["finishMarks"]
            across, = rear["finishMarks"]
            self.assertEqual(across["id"],"front:shirt-collar")
            self.assertEqual((first["collarSection"],across["collarSection"],last["collarSection"]),(0,1,2))
            self.assertAlmostEqual(neckline(first)[0][0],0,places=4)
            self.assertEqual(neckline(first)[0],neckline(last)[-1])
            self.assertEqual(neckline(across),rear["edgePaths"][3])
            self.assertAlmostEqual(length(neckline(first))+length(neckline(last)),length(host["edgePaths"][3]),places=4)
            total = sum(length(neckline(m)) for m in (first,across,last))
            self.assertAlmostEqual(length(stand["seam"][:len(stand["seam"])//2]),total,places=3)
            self.assertEqual(first["collarProfile"][-1][1:],across["collarProfile"][0][1:])
            self.assertEqual(across["collarProfile"][-1][1:],last["collarProfile"][0][1:])
            for m in (first,across,last):
                self.assertEqual(m["cutId"],collar["id"])
                self.assertEqual(m["standCutId"],stand["id"])
            notches = [m["label"] for m in collar["marks"] if m["type"]=="notch"]
            self.assertEqual(notches,["Milieu dos","Épaule 1","Épaule 2"])
            self.assertEqual({m["label"] for m in stand["marks"] if m["type"]=="notch"},
                             set(notches)|{v+" · encolure" for v in notches})
            self.assertTrue(render_pattern_pdf(project).startswith(b"%PDF-"))
        finish["backNeck"]["reverse"] = True
        rear = custom_pattern(project)["pieces"][1]
        self.assertEqual(neckline(rear["finishMarks"][0]),rear["edgePaths"][3][::-1])
        project["settings"]["customSeams"] = []
        back["closed"] = False
        self.assertFalse(any(piece.get("finishId")==finish["id"] for piece in custom_pattern(project)["pieces"]))
        finish["backNeck"]["pieceId"]="absent"
        with self.assertRaisesRegex(ValueError,"introuvable"):
            custom_pattern(project)

    def test_shield_pocket_matches_the_imprint_and_keeps_straight_sides(self):
        p = drawing({"type":"pocket","position":[14,17],"width":10,"height":12,"depth":2.5,"shape":"shield","angle":90})
        host, _, pocket = custom_pattern(p)["pieces"]
        rim, mouth, stitches = host["finishMarks"][0]["paths"]
        self.assertEqual(mouth["points"],rim["points"][:2])
        self.assertEqual(stitches["points"],rim["points"][1:])
        self.assertEqual(pocket["seam"],[[0,0],[10,0],[10,9.7],[5,12],[0,9.7]])
        self.assertEqual(rim["points"][2],[10.3,22])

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
