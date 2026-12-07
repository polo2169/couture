"""Printed masters retain their exact size and technical marks across paper formats."""
import re
import unittest
from unittest.mock import patch

from reportlab.lib.pagesizes import A0, A4
from reportlab.lib.rl_accel import fp_str
from reportlab.lib.units import cm
from reportlab.pdfgen.canvas import Canvas

from atelier.pdf_export import _paper_copies, _tiling, export_pdf
from atelier.pattern import pattern


def template(fmt="A4", layers=None):
    piece = {"id":"bodice", "name":"Corsage test", "vertices":[[0,0],[12,0],[12,18],[0,18]], "allowance":1.2,
             "finishes":[{"id":"buttons","type":"button","count":2,"spacing":3,"position":[5,4],"diameter":1.5},
                         {"id":"holes","type":"buttonhole","count":2,"spacing":3,"position":[9,4],"length":1.8},
                         {"id":"hem","type":"hem","edge":2,"depth":3}]}
    return {"garment":"custom","settings":{"printFormat":fmt, "printLayers":layers or {}, "customPieces":[piece]}}


def uncompressed(project):
    with patch("atelier.pdf_export.canvas.Canvas", lambda file, **kw: Canvas(file, **{**kw,"pageCompression":0})):
        pdf = export_pdf(project, piece_ids=["bodice"])
    return pdf, re.findall(rb"\nstream\r?\n(.*?)endstream",pdf,re.S)[-1]


class PrintSheetsTests(unittest.TestCase):
    def test_single_sheet_and_a4_mosaic_include_every_generated_master_at_full_scale(self):
        project = template("planche")
        # A long seam crossing several A4 sheets must still span exactly 50 cm.
        front = project["settings"]["customPieces"][0]
        front["vertices"] = [[0,0],[50,0],[50,32],[0,32]]
        front["finishes"].append({"id":"neck","type":"collar","edge":0,"shape":"point","height":3})
        draft = pattern(project)
        self.assertGreaterEqual(len(draft["pieces"]),3)
        for fmt in ("planche","A4"):
            project["settings"]["printFormat"] = fmt
            with patch("atelier.pdf_export.canvas.Canvas", lambda file, **kw: Canvas(file, **{**kw,"pageCompression":0})):
                data = export_pdf(project)
            self.assertIn(b"/PrintScaling /None", data)
            pages = re.findall(rb"\nstream\r?\n(.*?)endstream", data, re.S)
            for piece in draft["pieces"]:
                title = piece["name"].split(" · ")[0].encode("ascii")
                self.assertTrue(any(title in p for p in pages), title)
            if fmt == "planche":
                self.assertEqual(len(pages),1)
            else:
                self.assertGreater(len(pages),6)
                self.assertIn(b"(B2)",data)
                self.assertEqual(set(re.findall(rb"/MediaBox \[.*?\]",data)),
                                 {f"/MediaBox [ 0 0 {fp_str(*A4)} ]".encode()})
            horizontal = re.findall(rb"n (-?[.\d]+) (-?[.\d]+) m (-?[.\d]+) (-?[.\d]+) l", pages[-1] if fmt=="planche" else b"\n".join(pages))
            self.assertTrue(any(abs(float(x1)-float(x0)-50*cm)<.01 and y0==y1 for x0,y0,x1,y1 in horizontal))

    def test_exact_scale_for_tiled_paper_and_plotter(self):
        for fmt, size in (("A4",A4),("A0",A0)):
            project = template(fmt)
            pdf, page = uncompressed(project)
            piece = pattern(project)["pieces"][0]
            self.assertIn(f"/MediaBox [ 0 0 {fp_str(*size)} ]".encode(), pdf)
            first, second = piece["seam"][:2]
            spec = _tiling(piece, fmt)
            x, top = (size[0]-spec["tileWidth"]*cm)/2, size[1]-2.03*cm
            coords = [fp_str(x+(px-spec["xmin"])*cm, top-(py-spec["ymin"])*cm) for px,py in (first,second)]
            self.assertIn(f"{coords[0]} m {coords[1]} l".encode(), page)
            self.assertIn(b"Marge courante 1,2 cm",page)
            self.assertIn(b"Bouton 1.1",page)
            self.assertIn(b"1,8 cm",page)
            self.assertIn(b"ourlet 3 cm",page)
            self.assertIn(b"DF ",page)

    def test_stroke_filters_do_not_change_the_cutline_or_the_grain(self):
        piece=pattern(template())["pieces"][0]
        self.assertIn([13.2,22.2],piece["points"])
        _,visible=uncompressed(template())
        _,hidden=uncompressed(template(layers={"seam":False,"allowance":False,"marks":False,"labels":False}))
        self.assertIn(b"[5 3]",visible)
        self.assertNotIn(b"[5 3]",hidden)
        self.assertIn(b"Bouton 1.1",visible)
        self.assertNotIn(b"Bouton 1.1",hidden)
        self.assertIn(b"1.15 w",hidden)
        self.assertIn(b"(DF)",hidden)

    def test_layers_cut_net_receive_their_own_paper_even_without_fabric_printing(self):
        cuts = [{"material":"fabric","quantity":2,"pair":True}, {"material":"canvas","quantity":2,"pair":True,"net":True}]
        piece = {"materialCuts":cuts}
        layers = _paper_copies({},piece)
        self.assertEqual([[c["material"] for c in group] for group in layers],[["fabric"],["canvas"]])
