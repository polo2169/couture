"""Reusable photographs of fabric swatches in the shared workshop."""
import base64
import binascii
import hashlib
import io
import json
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from PIL import Image, ImageOps, UnidentifiedImageError

KINDS = {"canvas": "Toile de coton", "denim": "Denim", "twill": "Sergé de coton", "satin": "Satin de doublure",
         "wool": "Drap de laine", "gingham": "Vichy", "stripe": "Popeline rayée"}
MAX_JPEG = 165_000
IMAGE_PREFIX = "data:image/jpeg;base64,"
IDENTIFIER = re.compile(r"[a-f0-9]{64}")
METADATA = "id, name, colour AS averageColor, width_cm AS widthCm"


def initialize_fabrics(db):
    db.execute("""CREATE TABLE IF NOT EXISTS fabric_samples(
        id TEXT PRIMARY KEY, name TEXT NOT NULL, colour TEXT NOT NULL,
        created TEXT NOT NULL, jpeg BLOB NOT NULL, width_cm REAL NOT NULL DEFAULT 10)""")


def fabric_label(project):
    fabric = project.get("settings", {}).get("fabric")
    if not isinstance(fabric, dict):
        return None
    return fabric.get("name") if fabric.get("kind") == "photo" else KINDS.get(fabric.get("kind"))


def fabric_specs(settings):
    if "fabric" in settings:
        yield settings["fabric"]
    for field in ("fabricZones", "materialFabrics", "pieceFabrics"):
        yield from settings.get(field, {}).values()


def validate_fabric(settings, database):
    from .motif_matches import validate_matches
    validate_matches(settings)
    from .fabric_zones import ZONES
    from .tailoring import FABRICS

    if not isinstance(settings.get("printFabric", False), bool):
        raise HTTPException(422, "Le choix d’impression du tissu doit être activé ou désactivé.")
    zones = settings.get("fabricZones", {})
    if not isinstance(zones, dict) or zones.keys() - ZONES.keys():
        raise HTTPException(422, "Vérifie les groupes de pièces associés aux tissus.")
    materials = settings.get("materialFabrics", {})
    if not isinstance(materials, dict) or materials.keys() - (FABRICS.keys() - {"fabric"}):
        raise HTTPException(422, "Vérifie les matières du patron associées aux tissus.")
    pieces = settings.get("pieceFabrics", {})
    if not isinstance(pieces, dict) or len(pieces) > 256:
        raise HTTPException(422, "Les affectations de tissu aux pièces sont illisibles.")
    for key in pieces:
        material, _, piece = key.partition("/")
        if material not in FABRICS or not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9-]{0,63}(?::(?:(?:left|right)-leg|[a-zA-Z][a-zA-Z0-9-]{0,48}-(?:pocket|shield|facing|collar|stand|cuff|lining)))?", piece):
            raise HTTPException(422, "Chaque tissu doit se rapporter à une pièce et à une matière du patron.")
    photos = {}
    for spec in fabric_specs(settings):
        _validate_spec(spec)
        if spec["kind"] == "photo":
            photos.setdefault(spec["sampleId"], []).append(spec)
    if photos:
        with database() as db:
            keys = ",".join("?" for _ in photos)
            rows = db.execute(f"SELECT {METADATA} FROM fabric_samples WHERE id IN ({keys})", tuple(photos)).fetchall()
        if len(rows) != len(photos):
            raise HTTPException(422, "Un échantillon est absent du nuancier. Importe sa photo ou sa sauvegarde complète.")
        for row in rows:
            for spec in photos[row["id"]]:
                spec.update(name=row["name"], averageColor=row["averageColor"])


def _validate_spec(spec):
    if not isinstance(spec, dict) or spec.get("kind") not in (*KINDS, "photo"):
        raise HTTPException(422, "Choisis un tissu du nuancier.")
    if "color" in spec and (not isinstance(spec["color"], str) or not re.fullmatch(r"#[a-fA-F0-9]{6}", spec["color"])):
        raise HTTPException(422, "Choisis une couleur de tissu valide.")
    for key, low, high in (("widthCm", 0.5, 80), ("angle", -180, 180)):
        n = spec.get(key, 10 if key == "widthCm" else 0)
        if isinstance(n, bool) or not isinstance(n, (float, int)) or not low <= n <= high:
            raise HTTPException(422, "Vérifie la largeur et le sens du motif.")
    if spec["kind"] == "photo":
        identity = spec.get("sampleId")
        if not isinstance(identity, str) or not IDENTIFIER.fullmatch(identity):
            raise HTTPException(422, "La référence de l’échantillon est invalide.")


