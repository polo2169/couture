import math
import re
import unittest

from atelier.pattern import pattern
from atelier.pdf_export import export_pdf


def length(points):
    return sum(math.dist(a, b) for a, b in zip(points, points[1:]))


def pieces_by_id(result):
    return {p["id"]: p for p in result["pieces"]}


class GarmentTests(unittest.TestCase):
    def test_all_profiles_export_fabric_and_a4(self):
        for garment in ("shirt", "trousers"):
            for profile in ("femme", "homme", "enfant"):
                for fold in (False, True):
                    with self.subTest(garment=garment, profile=profile, fold=fold):
                        project = {
                            "garment": garment,
                            "profile": profile,
                            "settings": {"fabricFold": fold, "pocket": True},
                        }
                        result = pattern(project)
                        single = pieces_by_id(result)
                        expected = {"front", "back", "pocket"}
                        expected.update(
                            ("collar", "stand", "sleeve") if garment == "shirt" else ("waistband",)
                        )
                        self.assertLessEqual(expected, single.keys())
                        placement = result["layout"]
                        for piece in single.values():
                            amount = sum(
                                copy["quantity"]
                                for copy in placement["placements"]
                                if copy["pieceId"] == piece["id"]
                            )
                            self.assertEqual(amount, piece["quantity"])
                        for copy in placement["placements"]:
                            self.assertLessEqual(
                                copy["x"] + copy["width"], placement["workingWidthCm"] + 0.001
                            )
                        if fold:
                            pdf = export_pdf(project)
                            self.assertIn(b"/PrintScaling /None", pdf)
                            boxes = re.findall(rb"/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)", pdf)
                            self.assertGreater(len(boxes), 8)
                            self.assertTrue(
                                all(
                                    abs(float(w) - 595.2756) < 0.01 and abs(float(h) - 841.8898) < 0.01
                                    for w, h in boxes
                                )
                            )

    def test_shirt_stitching_lines_match_collar_and_sleeve(self):
        for profile in ("femme", "homme", "enfant"):
            for altered in ({}, {"chest": 99, "shoulder": 39, "neck": 39}):
                result = pattern({"garment": "shirt", "profile": profile, "measures": altered})
                blocks = pieces_by_id(result)
                neck = armhole = 0
                for pid in ("front", "back"):
                    seam = blocks[pid]["seam"]
                    # From center neck to its high point, then along the shoulder to its tip.
                    high = min(range(len(seam)), key=lambda i: seam[i][1])
                    pit = next(
                        i for i, (_, y) in enumerate(seam) if abs(y - result["armholeDepth"]) < 0.0001
                    )
                    neck += 2 * length(seam[: high + 1])
                    armhole += length(seam[high + 1 : pit + 1])
                stand_width = blocks["stand"]["seam"][1][0]
                self.assertAlmostEqual(2 * stand_width, neck, places=3)
                self.assertAlmostEqual(length(blocks["sleeve"]["seam"][:-2]), armhole, places=3)
                self.assertAlmostEqual(blocks["collar"]["seam"][-2][0], stand_width - 0.8, places=3)

    def test_trouser_waist_inseams_and_side_seams_match(self):
        project = {
            "garment": "trousers",
            "measures": {"thigh": 62, "waist": 79, "hip": 105, "inseam": 78},
        }
        for settings in ({}, {"flare": 10, "length": 87}, {"length": 107, "waistband": False}):
            result = pattern({**project, "settings": settings})
            sides, inseams, waists, hems = [], [], [], []
            for panel in result["panels"]:
                points = panel["seam"]
                hem = next(
                    i for i, (x, y) in enumerate(points) if abs(y - result["bodyLength"]) < 0.0001
                )
                crotch = min(range(len(points)), key=lambda i: points[i][0])
                sides.append(length(points[1 : hem + 1]))
                hems.append(math.dist(points[hem], points[hem + 1]))
                inseams.append(length(points[hem + 1 : crotch + 1]))
                darts = sum(
                    math.dist(m["points"][0], m["points"][-1])
                    for m in panel["marks"]
                    if m["type"] == "dart"
                )
                waists.append(math.dist(*points[:2]) - darts)
            self.assertAlmostEqual(sides[0], sides[1], places=3)
            for measurement in inseams:
                self.assertAlmostEqual(measurement, result["finishedInseam"], places=3)
            self.assertAlmostEqual(2 * sum(waists), result["finishedWaist"], places=3)
            self.assertAlmostEqual(sum(hems), result["hemCircumference"], places=3)

    def test_decoration_and_openings_keep_garments_wearable(self):
        no_opening = {"garment": "trousers", "settings": {"fly": False, "buttons": False}}
        trousers = pattern(no_opening)
        self.assertTrue(trousers["elasticWaist"])
        self.assertGreaterEqual(trousers["waistClothLength"], trousers["finishedHip"])
        with self.assertRaisesRegex(ValueError, "ouverture"):
            pattern({"garment": "trousers", "settings": {"fly": False, "waistband": False}})
        rear = pattern(
            {
                "garment": "shirt",
                "settings": {"buttonConfig": {"mode": "decorative", "position": "front"}},
            }
        )
        parts = pieces_by_id(rear)
        self.assertEqual(parts["collar"]["quantity"], 4)
        self.assertTrue(any(m["type"] == "slit" for m in parts["back"]["marks"]))
        self.assertFalse(any(m["type"] == "slit" for m in parts["front"]["marks"]))
        opening = pattern({"garment": "shirt", "settings": {"buttonConfig": {"position": "back"}}})
        self.assertFalse(pieces_by_id(opening)["back"]["fold"])
        self.assertFalse(any(m["type"] == "slit" for panel in opening["panels"] for m in panel["marks"]))

    def test_two_waist_openings_have_separate_working_waistband_ends(self):
        result = pattern(
            {
                "garment": "trousers",
                "settings": {
                    "loops": True,
                    "buttons": True,
                    "buttonConfig": {"mode": "opening", "position": "left", "count": 3},
                },
            }
        )
        belts = [p for p in result["pieces"] if p["id"].startswith("waistband")]
        self.assertEqual(len(belts), 2)
        self.assertAlmostEqual(sum(p["seam"][2][1] - 3 for p in belts), result["finishedWaist"])
        self.assertEqual(sum(1 for p in belts for mark in p["marks"] if mark["label"] == "Passant"), 5)

    def test_trouser_buttons_can_be_put_at_the_knee(self):
        r = pattern(
            {
                "garment": "trousers",
                "settings": {
                    "buttons": True,
                    "buttonConfig": {
                        "mode": "decorative",
                        "position": "front",
                        "start": 59,
                        "count": 2,
                        "offset": 5,
                    },
                },
            }
        )
        points = r["fasteners"]["buttons"]["points"]
        self.assertTrue(all(point["depth"] > r["crotchY"] for point in points))
        self.assertTrue(any(mark["type"] == "button" for mark in r["panels"][0]["marks"]))

    def test_mensurations_change_the_draft(self):
        changes = {
            "shirt": {"chest": 104, "neck": 41, "shoulder": 40, "armLength": 70},
            "trousers": {"thigh": 65, "rise": 29, "inseam": 65},
        }
        for garment, measures in changes.items():
            project = {"garment": garment}
            before = pattern(project)
            for key, value in measures.items():
                with self.subTest(garment=garment, measurement=key):
                    after = pattern({**project, "measures": {key: value}})
                    shapes = lambda result: [piece["points"] for piece in result["pieces"]]
                    self.assertNotEqual(shapes(before), shapes(after))
            with self.assertRaises(ValueError):
                pattern({**project, "measures": {next(iter(measures)): float("nan")}})


if __name__ == "__main__":
    unittest.main()
