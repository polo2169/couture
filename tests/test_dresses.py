"""Seam walking, gathering and cut/transfer geometry for the two dress blocks."""
import math
import unittest

from atelier.pattern import pattern


def walk(points):
    return sum(math.dist(a, b) for a, b in zip(points, points[1:]))


def mark(piece, label):
    return next(m["points"] for m in piece["marks"] if m["label"] == label)


class DressDraftTests(unittest.TestCase):
    def test_body_seams_zip_and_bindings_match_the_pattern(self):
        for model in ("a-line-dress", "gathered-dress"):
            gathered = model == "gathered-dress"
            for profile in ("femme", "homme", "enfant"):
                with self.subTest(model=model, profile=profile):
                    d = pattern(dict(garment="dress", patternId=model, profile=profile, settings={"allowance": .7}))
                    pieces = {p["id"]: p for p in d["pieces"]}
                    self.assertEqual(len(pieces), 4 if gathered else 2)
                    neck, arms, shoulders, sides = [], [], [], []
                    for piece in (pieces["front"], pieces["back"]):
                        line = piece["seam"]
                        high = next(i for i,p in enumerate(line) if p[1] == 0)
                        pit = next(i for i,p in enumerate(line) if abs(p[1] - d["armholeDepth"]) < 1e-5)
                        shoulders.append(math.dist(line[high], line[high+1]))
                        neck.append(walk(line[:high+1]))
                        arms.append(walk(line[high+1:pit+1]))
                        sides.append(walk(line[pit:-1]))
                        self.assertAlmostEqual(line[pit][0] * 4, d["finishedChest"], places=4)
                    self.assertAlmostEqual(*shoulders, places=4)
                    self.assertAlmostEqual(*sides, places=4)
                    self.assertAlmostEqual(sum(neck)*2, d["style"]["neckBindingLength"], places=4)
                    self.assertAlmostEqual(sum(arms), d["style"]["armholeBindingLength"], places=4)
                    self.assertGreaterEqual(d["style"]["biasLength"], 2 * (sum(neck) + sum(arms)) + 14.99)
                    lower = pieces["skirt-back"] if gathered else pieces["back"]
                    self.assertAlmostEqual(lower["points"][-1][0], -1.5)
                    self.assertAlmostEqual(lower["points"][-1][1], lower["seam"][-1][1] + d["hem"])
                    self.assertTrue(pieces["front"]["fold"])
                    self.assertTrue(lower["pair"])
                    self.assertEqual(lower["quantity"], 2)
                    self.assertAlmostEqual(lower["seam"][-2][0] * 4, d["hemCircumference"], places=4)
                    zips = [m for p in pieces.values() for m in p["marks"] if m["type"] == "zip"]
                    self.assertEqual(len(zips), 2 if gathered else 1)
                    self.assertAlmostEqual(sum(walk(m["points"]) for m in zips), d["style"]["zipLength"], places=4)
                    self.assertGreaterEqual(d["style"]["zipEndY"], d["hipY"])
                    if gathered:
                        for pid in ("front", "back"):
                            skirt = pieces["skirt-" + pid]
                            waist = pieces[pid]["seam"][-2][0]
                            self.assertAlmostEqual(waist * 4, d["finishedWaist"], places=4)
                            self.assertAlmostEqual(skirt["seam"][1][0] / waist, d["style"]["gatherRatio"], places=4)
                            zone = mark(skirt, "Froncer entre les repères")
                            self.assertEqual(zone[0][0], 2 if pid == "back" else 0)
                            self.assertAlmostEqual(skirt["seam"][1][0] - zone[-1][0], 2)
                            notch = mark(skirt, "Raccord des fronces")[0][0]
                            self.assertAlmostEqual(notch, (zone[0][0] + zone[-1][0]) / 2, places=4)
                            stitched = mark(pieces[pid], "Raccord des fronces")[0][0]
                            self.assertAlmostEqual(stitched, (zone[0][0] + waist - 2) / 2, places=4)
                            self.assertAlmostEqual(skirt["seam"][-1][1] + d["waistY"], d["length"])
                        self.assertAlmostEqual(walk(pieces["skirt-front"]["seam"][1:-1]),
                                               walk(pieces["skirt-back"]["seam"][1:-1]), places=4)

    def test_options_change_the_correct_pieces_and_marks(self):
        for model in ("a-line-dress", "gathered-dress"):
            gathered = model == "gathered-dress"
            settings = dict(ease=13, hipEase=12, flare=34, length=100, gatherRatio=1.9)
            project = dict(garment="dress", patternId=model, profile="femme", settings=settings,
                           measures=dict(hpsToWaistBack=40, shoulderSlope=17, waistToArmpit=15))
            plain = pattern(project)
            self.assertEqual(plain["waistY"], 40)
            self.assertEqual(plain["armholeDepth"], 26)
            self.assertAlmostEqual(plain["hemCircumference"] - plain["finishedHip"], 34)
            self.assertFalse(any(p["id"] == "pocket" for p in plain["pieces"]))
            y = 12 if gathered else 52
            settings.update(pocket=True, patchPocket=dict(shape="round", width=9, height=10, x=14, y=y))
            d = pattern(project)
            patch = d["patchPocket"]
            self.assertEqual(patch["target"], "skirt-front" if gathered else "front")
            panel = next(p for p in d["pieces"] if p["id"] == patch["target"])
            line = next(m["points"] for m in panel["marks"] if m["type"] == "pocket-position")
            self.assertEqual(line[:-1], patch["outline"])
            self.assertEqual(line[0], [9.5, y])
            pocket = next(p for p in d["pieces"] if p["id"] == "pocket")
            self.assertEqual(pocket["quantity"], 2)
            self.assertEqual(len(pocket["seam"]), len(line) - 1)
            self.assertNotEqual(plain["revision"], d["revision"])
            settings["fabricFold"] = False
            opened = pattern(project)
            self.assertFalse(opened["layout"]["fabricFold"])
            self.assertEqual(sum(x["pieceId"] == "back" for x in opened["layout"]["placements"]), 2)

    def test_default_identity_and_impossible_dress_measurements(self):
        default = pattern({"garment": "dress"})
        self.assertEqual(default["patternId"], "a-line-dress")
        self.assertEqual(default["revision"], pattern({"garment":"dress", "patternId":"a-line-dress"})["revision"])
        for values in (dict(settings={"length": 45}), dict(settings={"gatherRatio": 3}),
                       dict(measures={"waistToArmpit": 37, "hpsToWaistBack": 39}),
                       dict(measures={"shoulder":70, "chest":70})):
            with self.subTest(values=values), self.assertRaises(ValueError):
                pattern(dict(garment="dress", patternId="gathered-dress", **values))
