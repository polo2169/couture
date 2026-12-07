"""Service de Lisière. Les projets et leur géométrie sont conservés sur le serveur."""
from __future__ import annotations

import json
import os
import sqlite3
from contextlib import asynccontextmanager, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote_from_bytes, urlsplit
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from .fabrics import fabric_router, fabric_specs, initialize_fabrics, validate_fabric
from .measurements import OPTIONAL
from .profiles import router as profiles_router
from .garments import selected_garment
from .pattern import _number, pattern
from .pdf_export import export_pdf, export_guide_pdf, print_options, printed_mark_label
from .guide import sewing_guide
from .cloth_physics import cloth_physics
from .piece_library import initialize_library, library_router
from .fitting import fitting_router, validate_fittings
from .drape import drape_status, request_drape

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get("LISIERE_DATA", ROOT / ".atelier-data"))
PUBLIC_HOST = os.environ.get("LISIERE_PUBLIC_HOST", "").lower()

@contextmanager
def database():
    db = sqlite3.connect(DATA / "projets.sqlite", timeout=8)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    try:
        with db:
            yield db
    finally:
        db.close()

def timestamp():
    return datetime.now(timezone.utc).isoformat()

def insert(db, project):
    identity = uuid4().hex
    db.execute("INSERT INTO projects VALUES (?,?,?,?)",
               (identity, json.dumps(project, ensure_ascii=False, allow_nan=False), 1, timestamp()))
    return identity

def record(row):
    return {"id": row["id"], "project": json.loads(row["data"]),
            "revision": row["revision"], "updated": row["updated"]}

def find(db, identity):
    row = db.execute("SELECT * FROM projects WHERE id=?", (identity,)).fetchone()
    if row is None:
        raise HTTPException(404, "Ce projet est introuvable.")
    return record(row)

PDF_EDITION = 7
EXPORT_SCHEMA = """CREATE TABLE IF NOT EXISTS exports (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL, pattern_revision TEXT NOT NULL, name TEXT NOT NULL,
    created TEXT NOT NULL, project_data TEXT NOT NULL, pdf BLOB NOT NULL,
    pdf_edition INTEGER NOT NULL,
    UNIQUE(project_id, revision, pattern_revision, pdf_edition)
)"""


def initialize_exports(db):
    # Keep frozen PDFs when either the tracing or the printed sewing guide changes.
    version = db.execute("PRAGMA user_version").fetchone()[0]
    if version < 2:
        old = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='exports'").fetchone()
        if old:
            db.execute("ALTER TABLE exports RENAME TO exports_v1")
        db.execute(EXPORT_SCHEMA)
        if old:
            fields = "id, project_id, revision, pattern_revision, name, created, project_data, pdf"
            db.execute(f"INSERT INTO exports ({fields}, pdf_edition) SELECT {fields}, 1 FROM exports_v1")
            db.execute("DROP TABLE exports_v1")
        db.execute("PRAGMA user_version=2")


@asynccontextmanager
async def lifespan(_app):
    DATA.mkdir(parents=True, exist_ok=True)
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, data TEXT NOT NULL, revision INTEGER NOT NULL, updated TEXT NOT NULL)")
        initialize_exports(db)
        initialize_fabrics(db)
        initialize_library(db)
        db.execute("CREATE TABLE IF NOT EXISTS initialisation(version INTEGER PRIMARY KEY)")
        if db.execute("INSERT OR IGNORE INTO initialisation VALUES (1)").rowcount:
            starter = Path(__file__).with_name("studio-starter.json")
            insert(db, json.loads(starter.read_text(encoding="utf-8")))
    yield

app = FastAPI(title="Lisière", docs_url=None, redoc_url=None, lifespan=lifespan)

app.include_router(profiles_router)
app.include_router(fabric_router(database))

@app.middleware("http")
async def local_requests(request: Request, call_next):
    host = request.headers.get("host", "").partition(":")[0].lower()
    if PUBLIC_HOST and host == PUBLIC_HOST and request.headers.get("x-forwarded-proto") == "http":
        raw_path = request.scope.get("raw_path") or request.scope["path"].encode()
        path = quote_from_bytes(raw_path, safe="/%:@!$&'()*+,;=")
        query = quote_from_bytes(request.scope["query_string"], safe="/%?:@!$&'()*+,;=")
        location = f"https://{PUBLIC_HOST}{path}" + (f"?{query}" if query else "")
        return Response(status_code=308, headers={"Location": location})
    if request.url.path.startswith("/api/"):
        origin = request.headers.get("origin")
        if origin and urlsplit(origin).hostname != host:
            return JSONResponse({"detail":"La requête doit venir de l’atelier local."}, 403)
        if int(request.headers.get("content-length") or 0) > 250_000:
            return JSONResponse({"detail":"Projet trop volumineux."}, 413)
    return await call_next(request)

