import itertools
import math
import unittest

from atelier.garments import EXTRA_MEASURES, PROFILE_MEASURES
from atelier.pattern import _distance_sq, _inside
from atelier.trouser_styles import TROUSER_STYLES, draft_styled_trousers, styled_trouser_steps


def draft(model, profile="femme", settings=None):
    project = {"garment": "trousers", "patternId": model, "profile": profile, "settings": settings or {}}
    measurements = {**PROFILE_MEASURES[profile], **EXTRA_MEASURES[profile]}
    d = draft_styled_trousers(project, measurements, project["settings"], profile, 1, 3)
    d.update(garment="trousers", hem=3)
    return project, d


def length(points):
    return sum(math.dist(a, b) for a, b in itertools.pairwise(points))


class StyledTrouserTests(unittest.TestCase):
    def test_wallet_pockets_yoke_pleat_and_fabric_depend_on_variant(self):
        for profile in EXTRA_MEASURES:
            silhouettes = set()
            for model, fit in TROUSER_STYLES.items():
                with self.subTest(profile=profile, model=model):
                    project, d = draft(model, profile)
                    parts = {p["id"]: p for p in d["pieces"]}
                    marks = d["style"]
                    silhouettes.add((round(d["finishedThigh"], 1), round(d["hemCircumference"], 1)))
                    self.assertEqual(marks["fabric"], fit["fabric"])
                    self.assertEqual(marks["waistbandHeight"], d["waistbandHeight"])
                    self.assertIn("flyTopstitch", marks)
                    self.assertEqual("back-yoke" in parts, model == "five-pocket-jeans")
                    self.assertEqual("rear-welt" in parts, model != "five-pocket-jeans")
                    self.assertEqual("frontPleat" in marks, model == "dress-trousers")
                    self.assertEqual("waistButton" in marks, model != "dress-trousers")
                    if model == "five-pocket-jeans":
                        self.assertEqual(parts["coin-pocket"]["quantity"], 1)
                        self.assertEqual(parts["back-patch"]["quantity"], 2)
                        self.assertTrue(
                            any(
                                m.get("hand") == "droite" and "ticket" in m["label"]
                                for m in parts["pocket-facing"]["marks"]
                            )
                        )
                    self.assertEqual(parts["pocket-entry-bag"].get("material"), "lining")
                    carriers = {pid for s in styled_trouser_steps(project, d) for pid in s["pieces"]}
                    self.assertEqual(carriers, set(parts))
                    for p in parts.values():
                        for point in p["grain"]:
                            self.assertTrue(_inside(point, p["seam"]), (p["id"], point))
            self.assertEqual(len(silhouettes), 3)

    def test_front_pocket_and_jean_yoke_walk_on_same_stitching_lines(self):
        for model in TROUSER_STYLES:
            _, d = draft(model)
            parts = {p["id"]: p for p in d["pieces"]}
            entry = d["style"]["frontPocketOpening"]
            rounded = [[round(v, 5) for v in pt] for pt in entry]
            self.assertEqual(parts["front"]["seam"][1 : len(entry) + 1], rounded)
            self.assertEqual(parts["pocket-entry-bag"]["seam"][: len(entry)], rounded)
            self.assertGreater(length(entry), 10)
            if model == "five-pocket-jeans":
                join = d["style"]["backYokeSeam"]
                yoke = parts["back-yoke"]["seam"]
                self.assertAlmostEqual(length(join), length(yoke[-3:]), places=4)
                self.assertEqual(parts["back"]["seam"][:3], [[round(v, 5) for v in pt] for pt in join])
                # The yoke has absorbed the rear dart; the assembled waist
                # retains the target circumference after cutting open the pockets.
                full_front = math.dist(*d["panels"][0]["seam"][:2])
                finished_yoke_waist = length(yoke[:3])
                self.assertAlmostEqual(2 * (full_front + finished_yoke_waist), d["finishedWaist"], places=4)
                self.assertFalse(any(m["type"] == "dart" for p in parts.values() for m in p["marks"]))

    def test_optional_pockets_closures_and_guide_follow_actual_parts(self):
        configs = [
            {"pocket": False, "fly": False, "loops": False},
            {"zipConfig": {"visible": True, "position": "front"}},
            {"zipConfig": {"visible": False, "position": "back", "length": 10}},
            {"zipConfig": {"visible": True, "position": "left", "length": 10}},
            {
                "buttons": True,
                "buttonConfig": {
                    "mode": "decorative",
                    "position": "back",
                    "count": 2,
                    "start": 16,
                    "offset": 1,
                    "spacing": 2,
                },
            },
        ]
        for model in TROUSER_STYLES:
            for config in configs:
                project, d = draft(model, settings=config)
                parts = {p["id"]: p for p in d["pieces"]}
                style = d["style"]
                if config.get("pocket") is False:
                    self.assertNotIn("pocket-facing", parts)
                    self.assertNotIn("frontPocketOpening", style)
                if "zipConfig" in config:
                    self.assertNotIn("flyTopstitch", style)
                ops = styled_trouser_steps(project, d)
                self.assertTrue(all(s["pieces"] for s in ops))
                self.assertEqual(set(parts), {pid for s in ops for pid in s["pieces"]})
                self.assertTrue(all(p["quantity"] > 0 for p in parts.values()))
                for p in parts.values():
                    for m in p["marks"]:
                        for point in m["points"]:
                            edges = zip(p["points"], p["points"][1:] + p["points"][:1])
                            self.assertTrue(
                                _inside(point, p["points"])
                                or min(_distance_sq(point, a, b) for a, b in edges) < 0.0001,
                                (model, config, p["id"], m["label"], point),
                            )

    def test_pocket_openings_and_buttons_on_patch_use_the_visible_layer(self):
        for offset, start, position, piece_id in (
            (15, 4, "front", "coin-pocket"),
            (-15, 4, "front", "pocket-facing"),
            (9, 20, "back", "back-patch"),
        ):
            config = {
                "mode": "decorative",
                "offset": offset,
                "start": start,
                "position": position,
                "count": 1,
            }
            project, result = draft("five-pocket-jeans", settings={"buttons": True, "buttonConfig": config})
            finish = next(s for s in styled_trouser_steps(project, result) if "de décoration" in s["title"])
            self.assertEqual(finish["pieces"], [piece_id])
            with self.assertRaisesRegex(ValueError, "empiète sur une poche"):
                draft(
                    "five-pocket-jeans",
                    settings={"buttons": True, "buttonConfig": {**config, "mode": "opening"}},
                )


if __name__ == "__main__":
    unittest.main()
