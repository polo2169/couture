import math
import unittest

from atelier.pattern import pattern
from atelier.pdf_export import export_pdf


def shirt(model, profile="femme", **values):
    return pattern({"garment": "shirt", "patternId": model, "profile": profile, **values})


def path_length(points):
    return sum(math.dist(p, q) for p, q in zip(points, points[1:]))


class CatalogGarmentsTest(unittest.TestCase):
    def test_collar_and_sleeve_styles_have_separate_cutting_pieces(self):
        for profile in ("femme", "homme", "enfant"):
            wide, blouse = [shirt(model, profile) for model in ("overshirt", "band-blouse")]
            self.assertGreater(wide["finishedChest"], blouse["finishedChest"])
            self.assertGreater(wide["length"], blouse["length"])
            self.assertGreater(wide["style"]["shoulderExtension"], blouse["style"]["shoulderExtension"])
            self.assertGreater(wide["style"]["cuffHeight"], blouse["style"]["cuffHeight"])
            self.assertLess(wide["style"]["wristOpening"], blouse["style"]["wristOpening"])
            for result in (wide, blouse):
                style = result["style"]
                parts = {p["id"]: p for p in result["pieces"]}
                self.assertEqual("collar" in parts, style["collar"] == "point")
                self.assertEqual(parts["back-yoke"]["quantity"], 2)
                self.assertTrue(parts["back-yoke"]["fold"])
                self.assertEqual(parts["cuff"]["quantity"], 2)
                self.assertEqual(parts["cuff-binding"]["quantity"], 2)
                self.assertEqual(
                    result["panels"][1]["seam"][-1][1], round(result["length"] + style["backHemDrop"], 5)
                )
                self.assertEqual(result["panels"][0]["seam"][-1][1], result["length"])
                cuff = parts["cuff"]["marks"]
                button = next(m["points"][0] for m in cuff if m["type"] == "button")
                hole = next(m["points"] for m in cuff if m["type"] == "buttonhole")
                self.assertAlmostEqual(
                    (hole[0][0] + hole[1][0]) / 2 - button[0], style["cuffCircumference"], places=4
                )
                sleeve = parts["sleeve"]["seam"]
                bottom = max(p[1] for p in sleeve)
                self.assertAlmostEqual(bottom + style["cuffHeight"], style["sleeveLength"], places=4)
                self.assertAlmostEqual(
                    math.dist(*[p for p in sleeve if p[1] == bottom]), style["wristOpening"], places=4
                )
                kinds = {m["type"] for m in parts["sleeve"]["marks"]}
                self.assertIn("gather" if result is blouse else "fold", kinds)
                self.assertAlmostEqual(
                    parts["back"]["seam"][1][0] - parts["back-yoke"]["seam"][-2][0],
                    style["backPleatIntake"] / 2,
                    places=4,
                )
                armscye = neckline = 0
                side_paths = []
                for p in result["panels"]:
                    seam = p["seam"]
                    neck_end = min(range(len(seam)), key=lambda i: seam[i][1])
                    pit = next(
                        i for i, (_, dy) in enumerate(seam) if abs(dy - result["armholeDepth"]) < 0.0001
                    )
                    side_end = next(
                        i
                        for i, (_, dy) in enumerate(seam)
                        if abs(dy - (result["length"] - style["sideHemLift"])) < 0.0001
                    )
                    armscye += path_length(seam[neck_end + 1 : pit + 1])
                    neckline += 2 * path_length(seam[: neck_end + 1])
                    side_paths.append(path_length(seam[pit : side_end + 1]))
                self.assertAlmostEqual(*side_paths, places=4)
                cap_end = next(
                    i
                    for i, (x, y) in enumerate(sleeve)
                    if x > 0 and abs(y - result["sleeveCapHeight"]) < 0.0001
                )
                self.assertAlmostEqual(path_length(sleeve[: cap_end + 1]), armscye, places=3)
                self.assertAlmostEqual(2 * math.dist(*parts["stand"]["seam"][-2:]), neckline, places=3)

    def test_back_fastener_crosses_the_yoke_and_shirt_opens(self):
        for model in ("overshirt", "band-blouse"):
            result = shirt(
                model,
                settings={
                    "buttons": False,
                    "fly": True,
                    "zipConfig": {"position": "back", "length": 19, "visible": False},
                },
            )
            parts = {p["id"]: p for p in result["pieces"]}
            top, bottom = parts["back-yoke"], parts["back"]
            self.assertEqual((top["quantity"], bottom["quantity"]), (4, 2))
            self.assertFalse(top["fold"])
            marks = [next(m["points"] for m in p["marks"] if m["type"] == "zip") for p in (top, bottom)]
            self.assertAlmostEqual(sum(path_length(points) for points in marks), 19, places=4)
            self.assertAlmostEqual(marks[0][-1][1], result["style"]["yokeDepth"], places=4)
            self.assertEqual(marks[0][-1], marks[1][0])
            for p in parts.values():
                placed = sum(c["quantity"] for c in result["layout"]["placements"] if c["pieceId"] == p["id"])
                self.assertEqual(placed, p["quantity"])

    def test_wrist_enters_fitted_cuff_and_pdf_has_model_signature(self):
        for key in ("overshirt", "band-blouse"):
            base, altered = shirt(key), shirt(key, measures={"wrist": 21.5})
            self.assertAlmostEqual(
                altered["style"]["cuffCircumference"] - base["style"]["cuffCircumference"], 5.5
            )
            self.assertNotEqual(altered["revision"], base["revision"])
            pdf = export_pdf({"garment": "shirt", "patternId": key, "measures": {"wrist": 21.5}})
            self.assertIn(altered["revision"].encode(), pdf)
            self.assertIn(b"/PrintScaling /None", pdf)
        first, second = [
            shirt(key, settings={"ease": 16, "length": 65, "hipEase": 8})
            for key in ("overshirt", "band-blouse")
        ]
        self.assertNotEqual(first["revision"], second["revision"])

    def test_wide_leg_changes_thigh_hem_and_keeps_matching_inseams(self):
        for profile in ("femme", "homme", "enfant"):
            p = {
                "garment": "trousers",
                "profile": profile,
                "settings": {"ease": 4, "hipEase": 10, "flare": 0},
            }
            straight = pattern(p)
            wide = pattern({**p, "patternId": "wide-trousers"})
            self.assertGreater(wide["finishedThigh"], straight["finishedThigh"])
            self.assertGreater(wide["hemCircumference"], straight["hemCircumference"] + 10)
            self.assertNotEqual(wide["revision"], straight["revision"])
            for panel in wide["panels"]:
                seam = panel["seam"]
                hem = next(i for i, (_, y) in enumerate(seam) if abs(y - wide["bodyLength"]) < 0.0001)
                fork = min(range(len(seam)), key=lambda i: seam[i][0])
                self.assertAlmostEqual(
                    path_length(seam[hem + 1 : fork + 1]), wide["finishedInseam"], places=4
                )


if __name__ == "__main__":
    unittest.main()