def project_data(data):
    if not isinstance(data, dict) or not isinstance(data.get("settings"), dict) or not isinstance(data.get("measures"), dict):
        raise HTTPException(422, "Le projet doit contenir des mensurations et des réglages.")
    print_options(data["settings"])
    if data.get("profile") not in ("femme","homme","enfant"):
        raise HTTPException(422, "Choisis une base de mannequin.")
    if selected_garment(data) == "custom":
        mounts = data["settings"].get("customMounts", {})
        if not isinstance(mounts, dict) or len(mounts) > 24:
            raise ValueError("Le positionnement 3D doit être indiqué par pièce.")
        for mount in mounts.values():
            if not isinstance(mount, dict) or mount.get("face", "front") not in ("front", "back", "left", "right"):
                raise ValueError("Choisissez une face pour placer la pièce.")
            zone = mount.get("zone", "torso")
            if zone not in ("torso", "leftArm", "rightArm", "leftLeg", "rightLeg"):
                raise ValueError("Choisissez le buste, un bras ou une jambe pour placer la pièce.")
            levels = ("waist", "hip", "crotch", "knee", "ankle") if zone in ("leftLeg", "rightLeg") else ("shoulder", "chest", "waist", "hip")
            if mount.get("level", levels[0]) not in levels:
                raise ValueError("Choisissez une hauteur de départ sur la zone du mannequin.")
            for key, lo, hi in (("x", -150, 150), ("y", -150, 150), ("ease", 0, 30), ("rotation", -180, 180)):
                value = mount.get(key, 0)
                if type(value) not in (float, int) or not lo <= value <= hi:
                    raise ValueError("Les cotes de positionnement de la pièce sont hors limites.")
            reference = mount.get("flatAt")
            depth = mount.get("surfaceDepth")
            if depth is not None and (type(depth) not in (int,float) or not -60<=depth<=60):
                raise ValueError("Le décalage entre le patron et la surface du mannequin est hors limites.")
            if reference is not None:
                if not isinstance(reference,dict) or set(reference)!={"x","y","ease"}:
                    raise ValueError("Le repère du placement à plat est incomplet.")
                for key,low,high in (("x",-150,150),("y",-150,150),("ease",0,30)):
                    if type(reference[key]) not in (int,float) or not low<=reference[key]<=high:
                        raise ValueError("Le repère du placement à plat est hors limites.")
    for key, (low, high, label) in OPTIONAL.items():
        if key in data["measures"]:
            _number(data["measures"], key, None, low, high, label.capitalize(),
                    unit="°" if key == "shoulderSlope" else "cm")
    if "clothPhysics" in data["settings"]:
        cloth_physics(data["settings"])
    validate_fabric(data["settings"], database)
    name = data.get("name")
    if not isinstance(name, str) or not name.strip() or len(name) > 100:
        raise HTTPException(422, "Le nom du projet doit comporter entre 1 et 100 caractères.")
    return data

@app.exception_handler(ValueError)
async def invalid(_request, error):
    return JSONResponse({"detail": str(error)}, 422)

@app.get("/api/projects")
def list_projects():
    with database() as db:
        return [record(row) for row in db.execute("SELECT * FROM projects ORDER BY updated DESC")]

def project_to_save(data):
    project = project_data(data)
    validate_fittings(project.get("fittings", []))
    if (project.get("garment") == "custom" or project["settings"].get("shapeEdits") or
            {"seamMatches", "sleeveCapEase", "motifMatches"}.intersection(project["settings"])):
        pattern(project)
    return project

@app.post("/api/projects", status_code=201)
def create(data: dict):
    project = project_to_save(data)
    with database() as db:
        return find(db, insert(db, project))

@app.put("/api/projects/{identity}")
def save(identity: str, data: dict):
    project = project_to_save(data.get("project"))
    with database() as db:
        result = db.execute("UPDATE projects SET data=?, revision=revision+1, updated=? WHERE id=? AND revision=?",
                            (json.dumps(project, ensure_ascii=False, allow_nan=False), timestamp(), identity, data.get("revision")))
        if not result.rowcount:
            find(db, identity)
            raise HTTPException(409, "Une autre fenêtre a modifié ce projet. Enregistre une copie pour conserver tes retouches.")
        return find(db, identity)

@app.delete("/api/projects/{identity}")
def remove(identity: str, revision: int):
    with database() as db:
        if not db.execute("DELETE FROM projects WHERE id=? AND revision=?", (identity,revision)).rowcount:
            find(db, identity)
            raise HTTPException(409, "Le projet a changé. Rouvre la liste avant de le supprimer.")
    return Response(status_code=204)

@app.post("/api/pattern")
def draft(data: dict):
    result = pattern(project_data(data))
    for piece in result["pieces"]:
        for mark in piece["marks"]:
            caption = printed_mark_label(mark)
            if caption != mark["label"]:
                mark["printLabel"] = caption
    return result

def render_pattern_pdf(project, db=None, *, piece_ids=None):
    settings = project["settings"]
    if settings.get("printFabric") is not True:
        return export_pdf(project, piece_ids=piece_ids)
    ids = sorted({f["sampleId"] for f in fabric_specs(settings) if f.get("kind") == "photo"})
    if not ids:
        return export_pdf(project, piece_ids=piece_ids)
    query = f"SELECT id, jpeg FROM fabric_samples WHERE id IN ({','.join('?' for _ in ids)})"
    if db is None:
        with database() as connection:
            rows = connection.execute(query, ids).fetchall()
    else:
        rows = db.execute(query, ids).fetchall()
    return export_pdf(project, piece_ids=piece_ids, jpeg={row["id"]: row["jpeg"] for row in rows})


