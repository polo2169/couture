import unittest

from atelier.guide_bas import lower_steps
from atelier.pattern import pattern


class LowerGuideTests(unittest.TestCase):
    def steps(self, project):
        draft = pattern(project)
        steps = lower_steps(project, draft)
        self.assertTrue(all(step["text"] and step["pieces"] for step in steps))
        self.assertEqual({piece["id"] for piece in draft["pieces"]},
                         {pid for step in steps for pid in step["pieces"]})
        return steps

    def test_split_pleated_skirt_is_reassembled_before_pleating_and_pockets(self):
        settings = {"pocket": True, "pleats": True, "slit": True, "zipConfig": {},
                    "cut": {"panel": "front", "centerY": 35, "sideY": 38}, "hem": 2.5}
        steps = self.steps({"settings": settings})
        refs = [s["pieces"] for s in steps]
        self.assertEqual(refs[0], ["front-upper", "front-lower"])
        pleated = next(i for i, s in enumerate(steps) if "plis couchés" in s["title"])
        pocket = next(i for i, p in enumerate(refs) if "pocket" in p)
        self.assertLess(0, pleated)
        self.assertEqual(refs[pleated], refs[0])
        self.assertLess(pleated, pocket)
        self.assertIn("front-upper", refs[pocket])
        self.assertIn("front-lower", refs[-1])
        self.assertIn("2,5 cm", steps[-1]["text"])
        self.assertIn("fente", steps[-1]["text"])

    def test_legacy_zip_and_new_back_opening_follow_the_actual_pieces(self):
        old = self.steps({"settings": {}})
        new = self.steps({"settings": {"buttonConfig": {}, "zipConfig": {}}})
        old_text = " ".join(s["title"] for s in old)
        new_text = " ".join(s["title"] for s in new)
        self.assertIn("glissière centrée au milieu dos", old_text)
        self.assertNotIn("glissière", new_text)
        self.assertIn("sous-patte à agrafes du dos", new_text)
        legacy_decor = self.steps({"settings": {"buttons": True, "waistband": False}})
        self.assertTrue(any(s["pieces"] == ["front"] and "boutons décoratifs" in s["title"]
                            for s in legacy_decor))

    def test_both_openings_of_split_band_remain_distinct(self):
        settings = {"fly": True, "zipConfig": {"position": "right", "visible": False},
                    "buttons": True, "buttonConfig": {"mode": "opening", "position": "back", "count": 3}}
        steps = self.steps({"garment": "trousers", "settings": settings})
        invisible = next(s for s in steps if "invisible" in s["title"])
        self.assertIn("côté droit", invisible["title"])
        self.assertEqual(invisible["pieces"], ["front", "back"])
        placket = next(s for s in steps if "Monter les pattes" in s["title"])
        self.assertIn("milieu dos", placket["title"])
        self.assertEqual(set(placket["pieces"]), {"back", "button-stand", "buttonholes"})
        self.assertTrue(any({"waistband-right", "waistband-back"}.issubset(s["pieces"]) for s in steps))

    def test_elasticated_trousers_keep_the_casing_free_for_the_elastic(self):
        steps = self.steps({"garment": "trousers", "patternId": "wide-trousers",
                            "settings": {"fly": False, "loops": True, "pocket": True}})
        self.assertEqual(steps[0]["pieces"], ["pocket", "back"])
        loops = next(i for i, s in enumerate(steps) if "loops" in s["pieces"])
        casing = next(i for i, s in enumerate(steps) if "coulisse" in s["title"])
        self.assertLess(loops, casing)
        self.assertFalse(any("entoiler" in s["title"].lower() or "agrafe" in s["title"] for s in steps))
        self.assertIn("ourlets", steps[-1]["title"])
