"""Phase-align marked points of physical cuts on a repeating, possibly rotated cloth."""

import hashlib
import json
import re
from itertools import pairwise
from math import ceil, cos, floor, inf, isfinite, radians, sin

EPS = 1e-6


def _number(value, low, high):
    return type(value) in (float, int) and low <= value <= high


def _ordered(pairs):
    pending = list(enumerate(pairs, 1))
    targets = {pair["target"]["id"] for pair in pairs}
    if len(targets) != len(pairs):
        raise ValueError("Chaque exemplaire à placer doit avoir une seule référence de motif.")
    order = []
    while pending:
        ready = [(i, p) for i, p in pending if p["reference"]["id"] not in targets]
        if not ready:
            raise ValueError("Un raccord ne peut pas dépendre de lui-même. Choisissez une autre référence.")
        for row in ready:
            targets.remove(row[1]["target"]["id"])
            pending.remove(row)
        order.extend(ready)
    return order


def validate_matches(settings):
    records = settings.get("motifMatches", {})
    if not isinstance(records, dict) or len(records) > 64:
        raise ValueError("Les raccords de tissu sont illisibles.")
    for key, record in records.items():
        if not re.fullmatch(r"(?:motif-[a-f0-9]{16}|photo-[a-f0-9]{64})", key) or not isinstance(
            record, dict
        ):
            raise ValueError("La référence du tissu à raccorder est invalide.")
        if record.get("axes") not in ("x", "y", "both") or not all(
            _number(record.get(k), 0.5, 80) for k in ("repeatX", "repeatY")
        ):
            raise ValueError("Mesurez les deux rapports du motif entre 0,5 et 80 cm.")
        pairs = record.get("pairs")
        if not isinstance(pairs, list) or len(pairs) > 24:
            raise ValueError("Chaque tissu accepte jusqu’à 24 raccords.")
        for pair in pairs:
            if (
                not isinstance(pair, dict)
                or not isinstance(pair.get("folded"), bool)
                or pair.get("feature") not in (None, "pocket-mouth")
            ):
                raise ValueError("Le mode de coupe du raccord est illisible.")
            for field in ("reference", "target"):
                point = pair.get(field)
                if (
                    not isinstance(point, dict)
                    or not isinstance(point.get("id"), str)
                    or not 1 <= len(point["id"]) <= 160
                    or not all(_number(point.get(k), 0, 1) for k in ("u", "v"))
                ):
                    raise ValueError("Un point de raccord doit appartenir à un exemplaire du patron.")
        _ordered(pairs)
    return records


def _interval(lo, hi, origin, step):
    if abs(step) < 1e-10:
        return (-inf, inf) if lo - EPS <= origin <= hi + EPS else (1, 0)
    a, b = (lo - origin) / step, (hi - origin) / step
    return min(a, b), max(a, b)


