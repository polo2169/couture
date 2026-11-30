"""Walk corresponding stitching lines, including any local paper alterations."""
from math import dist

from .pattern import _check_contour, _offset, _point
from .shape_edits import _displaced, _edge_margins, apply_shape_edits

TOLERANCE = .1  # 1 mm, on each joined section and each balance mark


def _path(piece, key):
    start, end = piece["stitchRanges"][key]
    seam = piece["seam"]
    return seam[start:end + 1] if start <= end else seam[end:start + 1][::-1]


def _length(path):
    return sum(dist(a, b) for a, b in zip(path, path[1:]))


def _nearest(path, point):
    """Arc length and distance of the closest point on an open stitching line."""
    best = (float("inf"), 0)
    walked = 0
    for a, b in zip(path, path[1:]):
        length = dist(a, b)
        if length == 0:
            continue
        vx, vy = (b[i] - a[i] for i in (0, 1))
        t = min(1, max(0, ((point[0] - a[0]) * vx + (point[1] - a[1]) * vy) / length**2))
        best = min(best, (dist(point, (a[0] + t * vx, a[1] + t * vy)), walked + t * length))
        walked += length
    return best


def _at(path, distance):
    for a, b in zip(path, path[1:]):
        length = dist(a, b)
        if length and distance <= length:
            t = max(0, distance) / length
            return _point(*(a[i] + (b[i] - a[i]) * t for i in (0, 1))), ((b[0]-a[0])/length, (b[1]-a[1])/length)
        distance -= length
    return path[-1], (1, 0)


def _mark(piece, label):
    return next(m for m in piece["marks"] if m["label"] == label and m["type"] == "notch")


def _walk(pieces, key, label=None):
    """Sum sewn sections, measuring a notch from the first end across a split yoke."""
    total, best = 0, (float("inf"), None)
    for piece in pieces:
        path = _path(piece, key)
        for mark in piece["marks"]:
            if mark["type"] == "notch" and mark["label"] == label:
                error, at = _nearest(path, mark["points"][0])
                best = min(best, (error, total + at))
        total += _length(path)
    return total, best[1]


def _neck_parts(piece):
    foot = _path(piece, "foot")
    _, shoulder = _nearest(foot, _mark(piece, "Épaule")["points"][0])
    return shoulder, _length(foot) - shoulder


def _section(name, reference, mate, ease=0, notch=None):
    values = dict(label=name, referenceCm=reference, mateCm=mate, easeCm=ease, deltaCm=mate-reference-ease)
    if notch is not None:
        source, target = notch
        expected = source + ease
        values.update(referenceNotchCm=source, expectedNotchCm=expected, mateNotchCm=target,
                      notchDeltaCm=target-expected)
    return {k: round(v, 3) if isinstance(v, (int, float)) else v for k, v in values.items()}


def _row(key, title, sections, active=False, targets=()):
    delta = sum(s["deltaCm"] for s in sections)
    worst = max(max(abs(s["deltaCm"]), abs(s.get("notchDeltaCm", 0))) for s in sections)
    return dict(id=key, label=title, sections=sections, deltaCm=round(delta, 3),
                ok=max(abs(delta), worst) <= TOLERANCE, active=active, targetIds=list(targets))


def _remap(piece, warp):
    seam = [warp(*p) for p in piece["seam"]]
    points = _offset(seam, _edge_margins(piece["seam"], piece["points"]))
    _check_contour(points, piece["name"])
    return {**piece, "seam": seam, "points": points, "grain": [warp(*p) for p in piece["grain"]],
            "marks": [{**m, "points": [warp(*p) for p in m["points"]]} for m in piece["marks"]]}


