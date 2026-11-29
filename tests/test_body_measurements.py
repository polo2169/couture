import math
import unittest

from atelier.guide import sewing_guide
from atelier.pattern import pattern


def walk(points):
    return sum(math.dist(a, b) for a, b in zip(points, points[1:]))


class BodyMeasurementTests(unittest.TestCase):
    def test_shirt_shoulder_underarm_and_sleeve_match_after_measurement_changes(self):
        for model in (None, "overshirt", "band-blouse"):
            for profile in ("femme", "homme", "enfant"):
                with self.subTest(model=model, profile=profile):
                    p = {"garment": "shirt", "profile": profile}
                    if model:
                        p["patternId"] = model
                    m = {"biceps": 23, "shoulderSlope": 16, "hpsToWaistBack": 36, "waistToArmpit": 15}
                    result = pattern({**p, "measures": m})
                    armhole = result["armholeDepth"]
                    amended = pattern({**p, "measures": {**m, "waistToArmpit": 16}})
                    self.assertAlmostEqual(armhole - amended["armholeDepth"], 1)
                    self.assertEqual(result["waistY"], 36)
                    self.assertNotEqual(result["style"]["shoulderDrop"], pattern(p)["style"]["shoulderDrop"])
                    arm = result["panels"][0]["seam"]
                    shoulder = min(range(len(arm)), key=lambda i: arm[i][1]) + 1
                    pit = next(i for i, point in enumerate(arm) if abs(point[1] - armhole) < 0.0001)
                    expected_cap = 2 * walk(arm[shoulder:pit + 1])
                    sleeve = next(piece for piece in result["pieces"] if piece["id"] == "sleeve")["seam"]
                    self.assertAlmostEqual(expected_cap, walk(sleeve[:25]), places=3)
                    self.assertAlmostEqual(sleeve[24][0] - sleeve[0][0], result["style"]["sleeveBicep"], places=4)

    def test_measured_leg_lengths_and_sewn_knee_circumference(self):
        for model in (None, "wide-trousers", "five-pocket-jeans", "dress-trousers", "chinos"):
            p = {"garment": "trousers", "profile": "homme",
                 "measures": {"inseam": 81, "crotchToKnee": 40, "knee": 38, "ankle": 22}}
            if model:
                p["patternId"] = model
            with self.subTest(model=model):
                d = pattern(p)
                widths = []
                for leg in d["panels"]:
                    marks = {m["label"]: m["points"] for m in leg["marks"]}
                    outer = marks["Genou côté"][-1]
                    inner = marks["Genou intérieur"][0]
                    widths.append(outer[0] - inner[0])
                    # The inner knee mark lies precisely between crotch and hem on each sewn inseam.
                    seam = leg["seam"]
                    index = next(i for i, pt in enumerate(seam) if math.dist(pt, inner) < 0.0001)
                    self.assertAlmostEqual(math.dist(inner, seam[index + 1]), 40, places=3)
                    self.assertAlmostEqual(math.dist(inner, seam[index - 1]), 41, places=3)
                self.assertAlmostEqual(sum(widths), d["legBalanceCircumference"], places=4)
                wider = pattern({**p, "measures": {**p["measures"], "knee": 40, "ankle": 25}})
                self.assertAlmostEqual(wider["hemCircumference"] - d["hemCircumference"], 3)
                self.assertAlmostEqual(wider["legBalanceCircumference"] - d["legBalanceCircumference"], 2)
                cropped = pattern({**p, "settings": {"length": 57}})
                self.assertGreater(cropped["hemCircumference"], d["hemCircumference"])
                self.assertFalse(any("Genou" in m["label"] for m in cropped["panels"][0]["marks"]))

    def test_reject_inconsistent_distances(self):
        for g, m in (("trousers", {"crotchToKnee": 60, "inseam": 50}),
                     ("shirt", {"hpsToWaistBack": 35, "waistToArmpit": 36}),
                     ("trousers", {"ankle": True}), ("shirt", {"biceps": None})):
            with self.subTest(garment=g, measures=m), self.assertRaises(ValueError):
                pattern({"garment": g, "measures": m})

    def test_fabric_selection_in_cutting_supplies(self):
        for project in ({"garment": "shirt"}, {"garment": "skirt"}, {"garment": "trousers", "patternId": "five-pocket-jeans"}):
            p = {**project, "settings": {"fabric": {"kind": "wool"}}}
            guide = sewing_guide(p, pattern(p))
            self.assertEqual(guide["supplies"][0], "Tissu principal · Drap de laine")
            self.assertNotIn("Laver et repasser le coton", guide["preparation"])
