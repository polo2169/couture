import unittest
from collections import Counter

from atelier.guide import sewing_guide
from atelier.pattern import pattern


class TrouserFabricTests(unittest.TestCase):
    def test_anatomical_templates_match_the_original_cut_on_all_five_models(self):
        for model in (None, "wide-trousers", "five-pocket-jeans", "chinos", "dress-trousers"):
            for folded in (True, False):
                with self.subTest(model=model, fabricFold=folded):
                    project = {"garment": "trousers", "settings": {"pocket": True, "fabricFold": folded}}
                    if model:
                        project["patternId"] = model
                    baseline = {p["id"]: p for p in pattern(project)["pieces"]}
                    project["settings"]["fabricZones"] = {"left-leg": {"kind": "gingham"}}
                    draft = pattern(project)
                    templates = {p["id"]: p for p in draft["pieces"]}
                    quantities = Counter()
                    for p in templates.values():
                        quantities[p.get("sourceId", p["id"])] += p["quantity"]
                    self.assertEqual(quantities, {pid: p["quantity"] for pid, p in baseline.items()})
                    plans = [draft["layout"], *(row["layout"] for row in draft.get("materialLayouts", []))]
                    left = next(plan for plan in plans if "Vichy" in plan.get("fabricLabel", ""))
                    self.assertEqual({r["pieceId"] for r in left["placements"]},
                                     {p["id"] for p in templates.values() if p.get("wornSide") == "left"})
                    self.assertTrue(all(r["quantity"] == 1 and not r["mirrored"] for r in left["placements"]))
                    for face, canonical in (("front", "left"), ("back", "right")):
                        other = "right" if canonical == "left" else "left"
                        for key in ("points", "seam", "grain"):
                            points = baseline[face][key]
                            self.assertEqual(templates[f"{face}:{canonical}-leg"][key], points)
                            self.assertEqual(templates[f"{face}:{other}-leg"][key], [[-x, y] for x, y in points])
                    guide = sewing_guide(project, draft)
                    self.assertEqual({pid for step in guide["steps"] for pid in step["pieces"]}, templates.keys())
                    for p in guide["pieces"]:
                        if p["id"].endswith(":left-leg"):
                            self.assertIn("Vichy", p["instruction"])
                            self.assertIn("endroit du tissu", p["instruction"])

    def test_pockets_can_follow_each_leg_or_share_their_own_cloth(self):
        project = {"garment": "trousers", "patternId": "five-pocket-jeans", "settings": {"fabricZones": {
            "left-leg": {"kind": "stripe", "color": "#804f65"},
            "right-leg": {"kind": "gingham", "color": "#476248"},
        }}}
        for override in (False, True):
            if override:
                project["settings"]["fabricZones"]["pockets"] = {"kind": "twill"}
            draft = pattern(project)
            layouts = {row["material"]: {r["pieceId"] for r in row["layout"]["placements"]}
                       for row in draft["materialLayouts"]}
            self.assertEqual(layouts["lining"], {"pocket-entry-bag", "pocket-stay"})
            for side in ("left", "right"):
                leg = f"{side}-leg"
                pockets = {f"back-patch:{leg}", f"pocket-facing:{leg}"}
                if side == "right":
                    pockets.add("coin-pocket:right-leg")
                self.assertLessEqual({f"front:{leg}", f"back:{leg}", f"back-yoke:{leg}"}, layouts["cloth-" + leg])
                self.assertLessEqual(pockets, layouts["cloth-pockets" if override else "cloth-" + leg])
            self.assertNotIn("coin-pocket:left-leg", {p["id"] for p in draft["pieces"]})
            parts = {p["id"]: p for p in draft["pieces"]}
            self.assertTrue(any(m["type"] == "topstitch" for m in parts["front:left-leg"]["marks"]))
            self.assertFalse(any(m.get("hand") == "gauche" for m in parts["front:right-leg"]["marks"]))
            self.assertTrue(any(m.get("hand") == "droite" for m in parts["pocket-facing:right-leg"]["marks"]))
            ticket = next(s for s in sewing_guide(project, draft)["steps"] if "ticket" in s["title"])
            self.assertCountEqual(ticket["pieces"], ["pocket-facing:right-leg", "coin-pocket:right-leg"])
        del project["settings"]["fabricZones"]["left-leg"]
        del project["settings"]["fabricZones"]["right-leg"]
        legacy = pattern(project)
        self.assertTrue(next(p for p in legacy["pieces"] if p["id"] == "front")["pair"])
        self.assertNotIn("legAssemblySteps", legacy)

    def test_both_zip_stops_are_marked_only_on_the_chosen_side_seam(self):
        project = {"garment": "trousers", "settings": {"fly": True, "pocket": False,
                   "zipConfig": {"position": "left", "length": 12, "visible": True},
                   "fabricZones": {"right-leg": {"kind": "denim"}}}}
        trousers = pattern(project)
        opening = next(s for s in sewing_guide(project, trousers)["steps"] if "glissière" in s["title"])
        self.assertCountEqual(opening["pieces"], ["front:left-leg", "back:left-leg", "zip-facing"])
        for p in trousers["pieces"]:
            if p.get("sourceId") in ("front", "back"):
                markers = [m for m in p["marks"] if m["type"] == "zip" or "Arrêt zip" in m["label"]]
                self.assertEqual(len(markers), 2 if p["wornSide"] == "left" else 0)