def _solve(piece, settings, initial, target, make, measure):
    """Fit the *base* under the user's existing retouches, retaining their handles."""
    def evaluate(params):
        base = make(*params)
        final = apply_shape_edits([base], settings)[0]
        return base, final, measure(final)

    params = initial
    for _ in range(10):
        base, final, actual = evaluate(params)
        errors = [target[i] - actual[i] for i in (0, 1)]
        if max(map(abs, errors)) <= .008:
            return base, final
        h = .02  # finite difference on positive draft dimensions, in cm
        a = evaluate((params[0]+h, params[1]))[2]
        b = evaluate((params[0], params[1]+h))[2]
        ax, ay = [(a[i]-actual[i])/h for i in (0, 1)]
        bx, by = [(b[i]-actual[i])/h for i in (0, 1)]
        det = ax*by - ay*bx
        if abs(det) < 1e-6:
            break
        dx = (errors[0]*by - errors[1]*bx)/det
        dy = (ax*errors[1] - ay*errors[0])/det
        # Avoid a degenerate paper contour if the target is geometrically impossible.
        for step in (1, .5, .25, .125, .0625):
            trial = (params[0]+dx*step, params[1]+dy*step)
            try:
                new = evaluate(trial)[2]
            except ValueError:
                continue
            if max(abs(target[i]-new[i]) for i in (0, 1)) < max(map(abs, errors)):
                params = trial
                break
        else:
            break
    raise ValueError(f"Le raccord de « {piece['name']} » demande une retouche manuelle. Réduisez la déformation avant de l’ajuster.")


def _fit_stand(piece, settings, lengths):
    shoulder, end = _neck_parts(piece)

    def construct(a, b):
        if min(a, b) < .5:
            raise ValueError("Le cran d’épaule dépasse le col.")
        def warp(x, y):
            return _point(x * a / shoulder if x <= shoulder else a + (x-shoulder) * b/end, y)
        fitted = _remap(piece, warp)
        # Preserve the uncollared 8 mm tab at the opening.
        for mark in fitted["marks"]:
            if mark["label"] == "Pointe devant":
                x = .8 if piece.get("foldAtFront") else a + b - .8
                mark["points"] = [[x, y] for _, y in mark["points"]]
        return fitted
    return _solve(piece, settings, (shoulder, end), lengths, construct, _neck_parts)[1]


def _fit_cap(piece, settings, lengths):
    front, back = (_path(piece, key) for key in ("frontCap", "backCap"))
    width, height = back[-1]
    bottom = max(p[1] for p in piece["seam"])

    def construct(shift, cap_height):
        if abs(shift) >= width-.5 or not .5 < cap_height < bottom-2:
            raise ValueError("La tête de manche ne tient plus entre l’épaule et le poignet.")
        def warp(x, y):
            if y <= height:
                # The underarms shift together and keep their original bicep width.
                return _point(x + abs(x)/width*shift, y/height*cap_height)
            return _point(x + shift, cap_height + (y-height)*(bottom-cap_height)/(bottom-height))
        return _remap(piece, warp)
    def measure(p):
        return [_length(_path(p, k)) for k in ("frontCap", "backCap")]
    return _solve(piece, settings, (0, height), lengths, construct, measure)


def _place_cap_notch(base, fitted, key, label, wanted):
    # Invert the edited arc length to locate the notch on its paper master, so
    # future handle previews, the cutting pattern and its printed marks agree.
    raw, final = _path(base, key), _path(fitted, key)
    handles = fitted.get("editHandles", [])
    if handles:
        x, y, right, bottom = fitted["editBounds"]
        hs = [(x+h["u"]*(right-x), y+h["v"]*(bottom-y), h["dx"], h["dy"], h["radius"]) for h in handles]
        lo, hi = 0, _length(raw)
        for _ in range(25):
            mid = (lo + hi) / 2
            point, _ = _at(raw, mid)
            if _nearest(final, _displaced(point, hs, False))[1] < wanted:
                lo = mid
            else:
                hi = mid
        wanted = (lo + hi) / 2
    point, (dx, dy) = _at(raw, wanted)
    sign = -1 if key == "frontCap" else 1
    _mark(base, label)["points"] = [point, _point(point[0]-sign*.55*dy, point[1]+sign*.55*dx)]


