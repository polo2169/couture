"""Real fitting archives, isolated project persistence and 1:1 A4 reprints."""
import base64
from copy import deepcopy
import json
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch
import zlib

from reportlab.pdfgen.canvas import Canvas

from atelier import server
from atelier.fitting import MAX_SNAPSHOT_BYTES, capture, comparison, validate_fittings
from atelier.pdf_export import export_pdf
from tests.test_api import LEGACY_SKIRT, request


def archive(project, name="Toile en coton"):
    entry = capture(project, name)
    project.setdefault("fittings", []).append(entry)
    return entry


def changes(project, baseline, against=None):
    rows = comparison(project, baseline["id"], (against or {}).get("id"))["pieces"]
    return {p["id"]: p for p in rows if p["status"] != "same"}


def streams(project, ids=None):
    def plain(file, **kwargs):
        return Canvas(file, **{**kwargs, "pageCompression": 0})
    with patch("atelier.pdf_export.canvas.Canvas", plain):
        return re.findall(rb"\nstream\r?\n(.*?)endstream", export_pdf(project, piece_ids=ids), re.S)


class JournalTests(unittest.TestCase):
    def test_compare_two_archives_and_current_without_redrafting_old_measurements(self):
        project = deepcopy(LEGACY_SKIRT)
        first = archive(project)
        self.assertEqual(changes(project, first), {})
        project["settings"]["shapeEdits"] = {"front": [dict(u=0, v=1, dx=2, dy=4, radius=12)]}
        latter = archive(project, "Retouche devant")
        project["settings"]["shapeEdits"] = {}
        self.assertEqual(changes(project, first), {})
        prior = changes(project, first, latter)
        self.assertEqual(set(prior), {"front"})
        self.assertIn("contour", prior["front"]["changes"])
        self.assertNotEqual(prior["front"]["before"]["seam"], prior["front"]["after"]["seam"])
        self.assertEqual(changes(project, latter)["front"]["after"], prior["front"]["before"])

    def test_notes_and_non_paper_edits_do_not_change_templates_and_marks_do(self):
        project = deepcopy(LEGACY_SKIRT)
        first = archive(project)
        first["notes"].append(dict(id="1", pieceId="front", x=1, y=12, text="Reprendre à la hanche", cm=-1.5))
        project["name"] = "Jupe de Léa"
        project["settings"]["fabricWidth"] = 145
        self.assertEqual(changes(project, first), {})
        project["settings"]["buttons"] = True
        diffs = changes(project, first)
        self.assertEqual(set(diffs), {"waistband"})
        self.assertIn("repères", diffs["waistband"]["changes"])
        self.assertEqual(diffs["waistband"]["before"]["points"], diffs["waistband"]["after"]["points"])

    def test_added_removed_and_printed_material(self):
        project = deepcopy(LEGACY_SKIRT)
        first = archive(project)
        project["settings"]["pocket"] = True
        second = archive(project)
        pieces = changes(project, first)
        self.assertEqual(pieces["pocket"]["status"], "added")
        self.assertIsNone(pieces["pocket"]["before"])
        project["settings"]["pocket"] = False
        self.assertEqual(changes(project, second)["pocket"]["status"], "removed")
        project["settings"]["printFabric"] = True
        self.assertIn("coupe ou tissu", changes(project, first)["front"]["changes"])

    def test_editing_one_trouser_leg_keeps_the_other_leg(self):
        project = dict(garment="trousers", patternId="five-pocket-jeans",
                       settings={"fabricZones": {"left-leg": {"kind": "gingham"}}})
        first = archive(project)
        project["settings"]["shapeEdits"] = {"back:left-leg": [dict(u=0, v=1, dx=0, dy=1, radius=12)]}
        self.assertEqual(set(changes(project, first)), {"back:left-leg"})

    def test_drawn_template_and_open_drawing(self):
        project = dict(garment="custom", settings={"customPieces": [
            {"id": "poche", "name": "Poche", "vertices": [[0, 0], [15, 0], [14, 14], [0, 12]]}]})
        first = archive(project)
        project["settings"]["customPieces"][0]["vertices"][2] = [14, 16]
        self.assertEqual(set(changes(project, first)), {"poche"})
        self.assertIn(b"/PrintScaling /None", export_pdf(project, piece_ids=["poche"]))
        project["settings"]["customPieces"][0]["closed"] = False
        with self.assertRaisesRegex(ValueError, "Fermez"):
            archive(project)

    def test_only_requested_full_size_tile_streams_and_calibration(self):
        project = deepcopy(LEGACY_SKIRT)
        full = streams(project)
        cut = streams(project, ["back"])
        self.assertIn(b"283.4646 283.4646 re", cut[0])  # ten centimetres in PDF points
        self.assertGreater(len(cut), 1)
        self.assertEqual(cut[1:], [page for page in full if b"(02  Dos" in page])
        self.assertTrue(all(b"Taille r" in page for page in cut[1:]))
        self.assertTrue(all(b"Notice de couture" not in page for page in cut))
        for selection in ([], ["missing"]):
            with self.assertRaises(ValueError):
                export_pdf(project, piece_ids=selection)

    def test_archive_validation_caps_and_pin_consistency(self):
        project = deepcopy(LEGACY_SKIRT)
        first = archive(project)
        with self.assertRaises(ValueError):
            validate_fittings([first] * 2)
        note = dict(id="1", pieceId="missing", x=3, y=4, cm=-1, text="Élargir")
        with self.assertRaises(ValueError):
            validate_fittings([{**first, "notes": [note]}])
        with self.assertRaisesRegex(ValueError, "sur le tracé"):
            validate_fittings([{**first, "notes": [{**note, "pieceId": "front", "y": -400}]}])
        for invalid in ("%%%", base64.b64encode(zlib.compress(b" " * (MAX_SNAPSHOT_BYTES + 300))).decode()):
            with self.assertRaises(ValueError):
                validate_fittings([{**first, "snapshot": invalid}])


class JournalApiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        data = patch.object(server, "DATA", Path(directory.name))
        data.start()
        self.addCleanup(data.stop)
        lifespan = server.lifespan(server.app)
        await lifespan.__aenter__()
        self.addAsyncCleanup(lifespan.__aexit__, None, None, None)

    async def test_project_save_compare_and_reprint(self):
        project = deepcopy(LEGACY_SKIRT)
        status, body, _ = await request("POST", "/api/fitting/capture", {"project": project, "name": "Toile"})
        self.assertEqual(status, 200, body)
        first = json.loads(body)
        first["notes"] = [dict(id="hanche", pieceId="front", x=10, y=15, cm=0.5, text="Donner de l’aisance")]
        project["fittings"] = [first]
        status, body, _ = await request("POST", "/api/projects", project)
        self.assertEqual(status, 201, body)
        self.assertEqual(json.loads(body)["project"]["fittings"], [first])
        payload = dict(project=project, fittingId=first["id"])
        status, _, _ = await request("POST", "/api/fitting/print", payload)
        self.assertEqual(status, 422)
        project["settings"]["pleats"] = True
        status, body, _ = await request("POST", "/api/fitting/compare", payload)
        self.assertEqual(status, 200, body)
        self.assertEqual([p["id"] for p in json.loads(body)["pieces"] if p["status"] == "changed"], ["front"])
        status, body, headers = await request("POST", "/api/fitting/print", payload)
        self.assertEqual((status, headers[b"content-type"]), (200, b"application/pdf"))
        self.assertTrue(body.startswith(b"%PDF-"))
        project["fittings"][0]["notes"][0]["cm"] = "infini"
        status, _, _ = await request("POST", "/api/projects", project)
        self.assertEqual(status, 422)
