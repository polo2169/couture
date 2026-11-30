"""Local metric alterations in the original paper pattern frame (centimetres, y down)."""
from __future__ import annotations

import math
import re

from .pattern import _bounds, _offset, _point


def validate_shape_edits(settings):
    edits = settings.get("shapeEdits", {})
    if not isinstance(edits, dict) or len(edits) > 128:
        raise ValueError("Les retouches doivent être regroupées par pièce.")
    count = 0
    for pid, handles in edits.items():
        if not isinstance(pid, str) or not re.fullmatch(r"[A-Za-z][A-Za-z0-9-]{0,70}(?::(?:left|right)-leg)?", pid):
            raise ValueError("Identifiant de pièce de retouche invalide.")
        if not isinstance(handles, list) or len(handles) > 32:
            raise ValueError("Utilisez au maximum 32 points de retouche par pièce.")
        count += len(handles)
        if count > 256:
            raise ValueError("Utilisez au maximum 256 points de retouche par projet.")
        for handle in handles:
            if not isinstance(handle, dict):
                raise ValueError("Chaque point de retouche doit préciser sa position, son déplacement et son rayon.")
            for key, lo, hi, label in (("u", 0, 1, "Position horizontale"), ("v", 0, 1, "Position verticale"),
                                       ("dx", -20, 20, "Déplacement horizontal"), ("dy", -20, 20, "Déplacement vertical"),
                                       ("radius", 1, 100, "Rayon")):
                n = handle.get(key)
                if type(n) not in (int, float) or not lo <= n <= hi:
                    suffix = "" if key in ("u", "v") else " cm"
                    raise ValueError(f"{label} de retouche hors limites ({lo} à {hi}{suffix}).")
    return edits


def _edges(points):
    return zip(points, points[1:] + points[:1])


def _area(points):
    return sum(x * v - u * y for (x, y), (u, v) in _edges(points)) / 2


def _displaced(point, handles, fold):
    x, y = point
    ox = oy = 0.
    for cx, cy, dx, dy, radius in handles:
        q = ((x - cx) ** 2 + (y - cy) ** 2) / radius ** 2
        if q < 1:
            w = (1 - q) ** 2
            ox += w * dx * (min(1., abs(x) / (.2 * radius)) if fold else 1.)
            oy += w * dy
    return _point(x + ox, y + oy)


def _sample_edge(a, b, handles, padding=0):
    """Split affected stretches, including the centre of influence on long straight edges."""
    ax, ay = a
    vx, vy = b[0] - ax, b[1] - ay
    length = math.hypot(vx, vy)
    if length < .00001:
        return [a]
    ux, uy = vx / length, vy / length
    knots = {0.}
    for cx, cy, dx, dy, radius in handles:
        along = (cx - ax) * ux + (cy - ay) * uy
        across = (cx - ax) * uy - (cy - ay) * ux
        reach = (radius + padding) ** 2 - across ** 2
        if reach <= 0:
            continue
        delta = math.sqrt(reach)
        lo, hi = max(0., along - delta), min(length, along + delta)
        if hi <= lo:
            continue
        step = min(2., radius * min(.18, math.sqrt(.018 / max(.01, math.hypot(dx, dy)))))
        intervals = max(2, math.ceil((hi - lo) / step))
        for j in range(intervals + 1):
            t = lo + (hi - lo) * j / intervals
            if .0001 < t < length - .0001:
                knots.add(round(t, 5))
    out = []
    for t in sorted(knots):
        p = _point(ax + ux * t, ay + uy * t)
        if not out or math.dist(out[-1], p) > .0001:
            out.append(p)
    return out


