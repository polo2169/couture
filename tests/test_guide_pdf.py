"""Compare the pages a maker prints, independently of PDF object numbering."""
import re
import unittest
from unittest.mock import patch

from reportlab.pdfgen.canvas import Canvas

from atelier.pdf_export import export_guide_pdf, export_pdf


def page_labels(export, project):
    def uncompressed(file, **kwargs):
        return Canvas(file, **{**kwargs, "pageCompression": 0})

    with patch("atelier.pdf_export.canvas.Canvas", uncompressed):
        document = export(project)
    streams = re.findall(rb"\nstream\r?\n(.*?)endstream", document, re.S)
    return [re.findall(rb"\((?:\\.|[^()\\])*\) Tj", stream) for stream in streams]


class GuidePdfTests(unittest.TestCase):
    def test_both_formats_include_the_same_cutting_list_and_assembly_steps(self):
        for project in ({"garment": "shirt", "patternId": "overshirt", "settings": {"pocket": True}},
                        {"garment": "skirt", "settings": {"pleats": True}},
                        {"garment": "dress", "patternId": "a-line-dress"},
                        {"garment": "dress", "patternId": "gathered-dress", "settings": {"pocket": True}}):
            with self.subTest(project=project):
                guide = page_labels(export_guide_pdf, project)
                dossier = page_labels(export_pdf, project)
                self.assertGreaterEqual(len(guide), 2)
                self.assertIn(b"(Assembler les feuilles) Tj", dossier[1])
                for page_no, labels in enumerate(guide):
                    self.assertIn(b"(Notice de couture) Tj", labels)
                    # Only the page number in the bottom right differs.
                    self.assertEqual(labels[:-1], dossier[page_no + 2][:-1])
                self.assertIn(b"(Ordre de montage) Tj", sum(guide, []))
                self.assertIn(b"(A1) Tj", dossier[len(guide) + 2])
