import unittest

from atelier.guide import sewing_guide
from atelier.pattern import pattern


def piece_ids(layout):
    return {p["pieceId"] for p in layout["placements"]}


class FabricPlacementTests(unittest.TestCase):
    def test_assigning_three_fabrics_groups_actual_cuts_and_cutting_instructions(self):
        project = {"garment": "dress", "patternId": "gathered-dress", "settings": {
            "pocket": True, "fabric": {"kind": "canvas"}, "fabricZones": {
                "skirt": {"kind": "gingham", "color": "#804f65"},
                "pockets": {"kind": "denim", "color": "#345777"},
            },
        }}
        draft = pattern(project)
        self.assertEqual(piece_ids(draft["layout"]), {"front", "back"})
        extras = {row["material"]: row for row in draft["materialLayouts"]}
        self.assertEqual(piece_ids(extras["cloth-skirt"]["layout"]), {"skirt-front", "skirt-back"})
        self.assertEqual(piece_ids(extras["cloth-pockets"]["layout"]), {"pocket"})
        guide = sewing_guide(project, draft)
        pieces = {piece["id"]: piece["instruction"] for piece in guide["pieces"]}
        self.assertIn("Vichy", pieces["skirt-front"])
        self.assertIn("Denim", pieces["pocket"])
        project["settings"]["fabricZones"]["pockets"] = {**project["settings"]["fabricZones"]["skirt"], "angle": 45}
        merged = pattern(project)
        self.assertEqual(len(merged["materialLayouts"]), 1)
        self.assertEqual(piece_ids(merged["materialLayouts"][0]["layout"]), {"skirt-front", "skirt-back", "pocket"})

    def test_when_every_piece_is_assigned_only_the_used_cloths_have_a_layout(self):
        p = {"garment": "dress", "patternId": "a-line-dress", "settings": {"fabricZones": {
            "front": {"kind": "denim"}, "back": {"kind": "wool"}
        }, "reserve": 5}}
        result = pattern(p)
        self.assertEqual(piece_ids(result["layout"]), {"front"})
        self.assertIn("Denim", result["layout"]["fabricLabel"])
        self.assertEqual(result["layout"]["reserveCm"], 5)
        self.assertEqual(len(result["materialLayouts"]), 1)
        back = result["materialLayouts"][0]["layout"]
        self.assertEqual(piece_ids(back), {"back"})
        # Manual placements are still keyed by the current automatic layout.
        item = back["placements"][0]
        p["settings"]["materialPlacements"] = {"cloth-back": {"base": back["signature"],
            "moves": {item["id"]: {"x": item["x"], "y": item["y"] + 5}}}}
        changed = pattern(p)
        self.assertTrue(changed["materialLayouts"][0]["layout"]["manual"])
        self.assertGreater(changed["materialLayouts"][0]["layout"]["purchaseCm"], back["purchaseCm"])

    def test_external_shell_and_pocket_lining_are_allocated_separately(self):
        p = {"garment": "trousers", "patternId": "five-pocket-jeans", "settings": {
            "pocket": True, "fabricZones": {"pockets": {"kind": "twill"}}}}
        r = pattern(p)
        other = {row["material"]: piece_ids(row["layout"]) for row in r["materialLayouts"]}
        self.assertEqual(other["cloth-pockets"], {"pocket-facing", "coin-pocket", "back-patch"})
        self.assertTrue({"pocket-stay", "pocket-entry-bag"} <= other["lining"])

    def test_inherited_cloth_names_do_not_identify_the_wrong_piece(self):
        p = {"garment": "dress", "patternId": "gathered-dress",
             "settings": {"fabric": {"kind": "denim"}, "fabricZones": {"bodice": {"kind": "denim"}}}}
        result = pattern(p)
        self.assertNotIn("materialLayouts", result)
        self.assertEqual(result["layout"]["fabricLabel"], "Denim")

    def test_malformed_skirt_material_placements(self):
        p = {"garment": "skirt", "settings": {"fabricZones": {"front": {"kind": "twill"}}, "materialPlacements": []}}
        with self.assertRaisesRegex(ValueError, "placement par matière"):
            pattern(p)
