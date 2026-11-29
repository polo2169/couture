import os
import time
import threading
import unittest
from unittest.mock import patch

from atelier import drape
from atelier.blender_worker import _initial, _row, _fold_x
from atelier.pattern import PROFILE_MEASURES, pattern


def geometry(project):
    result = pattern(project)
    return {
        "panels": result["panels"], "bodyLength": result["bodyLength"],
        "slitHeight": result["slitHeight"], "measures": PROFILE_MEASURES[project["profile"]],
    }


class ClothTest(unittest.TestCase):
    def test_measured_panel_waist_including_closed_darts_and_pleats(self):
        for profile in PROFILE_MEASURES:
            for pleats in (False, True):
                project = {"profile":profile, "settings":{"pleats":pleats}}
                data = geometry(project)
                widths = [_row(p, 0) for p in data["panels"]]
                waist = sum(2 * _fold_x(w, folds, 0)[0] for w, folds in widths)
                self.assertAlmostEqual(waist, pattern(project)["finishedWaist"], places=3)
                verts, rest, faces, seams, pin, hem, uv = _initial(data)
                self.assertEqual(len(verts), len(rest))
                self.assertEqual(len(uv), len(verts) * 2)
                self.assertEqual(len(pin), len(hem))
                self.assertTrue(faces and seams)
                self.assertAlmostEqual(100 * min(v[2] for v in verts), -data["bodyLength"])
                self.assertEqual(max(uv[::2]), 1.0)

    def test_slit_releases_centre_back_seam_below_mark(self):
        project = {"profile":"femme"}
        whole = _initial(geometry(project))
        project["settings"] = {"slit":True}
        slit = _initial(geometry(project))
        self.assertEqual(whole[2], slit[2])
        self.assertGreater(len(whole[3]), len(slit[3]))

    def test_project_only_fields_do_not_change_key(self):
        base = {"profile":"enfant", "id":"a", "settings":{"length":39}}
        self.assertEqual(drape._key(drape._payload(base)),
                         drape._key(drape._payload(dict(base, id="b", name="Autre nom"))))
        striped = dict(base, settings={**base["settings"], "fabricZones": {"front": {"kind": "stripe"}},
                                       "pieceFabrics": {"fabric/front-upper": {"kind": "denim"}},
                                       "materialFabrics": {"lining": {"kind": "satin"}},
                                       "shapeEdits": {"front": [{"u": .9, "v": .5, "dx": 2, "dy": 0, "radius": 10}]}})
        self.assertEqual(drape._key(drape._payload(base)), drape._key(drape._payload(striped)))
        updated = dict(base, settings={"length":40})
        self.assertNotEqual(drape._key(drape._payload(base)), drape._key(drape._payload(updated)))

    def test_missing_blender(self):
        with patch.object(drape, "_executable", return_value=None):
            self.assertEqual(drape.request_drape({"settings":{"length":52.1}})["state"],"unavailable")

    def test_job_returns_immediately_and_deduplicates(self):
        release, entered = threading.Event(), threading.Event()
        def simulate(_, data):
            self.assertEqual(data["measures"]["waist"], PROFILE_MEASURES["enfant"]["waist"])
            entered.set()
            release.wait(2)
            return {"positions":[0.,0.,0.]}
        project = {"profile":"enfant","settings":{"length":38.125}}
        with patch.object(drape,"_simulate",side_effect=simulate) as fn, patch.object(drape,"_executable",return_value="blender"):
            job = drape.request_drape(project)
            try:
                self.assertTrue(entered.wait(1))
                self.assertEqual(job["state"],"pending")
                self.assertEqual(drape.request_drape(project),job)
            finally:
                release.set()
            for _ in range(100):
                if drape.drape_status(project)["state"] != "pending":
                    break
                time.sleep(0.01)
            self.assertEqual(drape.drape_status(project)["state"],"ready")
            fn.assert_called_once()
        with drape._lock:
            drape._jobs.pop(job["key"], None)

    @unittest.skipUnless(os.environ.get("ATELIER_TEST_BLENDER") == "1", "Test avec le Blender installé")
    def test_real_blender_result_on_family_profiles(self):
        executable = drape._executable()
        self.assertTrue(executable)
        for profile in PROFILE_MEASURES:
            project = {"profile":profile, "settings":{"pleats":profile != "homme","slit":True}}
            data = geometry(project)
            result = drape._simulate(executable, data)
            xyz = list(zip(*[iter(result["positions"])]*3))
            self.assertGreater(len(xyz), 500)
            self.assertEqual(len(result["uvs"]), 2*len(xyz))
            self.assertLess(max(result["indices"]), len(xyz))
            hem = [xyz[i][1] for i in result["hemIndices"]]
            self.assertLess(max(hem), -data["bodyLength"] * .80)
            self.assertGreater(min(hem), -data["bodyLength"] * 1.15)


if __name__ == "__main__":
    unittest.main()
