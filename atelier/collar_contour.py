"""Editable stations on a collar, measured in the paper tangent and normal."""
import math

STATIONS = (0, .25, .5, .75, 1)


def contour_offsets(finish):
    edits = finish.get("contourEdits", {})
    if not isinstance(edits, dict) or set(edits) - {"stand", "leaf"}:
        raise ValueError("Le tracé du col est invalide.")
    for role, points in edits.items():
        if not isinstance(points, list) or len(points) != len(STATIONS):
            raise ValueError("Chaque bord de col doit comporter cinq points de retouche.")
        for offset in points:
            if (not isinstance(offset, list) or len(offset) != 2 or
                any(type(v) not in (float, int) or not math.isfinite(v) or abs(v) > 25 for v in offset) or
                (role == "stand" and offset[0] != 0)):
                raise ValueError("Le déplacement d’un point de col est invalide (maximum 25 cm).")
    return edits


def displacement(edits, role, t):
    if role not in edits:
        return 0, 0
    scaled = (len(STATIONS) - 1) * t
    index = min(int(scaled), len(STATIONS) - 2)
    mix = scaled - index
    mix = mix * mix * (3 - 2 * mix)
    return tuple(a + (b-a)*mix for a, b in zip(edits[role][index], edits[role][index+1]))


def paper_controls(role, profile_at, stations):
    return {"role":role, "controls":[profile_at(t) for t in STATIONS], "stations":stations}