def _fit(origin, item, layout, obstacles, motif):
    """Search free rectangles for lattice points. Preserve the fold and 1 cm clearance."""
    xmax = 0 if item["onFold"] else max(0, layout["workingWidthCm"] - item["width"])
    gap, w, h = layout["spacingCm"], item["width"], item["height"]
    other_end = max((p["y"] + p["height"] for p in obstacles), default=0)
    bounds = [
        (p["x"] - w - gap, p["x"] + p["width"] + gap, p["y"] - h - gap, p["y"] + p["height"] + gap)
        for p in obstacles
    ]
    breaks = sorted({0, xmax, *(x for rect in bounds for x in rect[:2] if 0 < x < xmax)})
    direction = radians(motif["angle"])
    u = (cos(direction), sin(direction))
    v = (-u[1], u[0])
    a, b = motif["repeatX"], motif["repeatY"]
    if motif["axes"] == "y":
        a, b, u, v = b, a, v, u
    discrete = motif["axes"] == "both"
    # With one aligned repeat the second coordinate is continuous.
    if not discrete:
        b = 1
    best = None
    oldx, oldy = item["x"], item["y"]

    def inspect(left, right, low, high):
        nonlocal best
        if best:
            high = min(high, max(other_end, best[0]) - h + EPS)
        if low > high + EPS:
            return
        projections = [
            ((x - origin[0]) * u[0] + (y - origin[1]) * u[1]) / a for x in (left, right) for y in (low, high)
        ]
        for n in range(ceil(min(projections) - EPS), floor(max(projections) + EPS) + 1):
            ox = origin[0] + n * a * u[0]
            oy = origin[1] + n * a * u[1]
            sx, sy = v[0] * b, v[1] * b
            ax, bx = _interval(left, right, ox, sx)
            ay, by = _interval(low, high, oy, sy)
            start, end = max(ax, ay), min(bx, by)
            if discrete:
                start, end = (
                    ceil(start - EPS) if isfinite(start) else start,
                    floor(end + EPS) if isfinite(end) else end,
                )
            if start > end + EPS:
                continue
            candidates = [start, end]
            for bound, offset, step in [(oldx, ox, sx), (oldy, oy, sy), (other_end - h, oy, sy)]:
                if abs(step) > 1e-10:
                    j = (bound - offset) / step
                    candidates.extend((floor(j), ceil(j)) if discrete else (j,))
            for j in candidates:
                j = min(end, max(start, j))
                x, y = round(ox + j * sx, 5), round(oy + j * sy, 5)
                score = (round(max(other_end, y + h), 5), abs(x - oldx) + abs(y - oldy), y, x)
                if best is None or score < best:
                    best = score

    for left, right in [(x, x) for x in breaks] + list(pairwise(breaks)):
        x = (left + right) / 2
        occupied = sorted((low, high) for lx, rx, low, high in bounds if lx + EPS < x < rx - EPS)
        low = 0
        for bottom, top in occupied:
            if bottom >= low - EPS:
                inspect(left, right, low, bottom)
            low = max(low, top)
        # A long, narrow free interval can require several repeats for a bias print.
        inspect(left, right, low, max(3000, other_end + 160))
    return (best[3], best[2]) if best else None


def _absolute(cut, anchor):
    return [cut["x"] + anchor["u"] * cut["width"], cut["y"] + anchor["v"] * cut["height"]]


def _contains(cut, point):
    from .pattern import _distance_sq, _inside

    pts = cut["points"]
    return _inside(point, pts) or any(
        _distance_sq(point, a, b) < 1e-8 for a, b in zip(pts, pts[1:] + pts[:1])
    )


def pocket_suggestions(copies, pieces):
    # The midpoint of the finished mouth is shared by the patch seam and its
    # actual sewing mark on the shirt. Cut allowances are outside this line.
    pockets = [cut for cut in copies if cut["pieceId"] == "pocket" and cut["cutMaterial"] == "fabric"]
    fronts = [cut for cut in copies if cut["pieceId"] == "front" and cut["cutMaterial"] == "fabric"]
    suggestions = []
    for front, pocket in zip(fronts, pockets):
        panel, patch = (
            next(p for p in pieces if p["id"] == cut["pieceId"] and p["cutMaterial"] == "fabric")
            for cut in (front, pocket)
        )
        position = next((m for m in panel["marks"] if m["type"] == "pocket-position"), None)
        if not position or len(position["points"]) < 2:
            continue
        anchors = {}
        for field, cut, template, line in [
            ("reference", front, panel, position["points"]),
            ("target", pocket, patch, patch["seam"]),
        ]:
            px, py = template["points"][0]
            tx, ty = cut["points"][0]
            cx, cy = [(a + b) / 2 for a, b in zip(line[0], line[1])]
            x = tx + (-1 if cut["mirrored"] else 1) * (cx - px)
            y = ty + cy - py
            if not _contains(cut, [x, y]):
                break
            anchors[field] = {
                "id": cut["id"],
                "u": (x - cut["x"]) / cut["width"],
                "v": (y - cut["y"]) / cut["height"],
            }
        if len(anchors) == 2:
            suggestions.append(anchors)
    return suggestions


