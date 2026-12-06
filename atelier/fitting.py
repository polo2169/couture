"""Portable fitting records with metric outlines and fingerprints of printed templates."""
import base64
import binascii
import hashlib
import json
import math
import uuid
import zlib
from datetime import datetime, timezone

from fastapi import APIRouter, Response

from .custom_pattern import require_finished_drawing
from .fabric_zones import cutting_labels, fabric_for_piece, piece_cuts
from .motif_match_pdf import paper_matches
from .pattern import _distance_sq, _inside, pattern
from .pdf_export import _paper_copies, print_options

MAX_FITTINGS = 12
MAX_NOTES = 80
MAX_JOURNAL_BYTES = 175_000
MAX_SNAPSHOT_BYTES = 550_000


def _json(value):
    return json.dumps(value, separators=(",", ":"), sort_keys=True, ensure_ascii=False, allow_nan=False).encode()


def _hash(value):
    return hashlib.sha256(_json(value)).hexdigest()[:20]


def _text(value, limit):
    return isinstance(value, str) and 0 < len(value.strip()) <= len(value) <= limit


def _metric(value, limit):
    return type(value) in (int, float) and abs(value) <= limit and math.isfinite(value)


def _outline(points):
    # Display precision is 0.1 mm. The independent fingerprints use the full master.
    return [[round(x, 2), round(y, 2)] for x, y in points]


def _templates(project):
    draft = pattern(project)
    if draft["garment"] == "custom":
        require_finished_drawing(draft)
    labels = cutting_labels(draft)
    settings = project.get("settings", {})
    fmt, print_layers = print_options(settings)
    sheets = {}
    for p in draft["pieces"]:
        cuts = piece_cuts(p)
        fabrics = []
        if settings.get("printFabric") is True:
            for cut in cuts:
                role = cut["material"]
                spec, colour = fabric_for_piece(project, p["id"], role)
                if spec or settings.get("pieceFabrics") or settings.get("materialFabrics") or (role == "fabric" and settings.get("color")):
                    repeat = []
                    if spec.get("kind") in ("stripe", "gingham", "photo"):
                        repeat = [spec["kind"], spec.get("sampleId"), spec.get("widthCm", 8), spec.get("angle", 0)]
                    fabrics.append([role, colour, repeat])
        marks = [line for m in p["marks"] for line in
                 ([g["points"] for g in m["guides"]] if m.get("guides") else [m["points"]])]
        motif_marks = []
        backgrounds = []
        for layers in _paper_copies(project, p):
            roles = [layer["material"] for layer in layers]
            spec, _ = fabric_for_piece(project, p["id"], roles[0])
            has_printed_repeat = settings.get("printFabric") is True and spec.get("kind") in ("stripe", "gingham", "photo")
            # A unit repeat records the print transform without creating PDF image forms.
            textile = {"form": True, "repeatCount": 1} if has_printed_repeat else None
            guides, background = paper_matches(draft, p, roles, textile)
            motif_marks.extend(guides)
            backgrounds.append(background)
        marks.extend(m["points"] for m in motif_marks)
        sheet_info = [p["name"], p["cutInstruction"], cuts, fabrics, backgrounds,
                      [labels.get((p["id"], cut["material"])) for cut in cuts]]
        if fmt != "A4" or not all(print_layers.values()):
            sheet_info.extend([fmt, print_layers])
        sheets[p["id"]] = {
            "name": p["name"],
            "points": _outline(p["points"]), "seam": _outline(p["seam"]),
            "marks": [_outline(line) for line in [p["grain"], *marks]],
            "hashes": [_hash([p["points"], p["seam"]]), _hash([p["marks"], motif_marks, p["grain"], p["fold"]]),
                       _hash(sheet_info)],
        }
    return draft["revision"], sheets


def _pack(sheets):
    raw = _json(sheets)
    if len(raw) > MAX_SNAPSHOT_BYTES:
        raise ValueError("Ce tracé est trop volumineux pour une archive d’essayage.")
    return base64.b64encode(zlib.compress(raw)).decode("ascii")


def _valid_line(line, minimum=1):
    return (isinstance(line, list) and minimum <= len(line) <= 15000
            and all(isinstance(p, list) and len(p) == 2 and all(_metric(v, 10_000) for v in p) for p in line))


def _unpack(value):
    message = "L’archive d’essayage contient un tracé illisible."
    if not _text(value, MAX_JOURNAL_BYTES):
        raise ValueError(message)
    try:
        decoder = zlib.decompressobj()
        raw = decoder.decompress(base64.b64decode(value, validate=True), MAX_SNAPSHOT_BYTES + 1)
        if len(raw) > MAX_SNAPSHOT_BYTES or not decoder.eof or decoder.unused_data:
            raise ValueError(message)
        sheets = json.loads(raw)
    except (ValueError, RecursionError, zlib.error, binascii.Error) as exc:
        raise ValueError(message) from exc
    if not isinstance(sheets, dict) or not 1 <= len(sheets) <= 150:
        raise ValueError(message)
    for key, sheet in sheets.items():
        if not (_text(key, 150) and isinstance(sheet, dict) and _text(sheet.get("name"), 200)
                and _valid_line(sheet.get("points"), 3) and _valid_line(sheet.get("seam"), 3)
                and isinstance(sheet.get("hashes"), list) and len(sheet["hashes"]) == 3
                and all(_text(h, 20) for h in sheet["hashes"])
                and isinstance(sheet.get("marks"), list) and all(_valid_line(line) for line in sheet["marks"])):
            raise ValueError(message)
    return sheets