@app.post("/api/export")
def export(data: dict):
    project = project_data(data)
    fmt = project["settings"].get("printFormat", "A4")
    return Response(render_pattern_pdf(project), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="patron-lisiere-{fmt}.pdf"'})

@app.post("/api/guide")
def read_sewing_guide(data: dict):
    project = project_data(data)
    return sewing_guide(project, pattern(project))

@app.post("/api/guide/pdf")
def download_sewing_guide(data: dict):
    return Response(export_guide_pdf(project_data(data)), media_type="application/pdf",
                    headers={"Content-Disposition": 'attachment; filename="notice-couture-A4.pdf"'})


EXPORT_FIELDS = """id, project_id, revision, pattern_revision, name, created, pdf_edition,
    CASE WHEN pdf_edition >= 7 AND json_extract(project_data, '$.settings.printFormat') = 'planche' THEN 'planche'
         WHEN pdf_edition >= 6 AND json_extract(project_data, '$.settings.printFormat') = 'A0' THEN 'A0'
         ELSE 'A4' END AS print_format"""


def export_record(row):
    return {
        "id": row["id"], "projectId": row["project_id"], "revision": row["revision"],
        "patternRevision": row["pattern_revision"], "name": row["name"], "created": row["created"],
        "hasSewingGuide": row["pdf_edition"] >= 2 and row["print_format"] != "planche", "printFormat": row["print_format"],
        "url": f"/api/projects/{row['project_id']}/exports/{row['id']}",
    }


@app.post("/api/projects/{identity}/export")
def freeze_export(identity: str, data: dict):
    revision = data.get("revision")
    if type(revision) is not int or not 1 <= revision < 2**63:
        raise HTTPException(422, "Indique la révision enregistrée que tu souhaites valider.")
    with database() as db:
        # Serialize the check and creation. A concurrent edit either precedes
        # approval (conflict), or starts after this exact revision is frozen.
        db.execute("BEGIN IMMEDIATE")
        saved = find(db, identity)
        if saved["revision"] != revision:
            # An old approval request can only return an already frozen file.
            previous = db.execute(
                f"SELECT {EXPORT_FIELDS} FROM exports WHERE project_id=? AND revision=? ORDER BY created DESC LIMIT 1",
                (identity, revision),
            ).fetchone()
            if previous:
                return export_record(previous)
            raise HTTPException(409, "Le projet a changé. Vérifie la dernière version avant de la valider.")
        project = saved["project"]
        pattern_revision = pattern(project)["revision"]
        existing = db.execute(
            f"SELECT {EXPORT_FIELDS} FROM exports WHERE project_id=? AND revision=? AND pattern_revision=? AND pdf_edition=?",
            (identity, revision, pattern_revision, PDF_EDITION),
        ).fetchone()
        if existing:
            return export_record(existing)
        pdf = render_pattern_pdf(project, db)
        snapshot_id = uuid4().hex
        db.execute(
            """INSERT INTO exports
               (id, project_id, revision, pattern_revision, name, created, project_data, pdf, pdf_edition)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (snapshot_id, identity, revision, pattern_revision, project["name"], timestamp(),
             json.dumps(project, ensure_ascii=False, allow_nan=False), pdf, PDF_EDITION),
        )
        row = db.execute(f"SELECT {EXPORT_FIELDS} FROM exports WHERE id=?", (snapshot_id,)).fetchone()
        return export_record(row)


@app.get("/api/projects/{identity}/exports")
def list_exports(identity: str):
    with database() as db:
        find(db, identity)
        rows = db.execute(f"SELECT {EXPORT_FIELDS} FROM exports WHERE project_id=? ORDER BY revision DESC, created DESC",
                          (identity,))
        return [export_record(row) for row in rows]


@app.get("/api/projects/{identity}/exports/{snapshot_id}")
def download_export(identity: str, snapshot_id: str):
    with database() as db:
        row = db.execute(f"SELECT {EXPORT_FIELDS}, pdf FROM exports WHERE project_id=? AND id=?",
                         (identity, snapshot_id)).fetchone()
        if row is None:
            raise HTTPException(404, "Ce dossier de coupe est introuvable.")
        return Response(row["pdf"], media_type="application/pdf", headers={
            "Content-Disposition": f'attachment; filename="patron-lisiere-r{row["revision"]}-{row["print_format"]}.pdf"'
        })

@app.post("/api/drape")
def simulate(data: dict):
    project = project_data(data)
    pattern(project)
    return request_drape(project)

@app.post("/api/drape/status")
def simulation_status(data: dict):
    return drape_status(project_data(data))

app.include_router(library_router(database, project_data))
app.include_router(fitting_router(project_data, render_pattern_pdf))

if (ROOT / "dist").is_dir():
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="atelier")
