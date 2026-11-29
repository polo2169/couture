import unittest
from unittest.mock import patch

from reportlab.lib.rl_accel import fp_str
from reportlab.lib.units import cm
from reportlab.pdfgen.canvas import Canvas

from atelier.pdf_export import PAGE_H, PAGE_W, TILE_W, _tiling, export_pdf
from atelier.pattern import pattern


def readable_pdf(project):
    # Inspect the same drawing operators that drive the printed A4 sheets.
    def uncompressed(file, **kwargs):
        return Canvas(file, **{**kwargs, "pageCompression": 0})
    with patch("atelier.pdf_export.canvas.Canvas", uncompressed):
        return export_pdf(project)


class PleatPdfTests(unittest.TestCase):
    def test_body_guides_are_printed_to_scale_and_only_on_the_pleated_front(self):
        project = {"settings": {"pleats": True, "fabricFold": True}}
        printed = readable_pdf(project)
        plain = readable_pdf({"settings": {"pleats": False, "fabricFold": True}})
        for label in (b"(A) Tj", b"(B) Tj", b"(C) Tj", b"Amener A sur C"):
            self.assertIn(label, printed)
            self.assertNotIn(label, plain)
        front = pattern(project)["pieces"][0]
        spec = _tiling(front)
        left, top = (PAGE_W - TILE_W * cm) / 2, PAGE_H - 2.03 * cm
        for guide in next(m["guides"] for m in front["marks"] if m["type"] == "pleat"):
            a, b = [(left + (x - spec["xmin"]) * cm, top - (y - spec["ymin"]) * cm)
                    for x, y in guide["points"]]
            segment = f"{fp_str(*a)} m {fp_str(*b)} l".encode("ascii")
            self.assertIn(segment, printed)
            self.assertNotIn(segment, plain)

    def test_split_panels_repeat_the_orientation_key(self):
        project = {"settings": {"pleats": True, "cut": {"panel": "front", "centerY": 26, "sideY": 31}}}
        front = [p for p in pattern(project)["pieces"] if p["id"].startswith("front-")]
        count = sum(_tiling(p)["rows"] * _tiling(p)["cols"] for p in front)
        self.assertGreater(count, 1)
        self.assertEqual(readable_pdf(project).count(b"Amener A sur C"), count)