def validate_fittings(entries):
    if not isinstance(entries, list) or len(entries) > MAX_FITTINGS:
        raise ValueError(f"Un carnet peut contenir jusqu’à {MAX_FITTINGS} toiles.")
    if len(_json(entries)) > MAX_JOURNAL_BYTES:
        raise ValueError("Le carnet est plein. Sauvegardez le projet puis retirez une ancienne toile.")
    known = set()
    for entry in entries:
        if not (isinstance(entry, dict) and _text(entry.get("id"), 80) and entry["id"] not in known
                and _text(entry.get("name"), 80) and _text(entry.get("created"), 40)
                and _text(entry.get("revision"), 40) and isinstance(entry.get("notes"), list)
                and len(entry["notes"]) <= MAX_NOTES):
            raise ValueError("La toile ou sa liste de notes est invalide.")
        known.add(entry["id"])
        sheets = _unpack(entry.get("snapshot"))
        note_ids = set()
        for note in entry["notes"]:
            if not (isinstance(note, dict) and _text(note.get("id"), 80) and note["id"] not in note_ids
                    and _text(note.get("pieceId"), 150) and note["pieceId"] in sheets
                    and _text(note.get("text"), 1000)
                    and all(_metric(note.get(axis), 10_000) for axis in ("x", "y"))
                    and (note.get("cm") is None or _metric(note["cm"], 100))):
                raise ValueError("Vérifiez la pièce, le texte et la correction de la note d’essayage.")
            point = [note["x"], note["y"]]
            outline = sheets[note["pieceId"]]["points"]
            if not _inside(point, outline) and all(_distance_sq(point, a, b) > .02 ** 2
                    for a, b in zip(outline, outline[1:] + outline[:1])):
                raise ValueError("Placez la note sur le tracé de la toile.")
            note_ids.add(note["id"])


def capture(project, name):
    if not _text(name, 80):
        raise ValueError("Donnez un nom de 1 à 80 caractères à la toile.")
    entries = project.get("fittings", [])
    if not isinstance(entries, list) or len(entries) >= MAX_FITTINGS:
        raise ValueError(f"Un carnet peut contenir jusqu’à {MAX_FITTINGS} toiles.")
    revision, sheets = _templates(project)
    entry = dict(id=uuid.uuid4().hex, name=name.strip(), created=datetime.now(timezone.utc).isoformat(),
                 revision=revision, snapshot=_pack(sheets), notes=[])
    updated = [*entries, entry]
    validate_fittings(updated)
    if len(_json({**project, "fittings": updated})) > 239_000:
        raise ValueError("Sauvegardez le projet puis retirez une ancienne toile pour faire de la place.")
    return entry


def comparison(project, identity, against=None):
    entries = project.get("fittings", [])
    validate_fittings(entries)
    def archived(key):
        entry = next((e for e in entries if e["id"] == key), None)
        if not entry:
            raise ValueError("Sélectionnez une toile archivée pour la comparaison.")
        return entry["revision"], _unpack(entry["snapshot"])

    _, before = archived(identity)
    revision, after = archived(against) if against is not None else _templates(project)
    pieces = []
    for key in dict.fromkeys([*after, *before]):
        old, new = before.get(key), after.get(key)
        changes = []
        if new and old:
            changes = [name for i, name in enumerate(("contour", "repères", "coupe ou tissu"))
                       if old["hashes"][i] != new["hashes"][i]]
        status = "added" if not old else "removed" if not new else "changed" if changes else "same"
        pieces.append(dict(id=key, name=(new or old)["name"], status=status, changes=changes,
                           before=old, after=new))
    return dict(revision=revision, pieces=pieces)


def fitting_router(project_data, render_pdf):
    router = APIRouter(prefix="/api/fitting")

    @router.post("/capture")
    def archive(data: dict):
        return capture(project_data(data.get("project")), data.get("name"))

    @router.post("/compare")
    def compare(data: dict):
        return comparison(project_data(data.get("project")), data.get("fittingId"), data.get("againstId"))

    @router.post("/print")
    def changed_pdf(data: dict):
        project = project_data(data.get("project"))
        result = comparison(project, data.get("fittingId"))
        changed = [p["id"] for p in result["pieces"] if p["status"] in ("changed", "added")]
        if not changed:
            raise ValueError("Aucune pièce nouvelle ou modifiée à réimprimer.")
        fmt = project["settings"].get("printFormat", "A4")
        return Response(render_pdf(project, piece_ids=changed), media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="retouches-{fmt}.pdf"'})
    return router
