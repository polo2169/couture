"""Exercise the FastAPI entry points against a separate, temporary family database."""
import asyncio
from copy import deepcopy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import unquote

from atelier import server


LEGACY_SKIRT = {
    "name": "Jupe droite", "profile": "femme",
    "measures": {"height": 168, "waist": 72, "hip": 96, "hipDepth": 20},
    "settings": {"length": 60, "ease": 4, "hipEase": 4, "flare": 4, "hem": 3,
                 "allowance": 1, "fabricWidth": 140, "fabricFold": True, "waistband": True,
                 "color": "#A65F48", "pocket": False, "pleats": False, "buttons": False,
                 "loops": False, "slit": False, "fly": False},
}

OLD_EXPORTS = """CREATE TABLE exports (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL, pattern_revision TEXT NOT NULL, name TEXT NOT NULL,
    created TEXT NOT NULL, project_data TEXT NOT NULL, pdf BLOB NOT NULL,
    UNIQUE(project_id, revision, pattern_revision))"""


async def request(method, url, data=None, origin=None, *, host="atelier.test", forwarded_proto=None):
    """Issue an ASGI request in-process, including the normal middleware stack."""
    path, _, query = url.partition("?")
    headers = [(b"host", host.encode()), (b"content-type", b"application/json")]
    if forwarded_proto:
        headers.append((b"x-forwarded-proto", forwarded_proto.encode()))
    if origin:
        headers.append((b"origin", origin.encode()))
    scope = {
        "type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"},
        "method": method, "scheme": "http", "path": unquote(path), "raw_path": path.encode(),
        "query_string": query.encode(), "headers": headers,
        "client": ("127.0.0.1", 12000), "server": ("atelier.test", 80), "http_version": "1.1",
    }
    payload = json.dumps(data).encode() if data is not None else b""
    delivered = False
    messages = []

    async def receive():
        nonlocal delivered
        if delivered:
            await asyncio.Event().wait()
        delivered = True
        return {"type":"http.request", "body":payload, "more_body":False}

    async def send(message):
        messages.append(message)

    await server.app(scope, receive, send)
    start = next(m for m in messages if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in messages if m["type"] == "http.response.body")
    return start["status"], body, dict(start["headers"])


class AtelierApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        directory = tempfile.TemporaryDirectory(prefix="lisiere-test-")
        self.addCleanup(directory.cleanup)
        data_patch = patch.object(server, "DATA", Path(directory.name))
        data_patch.start()
        self.addCleanup(data_patch.stop)
        self.lifespan = server.lifespan(server.app)
        await self.lifespan.__aenter__()
        self.addAsyncCleanup(self.lifespan.__aexit__, None, None, None)

    async def test_unvalidated_strokes_round_trip_as_one_piece_before_cutting(self):
        project = {
            "name": "Brouillon du dos", "profile": "femme", "garment": "custom", "measures": {},
            "settings": {"customPieces": [{
                "id": "dos", "name": "Dos", "closed": False, "sketchEditing": True, "sketchLoop": True,
                "vertices": [[0, 0], [20, 0], [20, 30], [0, 30]], "curves": {"3": [[0, 18], [0, 12]]},
                "sketchStrokes": [{"vertices": [[5, 5], [8, 8]], "curves": {"0": [8, 5]}}],
                "sketchGuides": [{"sketchRole": "text", "vertices": [[27, 16]], "sketchText": "Milieu dos"},
                                 {"sketchRole": "projection", "vertices": [[2, 0], [22, 30]], "curves": {"0": [15, 20]}}],
            }]},
        }
        status, body, _ = await request("POST", "/api/projects", project)
        self.assertEqual(status, 201, body)
        row = json.loads(body)
        _, body, _ = await request("GET", "/api/projects")
        restored = next(r["project"] for r in json.loads(body) if r["id"] == row["id"])
        self.assertEqual(restored, project)
        status, body, _ = await request("POST", "/api/pattern", restored)
        self.assertEqual(status, 200)
        self.assertEqual((json.loads(body)["openPieceCount"], json.loads(body)["pieces"]), (1, []))
        self.assertEqual((await request("POST", "/api/export", restored))[0], 422)

        piece = restored["settings"]["customPieces"][0]
        piece.update(closed=True, internalLines=[[[5, 5], [8, 5], [8, 8]]])
        for key in ("sketchStrokes", "sketchEditing", "sketchLoop"):
            del piece[key]
        status, body, _ = await request("PUT", "/api/projects/"+row["id"], {"revision": row["revision"], "project": restored})
        self.assertEqual(status, 200, body)
        status, body, _ = await request("POST", "/api/pattern", restored)
        self.assertEqual(status, 200)
        draft = json.loads(body)
        self.assertEqual((draft["openPieceCount"], [p["id"] for p in draft["pieces"]]), (0, ["dos"]))
        self.assertEqual([m["type"] for m in draft["pieces"][0]["marks"]], ["internal"])
        status, body, _ = await request("POST", "/api/export", restored)
        self.assertEqual(status, 200)
        self.assertTrue(body.startswith(b"%PDF-"))

    async def test_shelf_reuses_paper_twice_without_project_or_measurements(self):
        source = {"name":"Référence", "profile":"femme", "garment":"shirt", "patternId":"band-blouse",
                  "measures":{"neck":37}, "settings":{}}
        status, body, _ = await request("POST", "/api/drawing/library", {"project":source, "pieceId":"stand", "name":"Mon col"})
        self.assertEqual(status,201)
        identifier = json.loads(body)["id"]
        _, listing, _ = await request("GET", "/api/drawing/library")
        self.assertIn({"id":identifier,"name":"Mon col"},json.loads(listing))
        path = "/api/drawing/library/"+identifier
        _, first, _ = await request("GET", path)
        _, second, _ = await request("GET", path)
        a,b = json.loads(first),json.loads(second)
        self.assertNotEqual(a["piece"]["id"],b["piece"]["id"])
        self.assertEqual(a["piece"]["paper"],b["piece"]["paper"])
        self.assertEqual(a["piece"]["name"],"Mon col")
        self.assertEqual(a["preview"]["cut"],a["piece"]["paper"]["points"])
        self.assertNotIn("measures", a)
        _, rows, _ = await request("GET", "/api/projects")
        self.assertNotIn("Référence", [row["project"]["name"] for row in json.loads(rows)])
        status, _, _ = await request("POST", "/api/projects",{
            "name":"Dessin", "profile":"homme","garment":"custom","measures":{},
            "settings":{"customPieces":[a["piece"],b["piece"]]}})
        self.assertEqual(status,201)

    async def test_library_restores_editable_circle_and_curved_internal_marks(self):
        marks = [{"type":"circle","center":[3,4],"diameter":2}, [[3,5],[6,9],[9,5]]]
        piece = {"id":"p","name":"Poche","closed":True,"vertices":[[0,0],[14,0],[14,18],[0,18]],
                 "sheetOrigin":[13,27],"internalLines":marks}
        source = {"name":"Dessin","profile":"femme","garment":"custom","measures":{},"settings":{"customPieces":[piece]}}
        status, body, _ = await request("POST", "/api/drawing/library", {"project":source,"pieceId":"p"})
        self.assertEqual(status,201)
        status, body, _ = await request("GET", "/api/drawing/library/"+json.loads(body)["id"])
        self.assertEqual(status,200)
        restored = json.loads(body)["piece"]
        self.assertNotIn("sheetOrigin", restored)
        self.assertNotEqual(restored["id"],piece["id"])
        self.assertEqual(restored["internalLines"],marks)
        source["settings"]["customPieces"] = [restored]
        status, body, _ = await request("POST", "/api/pattern", source)
        self.assertEqual(status,200)
        self.assertEqual([m["label"] for m in json.loads(body)["pieces"][0]["marks"]],
                         ["Cercle interne 1 · Ø 2 cm","Courbe interne 2"])

    async def test_invalid_local_alteration_does_not_replace_saved_pattern(self):
        project = deepcopy(LEGACY_SKIRT)
        status, result, _ = await request("POST", "/api/projects", project)
        self.assertEqual(status, 201)
        saved = json.loads(result)
        project["settings"]["shapeEdits"] = {"front": [
            {"u": .5, "v": .6, "dx": 2, "dy": 0, "radius": 1}
        ]}
        status, _, _ = await request("PUT", "/api/projects/" + saved["id"],
                                     {"project": project, "revision": saved["revision"]})
        self.assertEqual(status, 422)
        _, result, _ = await request("GET", "/api/projects")
        original = next(p for p in json.loads(result) if p["id"] == saved["id"])
        self.assertEqual(original["revision"], saved["revision"])
        self.assertEqual(original["project"], saved["project"])

    async def test_two_photographs_on_a_dress_remain_in_the_frozen_dossier(self):
        import base64
        from io import BytesIO
        from PIL import Image

        samples = {}
        for zone, color, name in (("bodice", "teal", "Coton canard"), ("skirt", "orange", "Coton abricot")):
            stream = BytesIO()
            Image.new("RGB", (64, 64), color).save(stream, "JPEG")
            payload = {"name": name, "image": "data:image/jpeg;base64," + base64.b64encode(stream.getvalue()).decode()}
            status, created, _ = await request("POST", "/api/fabrics", payload)
            self.assertEqual(status, 201)
            samples[zone] = {"kind": "photo", "sampleId": json.loads(created)["id"], "widthCm": 9, "angle": 24}
        project = {"name": "Robe bicolore", "profile": "femme", "garment": "dress", "patternId": "gathered-dress",
                   "measures": {}, "settings": {"fabricZones": dict(samples), "printFabric": True}}
        for invalid in ({"unknown": {"kind": "denim"}}, None, {"skirt": {"kind": "unknown"}},
                        {"front": {"kind": "gingham", "widthCm": 10**400}},
                        {"bodice": {"kind": "gingham", "color": []}}, {"pockets": {"kind": "photo", "sampleId": "0"*64}}):
            settings = {**project["settings"], "fabricZones": invalid}
            self.assertEqual((await request("POST", "/api/projects", {**project, "settings": settings}))[0], 422)
        status, created, _ = await request("POST", "/api/projects", project)
        self.assertEqual(status, 201)
        saved = json.loads(created)
        stored = saved["project"]["settings"]["fabricZones"]
        self.assertEqual([stored[z]["name"] for z in samples], ["Coton canard", "Coton abricot"])
        path = "/api/projects/" + saved["id"]
        status, body, _ = await request("POST", path + "/export", {"revision": saved["revision"]})
        self.assertEqual(status, 200)
        url = json.loads(body)["url"]
        original = (await request("GET", url))[1]
        self.assertEqual(original.count(b"/Subtype /Image"), 2)
        project["settings"]["fabricZones"].pop("skirt")
        status, body, _ = await request("PUT", path, {"project": project, "revision": saved["revision"]})
        self.assertEqual(status, 200)
        preview = (await request("POST", "/api/export", project))[1]
        self.assertEqual(preview.count(b"/Subtype /Image"), 1)
        self.assertEqual((await request("GET", url))[1], original)

        lined = {**project, "patternId": "strapless-dress", "settings": {
            "printFabric": True, "materialFabrics": {"lining": samples["bodice"]},
            "pieceFabrics": {"lining/front": samples["skirt"], "fabric/front": {"kind": "satin", "color": "#713458"}}}}
        status, body, _ = await request("POST", "/api/projects", lined)
        self.assertEqual(status, 201)
        record = json.loads(body)
        saved_settings = record["project"]["settings"]
        self.assertEqual(saved_settings["materialFabrics"]["lining"]["name"], "Coton canard")
        self.assertEqual(saved_settings["pieceFabrics"]["lining/front"]["name"], "Coton abricot")
        status, edition, _ = await request("POST", "/api/projects/" + record["id"] + "/export",
                                           {"revision": record["revision"]})
        self.assertEqual(status, 200)
        printed = (await request("GET", json.loads(edition)["url"]))[1]
        self.assertEqual(printed.count(b"/Subtype /Image"), 2)
        for malformed in ({"materialFabrics": []}, {"materialFabrics": {"bad": {"kind": "satin"}}},
                          {"pieceFabrics": {"lining/": {"kind": "satin"}}},
                          {"pieceFabrics": {"lining/back": {"kind": "photo", "sampleId": "0"*64}}}):
            invalid = {**lined, "settings": {**lined["settings"], **malformed}}
            self.assertEqual((await request("POST", "/api/pattern", invalid))[0], 422)

    async def test_fabric_sample_survives_project_save_and_deduplicates(self):
        import base64
        from io import BytesIO
        from PIL import Image

        photo = Image.new("RGB", (120, 120), "teal")
        binary = BytesIO()
        photo.save(binary, "JPEG", comment=b"private camera note")
        jpeg = binary.getvalue()
        sample = {"name": "Mon sergé", "image": "data:image/jpeg;base64," +
                  base64.b64encode(jpeg).decode(), "widthCm": 7.5}
        status, body, _ = await request("POST", "/api/fabrics", sample)
        self.assertEqual(status, 201)
        stored = json.loads(body)
        self.assertEqual(stored["widthCm"], 7.5)
        uri = "/api/fabrics/" + stored["id"] + ".jpg"
        status, encoded, headers = await request("GET", uri)
        self.assertEqual(status, 200)
        self.assertEqual(headers[b"content-type"], b"image/jpeg")
        self.assertNotIn(b"private camera note", encoded)
        for content in (jpeg, encoded):
            backup = dict(sample, image="data:image/jpeg;base64," + base64.b64encode(content).decode())
            self.assertEqual(json.loads((await request("POST", "/api/fabrics", backup))[1])["id"], stored["id"])
        self.assertEqual(len(json.loads((await request("GET", "/api/fabrics"))[1])), 1)
        project = deepcopy(LEGACY_SKIRT)
        project["settings"]["fabric"] = {"kind": "photo", "sampleId": stored["id"], "widthCm": 8.5, "angle": 45}
        status, body, _ = await request("POST", "/api/projects", project)
        self.assertEqual(status, 201)
        spec = json.loads(body)["project"]["settings"]["fabric"]
        self.assertEqual((spec["sampleId"], spec["name"], spec["angle"]), (stored["id"], "Mon sergé", 45))
        saved = json.loads(body)
        project["settings"]["printFabric"] = True
        status, preview, _ = await request("POST", "/api/export", project)
        self.assertEqual(status, 200)
        self.assertEqual(preview.count(b"/Subtype /Image"), 1)
        path = "/api/projects/" + saved["id"]
        changed = json.loads((await request("PUT", path, {"revision": saved["revision"], "project": project}))[1])
        status, info, _ = await request("POST", path + "/export", {"revision": changed["revision"]})
        self.assertEqual(status, 200)
        snapshot = json.loads(info)["url"]
        pdf = (await request("GET", snapshot))[1]
        self.assertEqual(pdf.count(b"/Subtype /Image"), 1)
        project["settings"]["printFabric"] = False
        await request("PUT", path, {"revision": changed["revision"], "project": project})
        self.assertEqual((await request("GET", snapshot))[1], pdf)
        project["settings"]["fabric"]["sampleId"] = "0"*64
        self.assertEqual((await request("POST", "/api/projects", project))[0], 422)
        self.assertEqual((await request("POST", "/api/fabrics", {"name": "x", "image": "https://example.org/a.jpg"}))[0], 422)
        # request() sends no Content-Length, as with an HTTP chunked upload.
        self.assertEqual((await request("POST", "/api/fabrics", {"image": "x" * 250_001}))[0], 413)

    async def test_only_public_http_redirects_to_canonical_https(self):
        public_host = "couture.rudder-aero.com"
        with patch.object(server, "PUBLIC_HOST", public_host):
            target = "/patrons/a%2Fb%3Fmode?nom=Jupe%20A&v=2"
            status, _, headers = await request("POST", target, host=public_host + ":80", forwarded_proto="http")
            self.assertEqual(status, 308)
            self.assertEqual(headers[b"location"].decode(), "https://" + public_host + target)
            for host, proto in [(public_host, "https"), ("atelier.test", "http"), ("atelier.test", None)]:
                with self.subTest(host=host, proto=proto):
                    self.assertEqual((await request("GET", "/api/projects", host=host, forwarded_proto=proto))[0], 200)

    async def test_new_garments_do_not_queue_a_skirt_simulation(self):
        for garment in ("shirt", "trousers", "dress"):
            project = {**LEGACY_SKIRT, "garment":garment, "settings":{"fabricWidth":140}}
            for path in ("/api/drape", "/api/drape/status"):
                status, body, _ = await request("POST", path, project)
                self.assertEqual(status, 422)
                self.assertIn("jupe", json.loads(body)["detail"])

    async def test_two_windows_saving_same_revision(self):
        data = deepcopy(LEGACY_SKIRT)
        status, body, _ = await request("POST", "/api/projects", data, origin="http://atelier.test")
        self.assertEqual(status, 201)
        record = json.loads(body)
        endpoint = "/api/projects/" + record["id"]
        old = record["revision"]

        async def save(name):
            project = dict(data, name=name)
            status, body, _ = await request("PUT", endpoint, {"project":project, "revision":old})
            return status, json.loads(body)

        responses = await asyncio.gather(save("Jupe à poches"), save("Jupe midi"))
        self.assertCountEqual([r[0] for r in responses], [200,409])
        winner = next(record for status, record in responses if status == 200)
        status, body, _ = await request("GET", "/api/projects")
        self.assertEqual(status, 200)
        saved = next(p for p in json.loads(body) if p["id"] == winner["id"])
        self.assertEqual(saved, winner)
        self.assertEqual(saved["revision"], old+1)
        self.assertEqual((await request("DELETE", f"{endpoint}?revision={old}"))[0], 409)
        self.assertEqual((await request("DELETE", f"{endpoint}?revision={old+1}"))[0], 204)

    async def test_catalog_project_keeps_model_on_edit_export_and_reopen(self):
        project = {"name":"Blouse de Camille","garment":"shirt","patternId":"band-blouse",
                   "profile":"femme","measures":{"wrist":19},"settings":{}}
        status, body, _ = await request("POST", "/api/projects", project)
        self.assertEqual(status, 201)
        row = json.loads(body)
        path = "/api/projects/" + row["id"]
        edited = {**project, "name":"Blouse ajustée", "settings":{"length":68}}
        status, body, _ = await request("PUT", path, {"revision":row["revision"], "project":edited})
        self.assertEqual(status, 200)
        saved = json.loads(body)
        version = {"revision":saved["revision"]}
        status, body, _ = await request("POST", path + "/export", version)
        self.assertEqual(status, 200)
        edition = json.loads(body)
        async with server.lifespan(server.app):
            rows = json.loads((await request("GET", "/api/projects"))[1])
            reopened = next(r for r in rows if r["id"] == row["id"])
            self.assertEqual(reopened, saved)
            self.assertEqual(reopened["project"], edited)
            status, body, _ = await request("POST", "/api/pattern", reopened["project"])
            self.assertEqual(status, 200)
            draft = json.loads(body)
            self.assertEqual(draft["patternId"], "band-blouse")
            self.assertEqual(draft["style"]["collar"], "band")
            self.assertEqual(draft["length"], 68)
            self.assertEqual(draft["revision"], edition["patternRevision"])
            status, pdf, _ = await request("GET", edition["url"])
            self.assertEqual(status, 200)
            self.assertIn(draft["revision"].encode(), pdf)

    async def test_invalid_catalog_identity_is_rejected_before_writing(self):
        original = json.loads((await request("GET", "/api/projects"))[1])
        row = original[0]
        path = "/api/projects/" + row["id"]
        for garment, model in [("skirt","overshirt"), ("shirt","wide-trousers"),
                               ("trousers","band-blouse"), ("shirt","inconnu"),
                               ("trousers","a-line-dress"), ("dress","dress-trousers"),
                               ("skirt",""), ("shirt",None), ("trousers",{}), ("shirt",False)]:
            with self.subTest(garment=garment, model=model):
                invalid = {**row["project"], "garment":garment, "patternId":model}
                for endpoint in ("/api/projects", "/api/pattern", "/api/export"):
                    self.assertEqual((await request("POST", endpoint, invalid))[0], 422)
                status, _, _ = await request("PUT", path, {"revision":row["revision"], "project":invalid})
                self.assertEqual(status, 422)
                with self.assertRaises(ValueError):
                    server.pattern(invalid)
        self.assertEqual(json.loads((await request("GET", "/api/projects"))[1]), original)

    async def test_seed_is_not_recreated_after_deletion_and_restart(self):
        data = json.loads((await request("GET", "/api/projects"))[1])
        self.assertEqual(len(data), 1)
        initial = data[0]
        self.assertEqual(initial["project"]["garment"], "custom")
        settings = initial["project"]["settings"]
        self.assertTrue(settings["studio"])
        self.assertEqual(set(settings["customMounts"]), {"front", "back", "sleeve-left", "sleeve-right"})
        self.assertEqual(len(settings["customSeams"]), 10)
        status, _, _ = await request("DELETE", f"/api/projects/{initial['id']}?revision={initial['revision']}")
        self.assertEqual(status, 204)
        async with server.lifespan(server.app):
            self.assertEqual(json.loads((await request("GET", "/api/projects"))[1]), [])

    async def test_pattern_and_vector_pdf_agree_on_revision_input(self):
        data = deepcopy(LEGACY_SKIRT)
        data["settings"]["pocket"] = True
        status, body, _ = await request("POST", "/api/pattern", data)
        self.assertEqual(status,200)
        pattern_data = json.loads(body)
        self.assertIn("pocket", {p["id"] for p in pattern_data["pieces"]})
        status, pdf, headers = await request("POST", "/api/export",data)
        self.assertEqual(status,200)
        self.assertEqual(headers[b"content-type"],b"application/pdf")
        self.assertTrue(pdf.startswith(b"%PDF-"))
        self.assertIn(pattern_data["revision"].encode(),pdf)
        self.assertIn(b"%%EOF",pdf[-60:])
        data["measures"]["hip"] = 0
        self.assertEqual((await request("POST","/api/pattern",data))[0],422)
        self.assertEqual((await request("POST","/api/export",data))[0],422)

    async def test_foreign_origin_does_not_create_a_project(self):
        status, _, _ = await request("POST","/api/projects",LEGACY_SKIRT,origin="https://example.org")
        self.assertEqual(status,403)
        self.assertEqual(len(json.loads((await request("GET","/api/projects"))[1])),1)

    async def test_plotter_format_survives_archiving_and_matches_the_download(self):
        project = deepcopy(LEGACY_SKIRT)
        project["settings"].update(printFormat="A0", printLayers={"seam":True})
        status, body, _ = await request("POST", "/api/projects", project)
        self.assertEqual(status,201)
        saved = json.loads(body)
        status, direct, headers = await request("POST", "/api/export", project)
        self.assertEqual(status,200)
        self.assertIn(b"A0.pdf", headers[b"content-disposition"])
        status, body, _ = await request("POST", "/api/projects/"+saved["id"]+"/export", {"revision":saved["revision"]})
        self.assertEqual(status,200)
        edition = json.loads(body)
        self.assertEqual(edition["printFormat"],"A0")
        status, pdf, headers = await request("GET",edition["url"])
        self.assertEqual(status,200)
        self.assertIn(b"A0.pdf", headers[b"content-disposition"])
        self.assertIn(b"/MediaBox [ 0 0 2383.", pdf)
        self.assertIn(b"/MediaBox [ 0 0 2383.", direct)

    async def test_frozen_exports_are_idempotent_and_survive_edits(self):
        saved = json.loads((await request("GET", "/api/projects"))[1])[0]
        path = "/api/projects/" + saved["id"]
        version = {"revision": saved["revision"]}
        requests = [request("POST", path + "/export", version) for _ in range(2)]
        first, second = await asyncio.gather(*requests)
        self.assertEqual(first[0], 200)
        self.assertEqual(first, second)
        archive = json.loads(first[1])
        status, original, _ = await request("GET", archive["url"])
        self.assertEqual(status, 200)
        self.assertIn(archive["patternRevision"].encode(), original)

        changed = deepcopy(saved["project"])
        changed["settings"]["allowance"] += 0.5
        updated = json.loads((await request("PUT", path, {**version, "project":changed}))[1])
        second_version = {"revision": updated["revision"]}
        newer = json.loads((await request("POST", path + "/export", second_version))[1])
        self.assertNotEqual(archive["patternRevision"], newer["patternRevision"])
        self.assertNotEqual(original, (await request("GET", newer["url"]))[1])
        self.assertEqual(json.loads((await request("POST", path + "/export", version))[1]), archive)

        async with server.lifespan(server.app):
            self.assertEqual(json.loads((await request("GET", path + "/exports"))[1]), [newer, archive])
            self.assertEqual((await request("GET", archive["url"]))[1], original)

        other = json.loads((await request("POST", "/api/projects", changed))[1])
        other_path = f"/api/projects/{other['id']}/exports/{archive['id']}"
        self.assertEqual((await request("GET", other_path))[0], 404)
        self.assertEqual((await request("DELETE", path + f"?revision={updated['revision']}"))[0], 204)
        self.assertEqual((await request("GET", archive["url"]))[0], 404)
        with server.database() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM exports").fetchone()[0], 0)

    async def test_old_pleated_pdf_survives_new_drawing_for_same_saved_project(self):
        project = deepcopy(LEGACY_SKIRT)
        project["settings"]["pleats"] = True
        saved = json.loads((await request("POST", "/api/projects", project))[1])
        path = "/api/projects/" + saved["id"]
        old_bytes = b"%PDF-1.4 frozen original"
        # Recreate the pre-upgrade archive, including its original uniqueness
        # rule, in this test's temporary SQLite file.
        with server.database() as db:
            db.execute("DROP TABLE exports")
            db.execute(OLD_EXPORTS.replace("UNIQUE(project_id, revision, pattern_revision)",
                                          "UNIQUE(project_id, revision)"))
            db.execute("PRAGMA user_version=0")
            db.execute("INSERT INTO exports VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
                       ("old", saved["id"], 1, "old-pattern", project["name"], "2026-01-01",
                        json.dumps(project), old_bytes))
        async with server.lifespan(server.app):
            version = {"revision": saved["revision"]}
            editions = await asyncio.gather(*[request("POST", path + "/export", version) for _ in range(2)])
            self.assertEqual(editions[0], editions[1])
            self.assertEqual(editions[0][0], 200)
            corrected = json.loads(editions[0][1])
            self.assertNotEqual(corrected["id"], "old")
            self.assertEqual(corrected["patternRevision"], server.pattern(project)["revision"])
            history = json.loads((await request("GET", path + "/exports"))[1])
            self.assertEqual([r["id"] for r in history], [corrected["id"], "old"])
            self.assertEqual((await request("GET", history[1]["url"]))[1], old_bytes)
            self.assertIn(corrected["patternRevision"].encode(), (await request("GET", corrected["url"]))[1])
            self.assertEqual((await request("GET", "/api/projects"))[0], 200)

    async def test_guide_adds_a_new_edition_without_changing_old_pdf_or_trace(self):
        row = json.loads((await request("GET", "/api/projects"))[1])[0]
        trace = server.pattern(row["project"])["revision"]
        path = "/api/projects/" + row["id"]
        previous_pdf = b"%PDF original"
        with server.database() as db:
            db.execute("DROP TABLE exports")
            db.execute(OLD_EXPORTS)
            db.execute("PRAGMA user_version=1")
            db.execute("INSERT INTO exports VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                       ("before", row["id"], row["revision"], trace, "Origine", "2026-01-01",
                        json.dumps(row["project"]), previous_pdf))
        async with server.lifespan(server.app):
            version = {"revision": row["revision"]}
            new = json.loads((await request("POST", path + "/export", version))[1])
            self.assertTrue(new["hasSewingGuide"])
            self.assertEqual(new["patternRevision"], trace)
            self.assertEqual(json.loads((await request("POST", path + "/export", version))[1]), new)
            entries = json.loads((await request("GET", path + "/exports"))[1])
            self.assertEqual(len(entries), 2)
            old = next(item for item in entries if item["id"] == "before")
            self.assertFalse(old["hasSewingGuide"])
            self.assertEqual((await request("GET", old["url"]))[1], previous_pdf)

    async def test_preview_and_standalone_guide_do_not_save_a_project(self):
        before = (await request("GET", "/api/projects"))[1]
        project = dict(LEGACY_SKIRT, garment="shirt", patternId="band-blouse", settings={})
        status, body, _ = await request("POST", "/api/guide", project)
        self.assertEqual(status, 200)
        guide = json.loads(body)
        self.assertEqual(guide["model"], "Blouse à col officier")
        pieces = {p["id"] for p in guide["pieces"]}
        self.assertIn("stand", pieces)
        self.assertNotIn("collar", pieces)
        self.assertTrue(all(set(step["pieces"]) <= pieces for step in guide["steps"]))
        status, pdf, headers = await request("POST", "/api/guide/pdf", project)
        self.assertEqual(status, 200)
        self.assertEqual(headers[b"content-type"], b"application/pdf")
        self.assertTrue(pdf.startswith(b"%PDF-"))
        self.assertEqual((await request("GET", "/api/projects"))[1], before)

    async def test_stale_or_unproducible_revision_creates_no_export(self):
        saved = json.loads((await request("GET", "/api/projects"))[1])[0]
        path = "/api/projects/" + saved["id"]
        for revision in (0, False, "1"):
            self.assertEqual((await request("POST", path + "/export", {"revision":revision}))[0], 422)
        self.assertEqual((await request("POST", path + "/export", {"revision":saved["revision"]+1}))[0], 409)
        version = {"revision":saved["revision"]}
        with patch.object(server, "export_pdf", side_effect=ValueError("Échec du PDF")):
            self.assertEqual((await request("POST", path + "/export", version))[0], 422)
        self.assertEqual(json.loads((await request("GET", path + "/exports"))[1]), [])
        self.assertEqual((await request("POST", path + "/export", version))[0], 200)