def decode_sample(data):
    name, value = data.get("name"), data.get("image")
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 60:
        raise HTTPException(422, "Donne un nom au tissu (60 caractères maximum).")
    if not isinstance(value, str) or not value.startswith(IMAGE_PREFIX) or len(value) > MAX_JPEG * 4 // 3 + 30:
        raise HTTPException(422, "Choisis un échantillon JPEG de moins de 165 ko.")
    try:
        raw = base64.b64decode(value[len(IMAGE_PREFIX):], validate=True)
        with Image.open(io.BytesIO(raw), formats=["JPEG"]) as source:
            if source.width != source.height or not 32 <= source.width <= 768 or len(raw) > MAX_JPEG:
                raise ValueError
            image = ImageOps.exif_transpose(source).convert("RGB")
    except (ValueError, OSError, UnidentifiedImageError, binascii.Error, Image.DecompressionBombError):
        raise HTTPException(422, "La photo doit être un carré JPEG lisible de 32 à 768 pixels de côté.") from None
    image.info.clear()
    rgb = image.resize((1, 1), Image.Resampling.BOX).getpixel((0, 0))
    stream = io.BytesIO()
    # Rebuild the image to discard EXIF (including GPS) and any attached payload.
    image.save(stream, "JPEG", quality=84, optimize=True)
    if stream.tell() > MAX_JPEG:
        stream = io.BytesIO()
        image.thumbnail((512, 512), Image.Resampling.LANCZOS)
        image.save(stream, "JPEG", quality=77, optimize=True)
    jpeg = stream.getvalue()
    width = data.get("widthCm", 10)
    if isinstance(width, bool) or not isinstance(width, (int, float)) or not .5 <= width <= 80:
        raise HTTPException(422, "La largeur du carré doit être comprise entre 0,5 et 80 cm.")
    return name.strip(), raw, jpeg, "#%02x%02x%02x" % rgb, width


async def sample_body(request: Request):
    # Content-Length is optional for chunked uploads. Bound the stream before decoding JSON.
    payload = bytearray()
    async for chunk in request.stream():
        if len(payload) + len(chunk) > 250_000:
            raise HTTPException(413, "L’échantillon est trop volumineux.")
        payload.extend(chunk)
    try:
        data = json.loads(payload)
    except (ValueError, UnicodeError, RecursionError):
        raise HTTPException(422, "Le fichier de tissu est illisible.") from None
    if not isinstance(data, dict):
        raise HTTPException(422, "L’échantillon doit contenir une image et un nom.")
    return data


def fabric_router(database):
    router = APIRouter(prefix="/api/fabrics")

    @router.get("")
    def list_samples():
        with database() as db:
            return [dict(row) for row in db.execute(f"SELECT {METADATA} FROM fabric_samples ORDER BY name COLLATE NOCASE, id")]

    @router.post("", status_code=201)
    def store_sample(data: dict = Depends(sample_body)):
        name, raw, jpeg, colour, width = decode_sample(data)
        raw_id = hashlib.sha256(raw).hexdigest()
        identity = hashlib.sha256(jpeg).hexdigest()
        with database() as db:
            existing = db.execute(f"SELECT {METADATA} FROM fabric_samples WHERE id IN (?,?) LIMIT 1",
                                  (raw_id, identity)).fetchone()
            if existing:
                return dict(existing)
            db.execute("INSERT OR IGNORE INTO fabric_samples VALUES(?,?,?,?,?,?)",
                       (identity, name, colour, datetime.now(timezone.utc).isoformat(), jpeg, width))
            return dict(db.execute(f"SELECT {METADATA} FROM fabric_samples WHERE id=?", (identity,)).fetchone())

    @router.get("/{identity}.jpg")
    def image(identity: str):
        if not IDENTIFIER.fullmatch(identity):
            raise HTTPException(404)
        with database() as db:
            row = db.execute("SELECT jpeg FROM fabric_samples WHERE id=?", (identity,)).fetchone()
        if not row:
            raise HTTPException(404, "Échantillon introuvable.")
        return Response(row["jpeg"], media_type="image/jpeg", headers={"Cache-Control": "public, max-age=31536000, immutable"})

    return router
