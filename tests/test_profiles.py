from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import os
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from atelier.profiles import all_profiles, append_measurement, create_profile, delete_profile, get_profile, rename_profile


def snapshot(waist=72, date="2026-11-29"):
    return {"profile":"femme","measuredOn":date,"measures":{"height":168,"waist":waist,"hip":96,"hipDepth":20}}


class FamilyProfilesTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.path = Path(temp.name)
        self.addCleanup(temp.cleanup)
        env = patch.dict(os.environ, {"LISIERE_DATA":temp.name})
        env.start()
        self.addCleanup(env.stop)

    def test_empty_and_immutable_dated_measurements(self):
        self.assertEqual(all_profiles(), [])
        first = create_profile({"alias":"  Camille  ",**snapshot()})
        self.assertEqual(first["alias"], "Camille")
        updated = append_measurement(first["id"], {**snapshot(74,"2026-12-04"),"version":1})
        self.assertEqual([h["measuredOn"] for h in updated["history"]], ["2026-12-04","2026-11-29"])
        self.assertEqual([h["measures"]["waist"] for h in updated["history"]], [74,72])
        rename = rename_profile(first["id"], {"alias":"C.","version":updated["version"]})
        self.assertEqual(rename["history"], updated["history"])
        third = append_measurement(first["id"], {**snapshot(75),"version":rename["version"]})
        self.assertEqual(third["history"][0]["revision"],3)
        self.assertEqual(get_profile(first["id"]),third)
        self.assertEqual(all_profiles()[0]["latestRevision"],3)

    def test_reuse_shirt_and_trousers_measurements(self):
        data = snapshot()
        data["measures"].update(chest=94, shoulder=39, armLength=60, neck=37, rise=26, inseam=74, thigh=56)
        card = create_profile({"alias":"Essayage", **data})
        self.assertEqual(get_profile(card["id"])["history"][0]["measures"], data["measures"])
        with self.assertRaises(HTTPException):
            append_measurement(card["id"], {**data, "version":1, "measures":{**data["measures"], "rise":0}})

    def test_delete_one_card_preserves_other_and_project_copies(self):
        first = create_profile({"alias":"C.",**snapshot()})
        other = create_profile({"alias":"M.",**snapshot(82)})
        saved_project = {"measures":dict(first["history"][0]["measures"])}
        with self.assertRaises(HTTPException) as stale:
            delete_profile(first["id"],99)
        self.assertEqual(stale.exception.status_code,409)
        delete_profile(first["id"],1)
        self.assertEqual([p["id"] for p in all_profiles()],[other["id"]])
        self.assertEqual(saved_project["measures"]["waist"],72)
        with closing(sqlite3.connect(self.path / "projets.sqlite")) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM measurement_history WHERE card_id=?", (first["id"],)).fetchone()[0],0)

    def test_concurrent_updates_reject_stale_version(self):
        first = create_profile({"alias":"C.",**snapshot()})
        def update(waist):
            try:
                return append_measurement(first["id"],{**snapshot(waist),"version":1})["version"]
            except HTTPException as exc:
                return exc.status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(update,[72.5,73.5]))
        self.assertEqual(sorted(results),[2,409])
        self.assertEqual(len(get_profile(first["id"])["history"]),2)

    def test_invalid_input_is_rejected_without_empty_cards(self):
        for data in [
            {"alias":"","measuredOn":"2026-12-01"}, {"alias":"A.",**snapshot(date="2026-02-30")},
            {"alias":"B.",**snapshot(waist=False)}, {"alias":"C.",**snapshot(),"measures":{}},
            {"alias":"E.",**snapshot(),"profile":"inconnu"},
        ]:
            with self.subTest(data=data), self.assertRaises(HTTPException):
                create_profile(data)
        self.assertEqual(all_profiles(),[])


if __name__ == "__main__":
    unittest.main()
