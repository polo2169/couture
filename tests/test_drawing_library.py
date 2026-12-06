import copy
import unittest

from atelier.custom_pattern import custom_pattern
from atelier.drawing_development import develop_piece
from atelier.piece_library import make_drawing
from atelier.pattern import pattern
from atelier.server import render_pattern_pdf


def project(garment, model=None, settings=None):
    p = {"name":"Essayage","garment":garment,"profile":"femme","settings":settings or {}, "measures":{}}
    if model:
        p["patternId"] = model
    return p


class DrawingTemplatesTest(unittest.TestCase):
    def test_open_legacy_skirt_in_studio_keeps_profile_fittings_and_cutting_plan(self):
        from atelier.fitting import capture
        source = project("skirt", settings={"clothPhysics": {"preset": "cotton"}})
        del source["garment"]
        source.update(measurementReference={"name": "Mesures de juin"}, profileMeasures={"femme": {"hip": 98}},
                      profileLengths={"femme": 65})
        layout = pattern(source)["layout"]
        last = max(layout["placements"], key=lambda p: p["y"] + p["height"])
        move = {"x": last["x"], "y": round(layout["lengthCm"] + 3, 1)}
        source["settings"]["placement"] = {"base": layout["signature"], "moves": {last["id"]: move}}
        source["fittings"] = [capture(source, "Première toile")]
        before = copy.deepcopy(source)
        drawing = make_drawing(source)
        for key in ("measures", "measurementReference", "profileMeasures", "profileLengths", "fittings"):
            self.assertEqual(drawing[key], before[key])
            self.assertIsNot(drawing[key], source[key])
        self.assertEqual(drawing["settings"]["clothPhysics"], source["settings"]["clothPhysics"])
        self.assertEqual(drawing["settings"]["placement"], source["settings"]["placement"])
        self.assertTrue(custom_pattern(drawing)["layout"]["manual"])
        self.assertEqual(before, source)

    def test_internal_circles_on_fold_and_paired_paper_mirror_their_centres(self):
        for garment,model,pid,hand in (("shirt","overshirt","back-yoke",None),
                                       ("trousers","five-pocket-jeans","pocket-facing","gauche")):
            p = make_drawing(project(garment,model))
            raw = next(x for x in p["settings"]["customPieces"] if x["id"]==pid)
            a,b = raw["paper"]["grain"]
            x,y = [(lo+hi)/2 for lo,hi in zip(a,b)]
            raw["internalLines"] = [{"type":"circle","center":[x,y],"diameter":.6}]
            raw["sketchGuides"] = [{"sketchRole":"text","sketchText":"Côté","vertices":[[x,y]]}]
            developed = develop_piece(p,pid,hand)
            marks = [line for part in developed["settings"]["customPieces"] for line in part.get("internalLines",[])]
            self.assertEqual(marks, [raw["internalLines"][0],{"type":"circle","center":[-x,y],"diameter":.6}])
            guides = [g for part in developed["settings"]["customPieces"] for g in part.get("sketchGuides",[])]
            self.assertEqual([g["vertices"] for g in guides], [[[x,y]],[[-x,y]]])
            self.assertTrue(render_pattern_pdf(developed).startswith(b"%PDF-"))

    def test_catalogue_arranges_trouser_quarters_and_sleeves_on_their_limbs(self):
        jeans = make_drawing(project("trousers", "five-pocket-jeans"))["settings"]["customMounts"]
        self.assertEqual((jeans["front"]["zone"], jeans["front"]["face"]), ("leftLeg", "front"))
        self.assertEqual((jeans["back"]["zone"], jeans["back"]["face"]), ("rightLeg", "back"))
        self.assertNotIn("zone", jeans["waistband"])
        sleeve = make_drawing(project("shirt", "overshirt"))["settings"]["customMounts"]["sleeve"]
        self.assertEqual((sleeve["zone"], sleeve["face"]), ("leftArm", "left"))

    def test_unfold_shirt_and_dress_keep_cutline_grain_and_count(self):
        for garment,model,pid in (("shirt","overshirt","back-yoke"),("dress","gathered-dress","front")):
            catalog_project = project(garment,model)
            p = make_drawing(catalog_project)
            before = copy.deepcopy(p)
            half = next(x for x in custom_pattern(p)["pieces"] if x["id"]==pid)
            new = develop_piece(p,pid)
            full = next(x for x in custom_pattern(new)["pieces"] if x["id"]==pid)
            self.assertEqual(full["points"], half["points"]+[[-x,y] for x,y in half["points"][-2:0:-1]])
            self.assertEqual(full["quantity"],half["quantity"])
            self.assertEqual(full["grain"],half["grain"])
            self.assertFalse(full["fold"])
            self.assertEqual(len(full["edgePaths"]),2*(len(half["edgePaths"])-1))
            self.assertTrue(any(m["label"]=="Milieu du patron déplié" for m in full["marks"]))
            self.assertIn("une seule épaisseur",full["cutInstruction"])
            self.assertTrue(render_pattern_pdf(new).startswith(b"%PDF-"))
            self.assertEqual(before,p)
            original = next(x for x in pattern(catalog_project)["pieces"] if x["id"]==pid)
            self.assertTrue(original["fold"])
            self.assertEqual(original["points"],half["points"])

    def test_develop_real_jeans_pair_filters_sided_marks_and_keeps_cuts_and_fabric(self):
        p = make_drawing(project("trousers","five-pocket-jeans"))
        raw = next(x for x in p["settings"]["customPieces"] if x["id"] == "pocket-facing")
        self.assertTrue(any(m.get("hand") == "droite" for m in raw["paper"]["marks"]))
        new = develop_piece(p,raw["id"],"gauche")
        selected = [x for x in custom_pattern(new)["pieces"] if x["name"].startswith(raw["name"]+" ·")]
        left, right = selected
        self.assertEqual(sum(p["quantity"] for p in selected),raw["quantity"])
        self.assertFalse(any(m.get("hand")=="droite" for m in left["marks"]))
        self.assertTrue(any(m.get("hand")=="droite" for m in right["marks"]))
        self.assertEqual(right["points"],[[-x,y] for x,y in left["points"]])
        self.assertEqual(right["grain"],[[-x,y] for x,y in left["grain"]])
        self.assertFalse(left["pair"] or right["pair"])
        specs = new["settings"]["pieceFabrics"]
        self.assertEqual(specs["fabric/"+left["id"]],specs["fabric/"+right["id"]])
        self.assertTrue(render_pattern_pdf(new).startswith(b"%PDF-"))

    def test_converting_respects_existing_seams_and_refuses_ambiguous_handed_marks(self):
        p = make_drawing(project("trousers","five-pocket-jeans"))
        with self.assertRaisesRegex(ValueError,"côté porté"):
            develop_piece(p,"front")
        p["settings"]["customSeams"] = [{"a":{"pieceId":"front","edge":0},"b":{"pieceId":"back","edge":0}}]
        with self.assertRaisesRegex(ValueError,"Détachez"):
            develop_piece(p,"front","gauche")
        p["settings"]["customSeams"] = []
        p["settings"]["customPieces"][0]["paper"]["marks"].append(
            {"type":"construction","label":"Poche côté gauche","points":[[2,2],[4,2]]})
        with self.assertRaisesRegex(ValueError,"latéralisé"):
            develop_piece(p,"front","gauche")

    def test_developed_halves_follow_worn_side_on_an_arranged_arm_or_leg(self):
        for garment,model,pid,zone,face in (("shirt","overshirt","sleeve","Arm","front"),
                                          ("trousers","five-pocket-jeans","back","Leg","back")):
            p = make_drawing(project(garment,model))
            p["settings"]["customMounts"][pid].update(zone="left"+zone,face=face)
            new = develop_piece(p,pid,"droite")
            panels = [x for x in new["settings"]["customPieces"] if x["id"]==pid or x["id"].startswith("piece-")]
            mounts = [new["settings"]["customMounts"][x["id"]] for x in panels]
            self.assertEqual([(m["zone"],m["face"]) for m in mounts],[("right"+zone,face),("left"+zone,face)])

    def test_develop_layer_on_bias_preserves_the_mirrored_cut_and_net_allowance(self):
        project_copy = make_drawing(project("jacket","suit-jacket"))
        raw = next(x for x in project_copy["settings"]["customPieces"] if x["id"]=="chestPiece")
        pair = develop_piece(project_copy,"chestPiece","droite")
        layers = [p["paper"]["materialCuts"][0] for p in pair["settings"]["customPieces"]
                  if p["name"].startswith(raw["name"]+" ·")]
        self.assertEqual([x["material"] for x in layers], ["canvas","canvas"])
        self.assertEqual([x["quantity"] for x in layers], [1,1])
        self.assertEqual([x["bias"] for x in layers], [45,-45])
        self.assertTrue(all(x["net"] and not x["pair"] for x in layers))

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
