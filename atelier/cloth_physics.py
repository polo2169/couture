"""Indicative woven-fabric profiles for the skirt solver."""
import json
from pathlib import Path

PROFILES = json.loads(Path(__file__).with_name("cloth_profiles.json").read_text())


def cloth_physics(settings):
    raw = settings.get("clothPhysics", {})
    if not isinstance(raw, dict):
        raise ValueError("Choisissez une matière pour le calcul du tombé.")
    preset = raw.get("preset", "cotton")
    if not isinstance(preset, str) or preset not in PROFILES:
        raise ValueError("Cette matière de simulation est inconnue.")
    result = {}
    for key, low, high, label in (("weight", 45, 600, "Le grammage en g/m²"),
                                  ("stretch", 0, 30, "L’extensibilité en %"),
                                  ("suppleness", 1, 5, "La souplesse")):
        value = raw.get(key, PROFILES[preset][key])
        if type(value) not in (int, float) or not low <= value <= high:
            raise ValueError(f"{label} doit être entre {low} et {high}.")
        result[key] = value
    return result
