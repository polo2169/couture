"""Printable swatches use one embedded image while the sewing lines and archive remain vector."""
import io
import re
import unittest
from unittest.mock import patch
from PIL import Image
from reportlab.pdfgen.canvas import Canvas

from atelier.pdf_export import export_pdf, export_guide_pdf


def page_streams(pdf):
    return re.findall(rb"stream\r?\n(.*?)endstream", pdf, re.S)


class FabricPrintTests(unittest.TestCase):
    def test_opt_in_and_matched_halves_at_small_repeat(self):
        project = {"garment": "trousers", "patternId": "chinos", "settings": {
            "fabric": {"kind": "gingham", "angle": 31, "widthCm": .5}, "color": "#993933",
        }}
        self.assertNotIn(b"/Subtype /Image", export_pdf(project))
        project["settings"]["printFabric"] = True
        with patch("atelier.pdf_export.canvas.Canvas", lambda *a, **kw: Canvas(*a, **{**kw, "pageCompression": 0})):
            pdf = export_pdf(project)
        self.assertEqual(pdf.count(b"/Subtype /Image"), 1)
        self.assertLess(len(pdf), 2_000_000)
        tile = b"/FormXob.LisiereFabricRepeat Do"
        printed_pages = [stream for stream in page_streams(pdf) if b"Taille r" in stream]
        self.assertGreater(len(printed_pages), 20)
        shell = [v for v in printed_pages if b"Jambe devant" in v]
        lining = [v for v in printed_pages if b"Sac de poche" in v]
        self.assertTrue(shell and lining)
        self.assertTrue(all(1 <= v.count(tile) <= 16 for v in shell))
        self.assertTrue(all(tile not in v for v in lining))
        self.assertTrue(all(b"100 %" in v for v in printed_pages))
        self.assertNotIn(b"/Subtype /Image", export_guide_pdf(project))
        project["settings"]["fabric"] = {"kind": "wool"}
        self.assertNotIn(b"/Subtype /Image", export_pdf(project))

    def test_zoned_prints_assign_distinct_colours_only_to_the_corresponding_pieces(self):
        project = {"garment": "dress", "patternId": "gathered-dress", "settings": {
            "fabric": {"kind": "canvas"}, "pocket": True, "printFabric": True, "fabricZones": {
                "bodice": {"kind": "gingham", "color": "#e2888d", "widthCm": 5},
                "skirt": {"kind": "gingham", "color": "#172f87", "widthCm": 5},
            }}}
        with patch("atelier.pdf_export.canvas.Canvas", lambda *a, **kw: Canvas(*a, **{**kw, "pageCompression": 0})):
            pdf = export_pdf(project)
        self.assertEqual(pdf.count(b"/Subtype /Image"), 2)
        pages = [p for p in page_streams(pdf) if b"Taille r" in p]
        body = [p for p in pages if b"Corsage" in p]
        skirt = [p for p in pages if b"Jupe fronc" in p]
        pockets = [p for p in pages if b"Poche plaqu" in p]
        self.assertTrue(body and skirt and pockets)
        forms = [b"/FormXob.LisiereFabricRepeat Do", b"/FormXob.LisiereFabricRepeat2 Do"]
        self.assertTrue(all(forms[0] in p and forms[1] not in p for p in body))
        self.assertTrue(all(forms[1] in p and forms[0] not in p for p in skirt))
        self.assertTrue(all(b"/FormXob.LisiereFabricRepeat" not in p for p in pockets))
        project["settings"]["printFabric"] = False
        self.assertNotIn(b"/Subtype /Image", export_pdf(project))

    def test_photo_required_only_for_the_illustrated_dossier(self):
        p = {"garment": "skirt", "settings": {"fabric": {"kind": "photo", "name": "Lin à motifs", "angle": -72,
             "widthCm": 7.3}, "printFabric": True}}
        with self.assertRaisesRegex(ValueError, "photo.*introuvable"):
            export_pdf(p)
        jpeg = io.BytesIO()
        Image.new("RGB", (64, 64), "teal").save(jpeg, "JPEG")
        doc = export_pdf(p, jpeg=jpeg.getvalue())
        self.assertEqual(doc.count(b"/Subtype /Image"), 1)
        self.assertIn(b"/DCTDecode", doc)
        self.assertNotIn(b"/Subtype /Image", export_guide_pdf(p))
