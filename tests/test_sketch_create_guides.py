import unittest

from atelier.pattern import pattern
from atelier.pdf_export import export_pdf


def guide(role, vertices, **attrs):
    return {"id": role, "name": role, "closed": False, "sketchRole": role, "vertices": vertices, **attrs}


def project(*pieces):
    return {"name": "Esquisse", "garment": "custom", "settings": {"customPieces": list(pieces)}}


class SketchGuideTests(unittest.TestCase):
    def test_analysis_and_export_use_the_finished_outlines(self):
        panel = {"id": "poche", "name": "Poche", "vertices": [[0, 0], [15, 0], [10, 12], [0, 12]]}
        guides = [guide("axis", [[0, 0], [0, 80]]), guide("point", [[5, 5]]),
                  guide("text", [[4, 4]], sketchText="Milieu devant"),
                  guide("projection", [[1, 1], [6, 11]], curves={"0": [[2, 4], [4, 5]]})]
        drawing = project(panel, *guides)
        draft = pattern(drawing)
        self.assertEqual(draft["openPieceCount"], 0)
        self.assertEqual([p["id"] for p in draft["pieces"]], ["poche"])
        self.assertEqual(draft["layout"]["placements"], pattern(project(panel))["layout"]["placements"])
        self.assertTrue(export_pdf(drawing).startswith(b"%PDF-"))
        with self.assertRaisesRegex(ValueError, "Fermez"):
            export_pdf(project(*guides))
        drawing["settings"]["customPieces"].append(dict(id="dessin", name="Dessin", vertices=[[0, 0]], closed=False))
        self.assertEqual(pattern(drawing)["openPieceCount"], 1)
        with self.assertRaisesRegex(ValueError, "Fermez"):
            export_pdf(drawing)

    def test_invalid_guides_do_not_bypass_the_unfinished_piece_check(self):
        for bad in [guide("axis", [[0, 0], [1, 1], [3, 5]]), guide("axis", [[1, 2], [1, 2]]),
                    guide("projection", [[0, 1]]), guide("point", [[0, 0], [2, 2]]),
                    guide("gate", []), guide("text", [[0, 0]], sketchText="   "),
                    guide("text", [[0, 0]], sketchText="X"*121),
                    guide("axis", [[0, 0], [0, 10]], curves={"0": [1, 1]}),
                    dict(guide("projection", [[0, 0], [0, 5], [2, 4]]), closed=True)]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                pattern(project(bad))
