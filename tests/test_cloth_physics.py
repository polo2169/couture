import math
import os
import unittest

from atelier import drape
from atelier.cloth_physics import cloth_physics
from atelier.pattern import PROFILE_MEASURES, pattern


class MaterialDrapeTest(unittest.TestCase):
    def test_material_parameters_and_cache(self):
        def payload(settings):
            return drape._key(drape._payload({"settings": settings}))
        self.assertEqual(payload({}), payload({"clothPhysics": {"preset": "cotton"}}))
        self.assertEqual(payload({}), payload({"fabric": {"kind": "photo"}, "motifMatches": {}}))
        self.assertNotEqual(payload({}), payload({"clothPhysics": {"preset": "poplin"}}))
        for bad in (None, {"preset": []}, {"weight": True}, {"weight": float("nan")},
                    {"suppleness": 8}, {"stretch": -1}):
            with self.assertRaises(ValueError):
                cloth_physics({"clothPhysics": bad})

    @unittest.skipUnless(os.environ.get("ATELIER_TEST_BLENDER") == "1", "Calcul Blender")
    def test_poplin_and_viscose_on_same_pleated_skirt(self):
        project = {"profile": "femme", "settings": {"pleats": True, "flare": 15}}
        draft = pattern(project)
        data = {"panels": draft["panels"], "bodyLength": draft["bodyLength"],
                "measures": PROFILE_MEASURES["femme"]}
        results = [drape._simulate(drape._executable(), dict(data, physics=cloth_physics(
            {"clothPhysics": {"preset": preset}}))) for preset in ("poplin", "viscose")]
        a, b = results
        # Blender may choose the opposite diagonal of the same cloth quad
        # after it deforms. UVs, vertices and paper hem identify the same cut.
        self.assertEqual(a["uvs"], b["uvs"])
        self.assertEqual(a["hemIndices"], b["hemIndices"])
        self.assertEqual(len(a["indices"]), len(b["indices"]))
        self.assertEqual(len(a["positions"]), len(b["positions"]))
        delta = [abs(x-y) for x,y in zip(a["positions"], b["positions"])]
        self.assertTrue(all(map(math.isfinite, delta)))
        self.assertGreater(max(delta), .1)