def apply_matches(layout, bolt, spec, records, pieces, garment):
    if bolt[0] not in ("stripe", "gingham", "photo"):
        return
    identity = (
        "photo-" + bolt[1]
        if bolt[0] == "photo" and bolt[1]
        else "motif-" + hashlib.sha256(json.dumps(bolt).encode()).hexdigest()[:16]
    )
    defaults = {
        "repeatX": spec.get("widthCm", 8),
        "repeatY": spec.get("widthCm", 8),
        "axes": "x" if bolt[0] == "stripe" else "both",
        "pairs": [],
    }
    record = records.get(identity, defaults)
    motif = {
        **record,
        "key": identity,
        "angle": spec.get("angle", 0),
        "kind": bolt[0],
        "configured": identity in records,
        "guides": [],
        "warnings": [],
    }
    suggestions = pocket_suggestions(layout["placements"], pieces) if garment in ("shirt", "custom") else []
    motif["pocketPairs"] = suggestions
    layout["motif"] = motif
    if not record["pairs"]:
        return
    copies = {p["id"]: p for p in layout["placements"]}
    for i, pair in _ordered(record["pairs"]):
        if pair.get("feature") == "pocket-mouth":
            matching = next(
                (s for s in suggestions if all(s[k]["id"] == pair[k]["id"] for k in ("reference", "target"))),
                None,
            )
            if not matching:
                motif["warnings"].append(f"R{i} suspendu : le repère de pose de la poche a changé.")
                continue
            pair = {**pair, **matching}
        ref, target = (copies.get(pair[k]["id"]) for k in ("reference", "target"))
        if not ref or not target or pair["folded"] != layout["fabricFold"]:
            motif["warnings"].append(f"R{i} suspendu : les exemplaires ou le mode de coupe ont changé.")
            continue
        start, end = _absolute(ref, pair["reference"]), _absolute(target, pair["target"])
        if not _contains(ref, start) or not _contains(target, end):
            motif["warnings"].append(
                f"R{i} suspendu : replacez le repère à l’intérieur de la pièce retouchée."
            )
            continue
        origin = (start[0] - end[0] + target["x"], start[1] - end[1] + target["y"])
        pos = _fit(origin, target, layout, [p for p in copies.values() if p is not target], motif)
        if pos is None:
            motif["warnings"].append(
                f"R{i} impossible dans cette laize. Inversez les pièces ou coupez à plat."
            )
            continue
        x, y = pos
        dx, dy = x - target["x"], y - target["y"]
        target["points"] = [[round(px + dx, 5), round(py + dy, 5)] for px, py in target["points"]]
        target.update(x=x, y=y)
        motif["guides"].append(
            {
                "number": i,
                "reference": start,
                "target": _absolute(target, pair["target"]),
                "referenceId": ref["id"],
                "targetId": target["id"],
                "anchors": pair,
            }
        )
    layout["lengthCm"] = ceil(max(p["y"] + p["height"] for p in copies.values()) * 100 - 0.0001) / 100


def refresh_guides(layout):
    """Manual moves may preserve a match by moving both points or by whole repeats."""
    motif = layout.get("motif")
    if not motif:
        return
    cuts = {p["id"]: p for p in layout["placements"]}
    angle = radians(motif["angle"])
    for guide in motif["guides"]:
        pair = guide["anchors"]
        for field in ("reference", "target"):
            anchor = pair[field]
            guide[field] = _absolute(cuts[anchor["id"]], anchor)
        dx, dy = (b - a for a, b in zip(guide["reference"], guide["target"]))
        for axis, phase, repeat in [
            ("x", dx * cos(angle) + dy * sin(angle), motif["repeatX"]),
            ("y", dy * cos(angle) - dx * sin(angle), motif["repeatY"]),
        ]:
            if motif["axes"] in (axis, "both") and abs(phase - round(phase / repeat) * repeat) > 0.0001:
                raise ValueError(
                    f"Le déplacement défait R{guide['number']}. Déplacez la pièce d’un rapport entier ou retirez le raccord."
                )
