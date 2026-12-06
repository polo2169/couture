"""Make a drawing from the project's actual paper and keep reusable pieces in the workshop."""
from copy import deepcopy
import json
from uuid import uuid4

from fastapi import APIRouter, HTTPException

from .custom_pattern import custom_pattern
from .drawing_development import develop_piece
from .drawing_template import reference
from .fabric_zones import fabric_for_piece, piece_cuts
from .pattern import pattern


def initialize_library(db):
    db.execute("""CREATE TABLE IF NOT EXISTS drawing_library (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL)""")


def _template(project, piece):
    pid = piece["id"]
    existing = next((p for p in project["settings"].get("customPieces", []) if p["id"] == pid), None)
    if project.get("garment") == "custom" and existing:
        raw = deepcopy(existing)
        raw.pop("nativeLiningFor",None)
        for finish in raw.get("finishes", []):
            finish.pop("target", None)
            finish.pop("backNeck", None)
            finish.pop("closed", None)
        if "paper" not in raw:
            raw.setdefault("allowance", project["settings"].get("allowance", 1))
    else:
        paper = reference(piece)
        raw = {"id": pid.replace(":", "-"), "name": piece["name"], "closed": True,
               "quantity": piece["quantity"], "vertices": deepcopy(paper["vertices"]), "paper": paper}
    fabrics = {}
    for cut in piece_cuts(piece):
        role = cut["material"]
        spec, colour = fabric_for_piece(project, pid, role)
        if spec:
            fabrics[role] = {**spec, "color": colour}
        elif role == "fabric":
            kind = {"five-pocket-jeans": "denim", "chinos":"twill", "dress-trousers":"wool"}.get(
                project.get("patternId"), "wool" if project.get("garment") in ("jacket","waistcoat") else "canvas")
            fabrics[role] = {"kind":kind, "color":colour}
    garment = project.get("garment", "skirt")
    level = "waist" if garment in ("skirt","trousers") or "skirt" in pid else "shoulder"
    initial = {"face":"back" if "back" in pid.lower() else "front", "level":level, "x":0, "y":0, "ease":1}
    if garment == "trousers" and pid in ("front", "back"):
        initial["zone"] = "leftLeg" if pid == "front" else "rightLeg"
    if garment in ("shirt", "jacket") and pid in ("sleeve", "topsleeve", "undersleeve"):
        initial.update(zone="leftArm", face="right" if pid == "undersleeve" else "left")
    mount = project["settings"].get("customMounts", {}).get(pid, initial)
    item = {"piece":raw, "fabrics":fabrics, "mount":mount}
    if existing:
        details = []
        for key,spec in project["settings"].get("pieceFabrics",{}).items():
            role, _, cut = key.partition("/")
            if cut.startswith(pid+":"):
                details.append({"material":role,"suffix":cut[len(pid):],"spec":spec})
        if details:
            item["finishFabrics"] = details
        if any(f.get("type")=="lining" for f in raw.get("finishes",[])):
            spec, colour = fabric_for_piece(project,pid,"lining")
            if spec:
                fabrics["lining"] = {**spec,"color":colour}
    return item


def make_drawing(project):
    if project.get("garment") == "custom":
        raise ValueError("Ce projet est déjà un dessin libre.")
    draft = pattern(project)
    s = project["settings"]
    settings = {k: deepcopy(s[k]) for k in ("allowance", "fabricWidth", "reserve", "fabric", "color",
                                            "printFabric", "printFormat", "printLayers", "materialFabrics", "clothPhysics") if k in s}
    settings.update(studio=True, fabricFold=draft["layout"]["fabricFold"], customPieces=[], customSeams=[],
                    customMounts={}, pieceFabrics={})
    for piece in draft["pieces"]:
        item = _template(project, piece)
        raw = item["piece"]
        settings["customPieces"].append(raw)
        settings["customMounts"][raw["id"]] = item["mount"]
        for role,spec in item["fabrics"].items():
            settings["pieceFabrics"][f"{role}/{raw['id']}"] = spec
    copy = {"name":project["name"][:82]+" · dessin", "profile":project["profile"], "measures":deepcopy(project["measures"]),
            "garment":"custom", "patternId":"custom", "settings":settings}
    for key in ("measurementReference", "profileMeasures", "profileLengths", "fittings"):
        if key in project:
            copy[key] = deepcopy(project[key])
    if "motifMatches" in s:
        settings["motifMatches"] = deepcopy(s["motifMatches"])
        for record in settings["motifMatches"].values():
            for pair in record["pairs"]:
                for key in ("reference", "target"):
                    piece_id, separator, instance = pair[key]["id"].rpartition(":")
                    pair[key]["id"] = piece_id.replace(":", "-") + separator + instance
    verified = custom_pattern(copy)
    if s.get("placement") or s.get("materialPlacements"):
        # A fabric zone can acquire a different bolt name on the native drawing.
        # The layout signature identifies the same set of cuts at the same width.
        moves = {**s.get("materialPlacements", {}), "fabric": s.get("placement")}
        for row in [{"material": "fabric", "layout": verified["layout"]}, *verified.get("materialLayouts", [])]:
            material = row["material"]
            matching = {k: v for k, v in moves.items() if v and v.get("base") == row["layout"]["signature"]}
            move = matching.get(material)
            if not move and len(matching) == 1 and material.startswith("bolt-"):
                move = next((v for k, v in matching.items() if k.startswith("cloth-")), None)
            if move and material == "fabric":
                settings["placement"] = deepcopy(move)
            elif move:
                settings.setdefault("materialPlacements", {})[material] = deepcopy(move)
    for result in verified["pieces"]:
        if source_id := result.get("liningFor"):
            next(p for p in settings["customPieces"] if p["id"]==result["id"])["nativeLiningFor"] = source_id
    return copy


def library_router(database, project_data):
    router = APIRouter(prefix="/api")
    @router.post("/drawing/from-pattern")
    def derive(data: dict):
        return make_drawing(project_data(data))

    @router.post("/drawing/develop-piece")
    def develop(data: dict):
        return develop_piece(project_data(data.get("project")), data.get("pieceId"), data.get("hand"))

    @router.get("/drawing/library")
    def listing():
        with database() as db:
            return [dict(row) for row in db.execute("SELECT id,name FROM drawing_library ORDER BY name,id")]

    @router.post("/drawing/library", status_code=201)
    def store(data: dict):
        project = project_data(data.get("project"))
        piece = next((p for p in pattern(project)["pieces"] if p["id"] == data.get("pieceId")), None)
        if piece is None:
            raise ValueError("Choisissez une pièce fermée du patron.")
        item = _template(project, piece)
        item["preview"] = {"cut":piece["points"], "seam":piece["seam"]}
        name = data.get("name", piece["name"])
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 64 or not name.strip().isprintable():
            raise ValueError("Donnez un nom de 1 à 64 caractères à la pièce.")
        item["piece"]["name"] = name.strip()
        identity = uuid4().hex
        with database() as db:
            db.execute("INSERT INTO drawing_library VALUES (?,?,?)", (identity, name.strip(), json.dumps(item)))
        return {"id":identity,"name":name.strip()}

    @router.get("/drawing/library/{identity}")
    def fetch(identity: str):
        with database() as db:
            row = db.execute("SELECT data FROM drawing_library WHERE id=?", (identity,)).fetchone()
        if row is None:
            raise HTTPException(404, "La pièce est introuvable.")
        item = json.loads(row["data"])
        item["piece"]["id"] = "piece-"+uuid4().hex
        # A reusable pattern gets a fresh place on the receiving drawing sheet.
        item["piece"].pop("sheetOrigin", None)
        return item
    return router