def _crossings(points, origins):
    def turn(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    edges = list(_edges(points))
    crossings = set()
    # Sweep in x to skip segments whose bounding boxes cannot intersect.
    active = []
    for x0, x1, y0, y1, i in sorted((min(a[0], b[0]), max(a[0], b[0]), min(a[1], b[1]),
                                      max(a[1], b[1]), i) for i, (a, b) in enumerate(edges)):
        active = [e for e in active if e[0] >= x0]
        a, b = edges[i]
        for _, ymin, ymax, j in active:
            if ymax < y0 or ymin > y1 or abs(i - j) in (1, len(edges) - 1):
                continue
            c, d = edges[j]
            if turn(a, b, c) * turn(a, b, d) < -1e-12 and turn(c, d, a) * turn(c, d, b) < -1e-12:
                crossings.add(tuple(sorted((origins[i], origins[j]))))
        active.append((x1, y0, y1, i))
    return crossings


def _simplify(points, tolerance=.005):
    """Remove near-collinear samples before offsetting (0.05 mm paper tolerance).

    Tiny edges just outside an influence disc can be shorter than the miter
    trim of the next seam vertex and would turn the cutting line back on itself.
    Original seam vertices are retained by simplifying one source edge at a time.
    """
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    dx, dy = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dy * dy
    if l2 < 1e-10:
        return points
    def deviation(p):
        t = max(0., min(1., ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
        return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
    distance, i = max((deviation(points[i]), i) for i in range(1, len(points) - 1))
    if distance <= tolerance:
        return [a, b]
    return _simplify(points[:i+1], tolerance)[:-1] + _simplify(points[i:], tolerance)


def _check_result(before, after, origins, name):
    if _area(before) * _area(after) <= 0 or any(math.dist(a, b) < .00001 for a, b in _edges(after)):
        raise ValueError(f"La retouche écrase « {name} ». Réduisez le déplacement ou augmentez le rayon.")
    crossings = _crossings(after, origins)
    if crossings and crossings - _crossings(before, range(len(before))):
        raise ValueError(f"La retouche croise le contour de « {name} ». Réduisez le déplacement ou augmentez le rayon.")


def _edge_margins(seam, cut):
    # Lisière computes the cut line by intersecting the offset lines. Reconstruct the
    # original signed perpendicular distance for each edge, including hems and folds.
    sign = 1 if _area(seam) > 0 else -1
    margins = []
    for (a, b), p in zip(_edges(seam), cut):
        dx, dy = b[0] - a[0], b[1] - a[1]
        dist = ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / math.hypot(dx, dy)
        margins.append(round(sign * dist, 4))
    return margins


def _native_cut(seam, cut, handles, fold):
    # A FreeSewing cut line carries mitres, vents and varying turn-ups independently
    # of the seam. Carry each local allowance vector with the nearest stitch line.
    def carry(p):
        best = None
        for a, b in _edges(seam):
            dx, dy = b[0] - a[0], b[1] - a[1]
            length2 = dx * dx + dy * dy
            if length2 <= 1e-12:
                continue
            t = max(0., min(1., ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2))
            q = (a[0] + t * dx, a[1] + t * dy)
            distance = math.dist(p, q)
            if best is None or distance < best[0]:
                best = (distance, q, dx / math.sqrt(length2), dy / math.sqrt(length2))
        _, q, ux, uy = best
        dest = _displaced(q, handles, fold)
        # The local tangent on the stitching line gives the rotation of its allowance.
        s = _displaced((q[0] - .02 * ux, q[1] - .02 * uy), handles, fold)
        e = _displaced((q[0] + .02 * ux, q[1] + .02 * uy), handles, fold)
        vx, vy = e[0] - s[0], e[1] - s[1]
        length = math.hypot(vx, vy)
        if length < .0001:
            raise ValueError("La retouche écrase la ligne de couture. Augmentez le rayon.")
        cos, sin = (ux * vx + uy * vy) / length, (ux * vy - uy * vx) / length
        px, py = p[0] - q[0], p[1] - q[1]
        return _point(dest[0] + cos * px - sin * py, dest[1] + sin * px + cos * py)

    result, origins = [], []
    for i, (a, b) in enumerate(_edges(cut)):
        samples = _simplify([carry(p) for p in [*_sample_edge(a, b, handles, padding=4), b]])[:-1]
        result.extend(samples)
        origins.extend([i] * len(samples))
    # The native offset sometimes doubles back for a fraction of a millimetre
    # between nearly coincident samples. A gentle rotation can turn that into
    # a tiny loop. Merge just that original backtrack if it introduced a crossing.
    for i, j in _crossings(result, origins) - _crossings(cut, range(len(cut))):
        if j != i + 2 or i + 1 not in origins or j not in origins or math.dist(cut[i + 1], cut[j]) > .06:
            continue
        a, b = result[origins.index(i + 1)], result[origins.index(j)]
        if math.dist(a, b) > .1:
            continue
        start, end = origins.index(i + 1), origins.index(j)
        result[start:end+1] = [_point((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)]
        origins[start:end+1] = [j]
    _check_result(cut, result, origins, "la ligne de coupe")
    return result


def _check_reach(piece, handle):
    # Tangential sliding on a straight edge does not alter the physical pattern.
    paths = [(piece["seam"], True)]
    paths.extend((m["points"], False) for m in piece["marks"] if m["type"] == "dart")
    cx, cy, *_ = handle
    for points, closed in paths:
        for a, b in (_edges(points) if closed else zip(points, points[1:])):
            vx, vy = b[0] - a[0], b[1] - a[1]
            length = math.hypot(vx, vy)
            if length < 1e-6:
                continue
            t = max(0, min(1, ((cx - a[0]) * vx + (cy - a[1]) * vy) / length ** 2))
            p = [a[0] + t * vx, a[1] + t * vy]
            d = _displaced(p, [handle], piece["fold"])
            if abs((d[0] - p[0]) * vy - (d[1] - p[1]) * vx) / length >= .01:
                return
    raise ValueError(f"La retouche de « {piece['name']} » doit déplacer une ligne de couture ou de pince. "
                     "Rapprochez le point de cette ligne, augmentez le rayon ou déplacez le point en travers de la ligne.")


def _alter(piece, edits, bounds):
    seam, cut, fold = piece["seam"], piece["points"], piece["fold"]
    x, y, right, bottom = bounds
    handles = [(x + e["u"] * (right - x), y + e["v"] * (bottom - y), e["dx"], e["dy"], e["radius"]) for e in edits]
    for h in handles:
        _check_reach(piece, h)
    def warp(p):
        return _displaced(p, handles, fold)

    new_seam, origins, starts = [], [], []
    for i, (a, b) in enumerate(_edges(seam)):
        starts.append(len(new_seam))
        # Flat cutting unfolds across the closing edge. Keep its two endpoints.
        samples = ([warp(a)] if fold and i == len(seam) - 1 else
                   _simplify([warp(p) for p in [*_sample_edge(a, b, handles), b]])[:-1])
        new_seam.extend(samples)
        origins.extend([i] * len(samples))
    _check_result(seam, new_seam, origins, piece["name"])
    if fold and (min(p[0] for p in new_seam) < -.00001 or new_seam[0][1] >= new_seam[-1][1]):
        raise ValueError(f"La retouche de « {piece['name']} » franchit le pli. Réduisez le déplacement en largeur.")
    if new_seam == seam:
        new_cut = cut
    elif piece.get("materialCuts"):
        new_cut = _native_cut(seam, cut, handles, fold)
    else:
        margins = _edge_margins(seam, cut)
        sign = 1 if _area(seam) > 0 else -1
        new_cut = _offset(new_seam, [sign * margins[i] for i in origins])
        _check_result(cut, new_cut, origins, piece["name"])

    def line(points):
        return [warp(p) for a, b in zip(points, points[1:]) for p in _sample_edge(a, b, handles)] + [warp(points[-1])]
    marks = []
    for m in piece["marks"]:
        points = m["points"]
        # Pleat points are the three anchors of A/B/C, not a polyline.
        mark = {**m, "points": [warp(p) for p in points] if m["type"] == "pleat" else line(points)}
        if "guides" in m:
            mark["guides"] = [{**g, "points": line(g["points"])} for g in m["guides"]]
        if m["type"] == "pleat":
            intake = round(abs(mark["points"][2][0] - mark["points"][0][0]), 5)
            mark.update(intakeCm=intake, depthCm=round(intake / 2, 5))
        marks.append(mark)
    a, b = piece["grain"]
    mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    gx, gy = warp(mid)
    grain = [_point(px + gx - mid[0], py + gy - mid[1]) for px, py in (a, b)]
    ranges = {key: [starts[i], starts[j]] for key, (i, j) in piece.get("stitchRanges", {}).items()}
    return {**piece, **({"stitchRanges": ranges} if ranges else {}),
            "points": new_cut, "seam": new_seam, "marks": marks, "grain": grain,
            "editSeam": seam, "editMarks": piece["marks"], "editGrain": piece["grain"],
            "editHandles": edits, "editBounds": bounds}


def apply_shape_edits(pieces, settings):
    edits = validate_shape_edits(settings)
    result = []
    for p in pieces:
        bounds = list(_bounds(p["seam"]))
        handles = edits.get(p["id"], [])
        if p.get("sourceId"):
            inherited = edits.get(p["sourceId"], [])
            if p["sourceMirrored"]:
                inherited = [{**h, "u": 1 - h["u"], "dx": -h["dx"]} for h in inherited]
            handles = [*inherited, *handles]
        active = [h for h in handles if h["dx"] or h["dy"]]
        result.append(_alter(p, active, bounds) if active else {**p, "editBounds": bounds})
    return result
