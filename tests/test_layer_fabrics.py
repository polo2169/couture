"""Regression tests for paper patterns shared between contrasting outer and lining fabrics."""
import io
import unittest
from collections import Counter
from unittest.mock import patch

from PIL import Image
from reportlab.pdfgen.canvas import Canvas

from atelier.fabric_zones import fabric_for_piece
from atelier.guide import sewing_guide
from atelier.pattern import pattern
from atelier.pdf_export import export_pdf
from test_pdf_fabric import page_streams


def plans(draft):
    return [draft["layout"], *(item["layout"] for item in draft.get("materialLayouts", []))]


class FabricLayerTests(unittest.TestCase):
    def test_shared_template_groups_the_same_bolt_without_losing_a_cut_or_manual_move(self):
        plain = {"kind": "satin", "color": "#84856A"}
        project = {"garment": "dress", "patternId": "strapless-dress", "settings": {
            "fabric": plain, "materialFabrics": {"lining": plain},
        }}
        for folded in (True, False):
            project["settings"]["fabricFold"] = folded
            draft = pattern(project)
            self.assertEqual(len(plans(draft)), 1)
            plan = draft["layout"]
            self.assertEqual(len({c["id"] for c in plan["placements"]}), len(plan["placements"]))
            expected = {(p["id"], c["material"]): c["quantity"] for p in draft["pieces"]
                        for c in p.get("materialCuts", [{"material": "fabric", "quantity": p["quantity"]}])}
            actual = Counter()
            for cut in plan["placements"]:
                actual[cut["pieceId"], cut["cutMaterial"]] += cut["quantity"]
            self.assertEqual(actual, expected)
            placed = next(c for c in plan["placements"] if c["pieceId"] == "front" and c["cutMaterial"] == "lining")
            project["settings"]["placement"] = {"base": plan["signature"],
                "moves": {placed["id"]: {"x": placed["x"], "y": plan["lengthCm"] + 1}}}
            moved = pattern(project)["layout"]
            self.assertTrue(moved["manual"])
            self.assertGreater(moved["purchaseCm"], plan["purchaseCm"])
            del project["settings"]["placement"]

    def test_distinct_lining_panel_and_shell_are_described_in_guide_and_printed_at_scale(self):
        project = {"garment": "dress", "patternId": "strapless-dress", "settings": {
            "printFabric": True, "materialFabrics": {"lining": {"kind": "satin", "color": "#84856A"}},
            "pieceFabrics": {"lining/front": {"kind": "gingham", "widthCm": 4, "color": "#884477"},
                             "fabric/front": {"kind": "denim", "color": "#536676"}},
        }}
        draft = pattern(project)
        self.assertEqual(len(plans(draft)), 4)
        info = next(p for p in sewing_guide(project, draft)["pieces"] if p["id"] == "front")
        self.assertIn("1 au pli · Tissu principal · Denim · bleu ardoise", info["instruction"])
        self.assertIn("1 au pli · Doublure · Vichy · #884477", info["instruction"])
        with patch("atelier.pdf_export.canvas.Canvas", lambda *a, **kw: Canvas(*a, **{**kw, "pageCompression": 0})):
            pages = [page for page in page_streams(export_pdf(project))
                     if b"Milieu devant du bustier" in page and b"Taille r" in page]
        shell = [p for p in pages if b"Tissu principal" in p]
        lining = [p for p in pages if b"Doublure" in p]
        self.assertTrue(shell and lining)
        self.assertEqual(len(pages), len(shell) + len(lining))
        self.assertTrue(all(b"LisiereFabricRepeat Do" in page and b"Vichy" in page for page in lining))
        self.assertTrue(all(b"LisiereFabricRepeat Do" not in page and b"Denim" in page for page in shell))

    def test_lining_photograph_is_embedded_once_for_shared_and_separate_dress_templates(self):
        jpg = io.BytesIO()
        Image.new("RGB", (48, 48), "orange").save(jpg, format="JPEG")
        photo = {"kind": "photo", "sampleId": "f" * 64, "name": "Doublure à fleurs", "widthCm": 6}
        for model in ("strapless-dress", "strappy-dress"):
            project = {"garment": "dress", "patternId": model, "settings": {
                "materialFabrics": {"lining": photo}, "printFabric": True}}
            with self.assertRaisesRegex(ValueError, "photo.*introuvable"):
                export_pdf(project)
            self.assertEqual(export_pdf(project, {photo["sampleId"]: jpg.getvalue()}).count(b"/Subtype /Image"), 1)

    def test_trouser_leg_template_override_survives_group_reset_and_never_colours_its_lining(self):
        project = {"garment": "trousers", "patternId": "five-pocket-jeans", "settings": {
            "fabricZones": {"left-leg": {"kind": "gingham"}},
            "pieceFabrics": {"fabric/front": {"kind": "twill"}, "fabric/front:left-leg": {"kind": "stripe"}},
            "materialFabrics": {"lining": {"kind": "satin"}},
        }}
        for reset in (False, True):
            if reset:
                del project["settings"]["fabricZones"]
            draft = pattern(project)
            pids = {c["pieceId"] for p in plans(draft) for c in p["placements"]}
            self.assertLessEqual({"front:left-leg", "front:right-leg", "pocket-entry-bag"}, pids)
            self.assertEqual(fabric_for_piece(project, "front:left-leg")[0]["kind"], "stripe")
            self.assertEqual(fabric_for_piece(project, "front:right-leg")[0]["kind"], "twill")
            self.assertEqual(fabric_for_piece(project, "pocket-entry-bag", "lining")[0]["kind"], "satin")
