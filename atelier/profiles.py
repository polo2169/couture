"""Versioned family measurement cards, independent of garment projects."""
from __future__ import annotations

from contextlib import contextmanager
from datetime import date, datetime, timezone
import json
import math
import os
from pathlib import Path
import sqlite3
from uuid import uuid4

from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/api/profiles")
ROOT = Path(__file__).resolve().parents[1]
LIMITS = {"height": (60, 230), "waist": (34, 200), "hip": (36, 220), "hipDepth": (7, 45)}
LABELS = {"height": "stature", "waist": "tour de taille", "hip": "tour de bassin", "hipDepth": "hauteur de bassin"}


OPTIONAL = {
    "biceps": (12, 68, "tour de bras"), "hpsToBust": (10, 55, "base du cou à la poitrine"),
    "hpsToWaistBack": (20, 75, "base du cou à la taille dos"), "waistToArmpit": (6, 45, "taille à l’aisselle"),
    "shoulderToElbow": (12, 55, "épaule au coude"), "shoulderSlope": (1, 35, "pente d’épaule"),
    "highHip": (35, 210, "petites hanches"), "waistToHighHip": (5, 28, "taille aux petites hanches"),
    "wrist": (8, 38, "tour de poignet"),
    "chest": (42, 210, "tour de poitrine"), "neck": (22, 65, "tour de cou"),
    "shoulder": (20, 75, "carrure"), "armLength": (18, 95, "longueur du bras"),
    "inseam": (15, 120, "entrejambe"), "rise": (12, 48, "montant"), "thigh": (20, 125, "tour de cuisse"),
}

@contextmanager
def _connection(write=False):
    directory = Path(os.environ.get("LISIERE_DATA", ROOT / ".atelier-data"))
    directory.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(directory / "projets.sqlite", timeout=8)
    db.row_factory = sqlite3.Row
    try:
        db.execute("PRAGMA foreign_keys=ON")
        with db:
            db.execute("""CREATE TABLE IF NOT EXISTS measurement_cards(
                id TEXT PRIMARY KEY, alias TEXT NOT NULL, version INTEGER NOT NULL, updated TEXT NOT NULL)""")
            db.execute("""CREATE TABLE IF NOT EXISTS measurement_history(
                card_id TEXT NOT NULL REFERENCES measurement_cards(id) ON DELETE CASCADE,
                revision INTEGER NOT NULL, measured_on TEXT NOT NULL, recorded TEXT NOT NULL,
                profile TEXT NOT NULL, measures TEXT NOT NULL, PRIMARY KEY(card_id, revision))""")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        with db:
            yield db
    finally:
        db.close()


def _alias(data):
    value = data.get("alias")
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > 80:
        raise HTTPException(422, "Le prénom ou pseudonyme doit contenir de 1 à 80 caractères.")
    return value.strip()


def _measure(data):
    kind = data.get("profile")
    if kind not in ("femme", "homme", "enfant"):
        raise HTTPException(422, "Choisissez une base de mannequin.")
    on = data.get("measuredOn")
    try:
        day = date.fromisoformat(on)
    except (TypeError, ValueError):
        raise HTTPException(422, "Indiquez la date de prise des mesures au format AAAA-MM-JJ.") from None
    if day.isoformat() != on:
        raise HTTPException(422, "La date doit être au format AAAA-MM-JJ.")
    measures = data.get("measures")
    if not isinstance(measures, dict):
        raise HTTPException(422, "Les quatre mensurations sont requises.")
    out = {}
    ranges = {k: (*bounds, LABELS[k]) for k, bounds in LIMITS.items()}
    ranges.update({k: v for k, v in OPTIONAL.items() if k in measures})
    for key, (lo, hi, label) in ranges.items():
        n = measures.get(key)
        if isinstance(n, bool) or not isinstance(n, (int, float)) or not math.isfinite(n) or not lo <= n <= hi:
            unit = "°" if key == "shoulderSlope" else " cm"
            raise HTTPException(422, f"Vérifiez la mesure « {label} » ({lo}{unit} à {hi}{unit}).")
        out[key] = n
    return kind, on, json.dumps(out, allow_nan=False)


def _time():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def _head(db, identity):
    row = db.execute("SELECT * FROM measurement_cards WHERE id=?", (identity,)).fetchone()
    if row is None:
        raise HTTPException(404, "Cette fiche de mensurations est introuvable.")
    return dict(row)


def _view(db, identity):
    info = _head(db, identity)
    rows = db.execute("""SELECT revision, measured_on, recorded, profile, measures
                         FROM measurement_history WHERE card_id=? ORDER BY revision DESC""", (identity,))
    info["history"] = [{"revision": r["revision"], "measuredOn": r["measured_on"], "recorded": r["recorded"],
                        "profile": r["profile"], "measures": json.loads(r["measures"])} for r in rows]
    return info


def _verify(db, identity, expected):
    card = _head(db, identity)
    if isinstance(expected, bool) or not isinstance(expected, int) or card["version"] != expected:
        raise HTTPException(409, "La fiche a changé sur un autre appareil. Actualisez-la puis réessayez.")
    return card


def _insert_measure(db, identity, revision, stamp, snapshot):
    kind, when, encoded = snapshot
    db.execute("INSERT INTO measurement_history VALUES (?,?,?,?,?,?)",
               (identity, revision, when, stamp, kind, encoded))


@router.get("")
def all_profiles():
    with _connection() as db:
        cards = db.execute("""SELECT c.id,c.alias,c.version,c.updated,h.profile,h.measured_on AS measuredOn,
                              h.revision AS latestRevision FROM measurement_cards c JOIN measurement_history h
                              ON h.card_id=c.id AND h.revision=(SELECT MAX(m.revision) FROM measurement_history m
                              WHERE m.card_id=c.id) ORDER BY c.alias COLLATE NOCASE,c.id""")
        return [dict(row) for row in cards]


@router.get("/{identity}")
def get_profile(identity: str):
    with _connection() as db:
        return _view(db, identity)


@router.post("", status_code=201)
def create_profile(data: dict):
    name, snapshot = _alias(data), _measure(data)
    identity, stamp = uuid4().hex, _time()
    with _connection(write=True) as db:
        db.execute("INSERT INTO measurement_cards VALUES (?,?,?,?)", (identity, name, 1, stamp))
        _insert_measure(db, identity, 1, stamp, snapshot)
        return _view(db, identity)


@router.put("/{identity}")
def rename_profile(identity: str, data: dict):
    name = _alias(data)
    with _connection(write=True) as db:
        card = _verify(db, identity, data.get("version"))
        db.execute("UPDATE measurement_cards SET alias=?,version=?,updated=? WHERE id=?",
                   (name, card["version"] + 1, _time(), identity))
        return _view(db, identity)


@router.post("/{identity}/measurements", status_code=201)
def append_measurement(identity: str, data: dict):
    snapshot = _measure(data)
    with _connection(write=True) as db:
        card = _verify(db, identity, data.get("version"))
        rev = db.execute("SELECT MAX(revision) FROM measurement_history WHERE card_id=?", (identity,)).fetchone()[0] + 1
        stamp = _time()
        _insert_measure(db, identity, rev, stamp, snapshot)
        db.execute("UPDATE measurement_cards SET version=?,updated=? WHERE id=?", (card["version"] + 1, stamp, identity))
        return _view(db, identity)


@router.delete("/{identity}", status_code=204)
def delete_profile(identity: str, version: int):
    with _connection(write=True) as db:
        _verify(db, identity, version)
        db.execute("DELETE FROM measurement_cards WHERE id=?", (identity,))
