import asyncio
import json
from pathlib import Path
import shutil
import subprocess
import unittest

from atelier.piece_library import make_drawing
from tests.test_api import request


ROOT = Path(__file__).resolve().parents[1]
EDIT = """
import { readFileSync } from 'node:fs';
import { applySketchModification } from './web/studio-sketch-modify.js';
const {project,pieceId,part,operation,options}=JSON.parse(readFileSync(0,'utf8'));
const next=applySketchModification(project,pieceId,part,operation,options);
process.stdout.write(JSON.stringify(next.project));
"""


@unittest.skipUnless(shutil.which("node"), "Le test d’intégration de l’éditeur nécessite Node.")
class SketchModificationApiTests(unittest.IsolatedAsyncioTestCase):
    async def test_native_cuff_with_marks_finishes_constraints_and_seams_remains_printable(self):
        project = make_drawing({"name":"Poignet", "profile":"femme", "garment":"shirt",
                                "patternId":"overshirt", "settings":{}, "measures":{}})
        cuff = next(p for p in project["settings"]["customPieces"] if p["id"] == "cuff")
        cuff.update(internalLines=[{"type":"ellipse","radii":[1.25,.5],"center":[7,7],"angle":30},
                                   [[2,7],[15,7]]],
                    notches=[{"edge":0,"fraction":.5}],
                    finishes=[{"type":"hem","id":"hem","edges":[3,0],"depth":1.5}],
                    sketchConstraints=[{"type":"horizontal","refs":[{"kind":"edge","index":0}]}])
        project["settings"].update(customPieces=[cuff], customMounts={}, pieceFabrics={},
                                   customSeams=[{"a":{"pieceId":"cuff","edge":1},
                                                 "b":{"pieceId":"cuff","edge":3},"reverse":True}])
        examples = [
            ("fillet", "vertex", 0, 1, 1),
            ("chamfer", "vertex", 0, 1, 1),
            ("offset", "body", None, 1, 2),
            ("offset", "edge", 0, 1, 1),
            ("offset", "edge", 0, -1, 1),
            ("offset", "internal", 0, .2, 1),
            ("rectangular-pattern", "body", None, {"columns":2,"rows":1,"dx":25,"dy":0}, 2),
            ("circular-pattern", "body", None, {"count":3,"angle":180,"center":[0,0]}, 3),
            ("circular-pattern", "internal", 0, {"count":4,"angle":360,"center":[9,7]}, 1),
            ("trim", "internal", 1, {"point":[7,7]}, 1),
        ]
        for operation,kind,index,options,expected in examples:
            with self.subTest(operation=operation,kind=kind):
                payload={"project":project,"pieceId":"cuff","part":{"kind":kind,"index":index},
                         "operation":operation,"options":options}
                process=await asyncio.to_thread(subprocess.run, ["node","--input-type=module","-e",EDIT],cwd=ROOT,
                                                input=json.dumps(payload),capture_output=True,check=True,text=True)
                edited=json.loads(process.stdout)
                status,body,_=await request("POST","/api/pattern",edited)
                self.assertEqual(status,200,body[:300])
                draft=json.loads(body)
                self.assertEqual(len(draft["pieces"]),expected)
                self.assertGreaterEqual(len(draft["layout"]["placements"]),expected)
                self.assertTrue(any("Ellipse" in m["label"] for m in draft["pieces"][0]["marks"]))
                self.assertTrue(any("ourlet" in m["label"] for m in draft["pieces"][0]["marks"]))
                status,pdf,_=await request("POST","/api/export",edited)
                self.assertEqual(status,200,pdf[:300])
                self.assertTrue(pdf.startswith(b"%PDF-"))
                self.assertIn(b"/PrintScaling /None",pdf)