def _shirt_checks(raw, final, settings, matches):
    rear = [final["back-yoke"], final["back"]] if "back-yoke" in final else [final["back"]]
    front = final["front"]
    neck = [_walk([front], "neck")[0], _walk(rear[:1], "neck")[0]]
    order = [0, 1] if raw["stand"]["foldAtFront"] else [1, 0]
    names = ("Demi-devant", "Demi-dos")
    if "neck" in matches:
        stand = _fit_stand(raw["stand"], settings, [neck[i] for i in order])
        final["stand"] = stand
        if "collar" in raw:
            # The leaf ends at the stand's front balance mark, 8 mm short of its opening.
            leaf = raw["collar"]
            last = len(leaf["seam"]) - 1
            leaf = {**leaf, "stitchRanges": {"foot": [last, last-1]}}
            top = _path(stand, "top")
            _, tip = _nearest(top, _mark(stand, "Pointe devant")["points"][0])
            mounted = _length(top)-tip if raw["stand"]["foldAtFront"] else tip
            final["collar"] = _fit_stand(leaf, settings, [neck[1], mounted-neck[1]])
    stand_lengths = _neck_parts(final["stand"])
    neck_sections = [_section(names[i], neck[i], stand_lengths[j]) for j, i in enumerate(order)]
    checks = [_row("neck", "Demi-encolure et pied de col", neck_sections, "neck" in matches,
                   [k for k in ("stand", "collar") if k in final])]
    paths = [(k, label, _walk(parts, "armhole", mark)) for k, label, parts, mark in (
        ("frontCap", "Devant", [front], "Manche devant"), ("backCap", "Dos", rear, "Manche dos"))]
    ease = settings.get("sleeveCapEase", 0)/2
    if "armhole" in matches:
        base, fitted = _fit_cap(raw["sleeve"], settings, [n + ease for _, _, (n, _) in paths])
        for key, label, (_, notch) in paths:
            _place_cap_notch(base, fitted, key, label, notch + ease)
        final["sleeve"] = apply_shape_edits([base], settings)[0]
    sections = []
    for key, label, (ref, notch) in paths:
        mate, target_notch = _walk([final["sleeve"]], key, label)
        sections.append(_section(label, ref, mate, ease, (notch, target_notch)))
    checks.append(_row("armhole", "Emmanchure et tête de manche", sections, "armhole" in matches, ["sleeve"]))
    return checks


def _side_checks(final):
    checks = []
    for suffix, leg in (("", ""), (":left-leg", " · jambe gauche"), (":right-leg", " · jambe droite")):
        def parts(pid):
            if pid+suffix in final:
                return [final[pid+suffix]]
            return [final[p+suffix] for p in (pid+"-upper", pid+"-lower") if p+suffix in final]
        for key, label in (("side", "Coutures de côté"), ("inseam", "Coutures d’entrejambe")):
            pair = [parts(pid) for pid in ("front", "back")]
            if key == "side":
                for group, upper in zip(pair, ("pocket-facing", "back-yoke")):
                    piece = final.get(upper+suffix)
                    if piece and "side" in piece.get("stitchRanges", {}):
                        group.insert(0, piece)
            if all(group and all(key in p.get("stitchRanges", {}) for p in group) for group in pair):
                a, b = [_walk(group, key)[0] for group in pair]
                checks.append(_row(key+suffix, label+leg, [_section("Devant / dos", a, b)]))
    if "skirt-front" in final and "side" in final["skirt-front"].get("stitchRanges", {}):
        a, b = [_walk([final[k]], "side")[0] for k in ("skirt-front", "skirt-back")]
        checks.append(_row("skirt-side", "Côtés de la jupe de robe", [_section("Devant / dos", a, b)]))
    return checks


def check_assembly(pieces, settings, garment):
    matches = settings.get("seamMatches", [])
    if (not isinstance(matches, list) or len(matches) > 2
            or any(key not in ("neck", "armhole") for key in matches)
            or len(set(matches)) != len(matches) or (matches and garment != "shirt")):
        raise ValueError("Les raccords automatiques disponibles concernent le col et la manche de chemise.")
    final = {p["id"]: p for p in apply_shape_edits(pieces, settings)}
    checks = (_shirt_checks({p["id"]: p for p in pieces}, final, settings, matches)
              if garment == "shirt" else [])
    checks.extend(_side_checks(final))
    return list(final.values()), checks
