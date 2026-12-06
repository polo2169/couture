"""Metric master geometry for the Atelier skirt. Coordinates are centimetres, y down."""
from __future__ import annotations

from copy import deepcopy
import hashlib
import json
import math


PROFILE_MEASURES = {
    "femme": {"height": 168, "waist": 72, "hip": 96, "hipDepth": 20},
    "homme": {"height": 178, "waist": 84, "hip": 100, "hipDepth": 22},
    "enfant": {"height": 128, "waist": 59, "hip": 69, "hipDepth": 14},
}
FEATURES = ("pocket", "waistband", "pleats", "buttons", "loops", "slit", "fly", "fabricFold")


def _number(source, key, default, low, high, label, *, unit="cm"):
    value = source.get(key, default)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"{label} doit être un nombre.")
    if not low <= value <= high:
        suffix = f" {unit}" if unit else ""
        raise ValueError(f"{label} doit être compris entre {low:g} et {high:g}{suffix}.")
    return float(value)


def _point(x, y):
    return [round(x, 5), round(y, 5)]


def _mark(kind, label, *points):
    return {"type": kind, "label": label, "points": [_point(*p) for p in points]}


def _pleat_mark(segments):
    # Keep the three start points for the cloth simulation. A is the visible
    # fold, B the underfold, and C the line onto which A is placed.
    mark = _mark("pleat", "Pli couché", *(start for start, _ in segments))
    mark["guides"] = [{"code": code, "points": [_point(*start), _point(*end)]}
                      for code, (start, end) in zip("ABC", segments)]
    intake = round(mark["points"][2][0] - mark["points"][0][0], 5)
    mark.update(intakeCm=intake, depthCm=round(intake / 2, 5))
    return mark


def _offset(seam, amounts):
    """Intersect adjacent offset lines, allowing fold, seam and hem to differ."""
    lines = []
    for i, a in enumerate(seam):
        b = seam[(i + 1) % len(seam)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dy)
        nx, ny = dy / length, -dx / length
        lines.append((a[0] + amounts[i] * nx, a[1] + amounts[i] * ny, dx, dy))
    cut = []
    for i, (x2, y2, dx2, dy2) in enumerate(lines):
        x1, y1, dx1, dy1 = lines[i - 1]
        cross = dx1 * dy2 - dy1 * dx2
        if abs(cross) < 1e-10:
            cut.append(_point(x2, y2))
        else:
            t = ((x2 - x1) * dy2 - (y2 - y1) * dx2) / cross
            cut.append(_point(x1 + t * dx1, y1 + t * dy1))
    return cut


def _piece(pid, name, seam, amounts, quantity, marks, instruction, fold=False, pair=False):
    seam = [_point(*p) for p in seam]
    cut = _offset(seam, amounts)
    _check_contour(cut, name)
    # Each template gets its own grainline, including each half of a split panel.
    min_x, min_y, max_x, max_y = _bounds(seam)
    x = min_x + (max_x - min_x) * .26
    grain = [_point(x, min_y + .37 * (max_y - min_y)), _point(x, min_y + .62 * (max_y - min_y))]
    return {"id": pid, "name": name, "points": cut, "seam": seam, "quantity": quantity,
            "fold": fold, "pair": pair, "grain": grain, "marks": marks, "cutInstruction": instruction}


def _check_contour(points, name):
    """Reject crossed offset edges on extreme measurements before placing or printing."""
    def cross(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    edges = list(zip(points, points[1:] + points[:1]))
    if sum(a[0] * b[1] - b[0] * a[1] for a, b in edges) <= 0:
        raise ValueError(f"Le contour de « {name} » est dégénéré. Vérifiez les mesures et les marges.")
    for i, (a, b) in enumerate(edges):
        for j in range(i + 2, len(edges)):
            if i == 0 and j == len(edges) - 1:
                continue
            c, d = edges[j]
            if cross(a, b, c) * cross(a, b, d) < 0 and cross(c, d, a) * cross(c, d, b) < 0:
                raise ValueError(f"La marge de « {name} » se croise. Réduisez la marge ou vérifiez les mesures.")


def _bounds(points):
    xs, ys = zip(*points)
    return min(xs), min(ys), max(xs), max(ys)


def _width_at(side, y):
    for (x1, y1), (x2, y2) in zip(side, side[1:]):
        if y1 <= y <= y2:
            return x1 + (x2 - x1) * (y - y1) / (y2 - y1)
    raise ValueError("La ligne de découpe sort du panneau.")


def _divide_panel(panel, cut, allowance, center_allowance, hem):
    side = panel["seam"][1:-1]
    length = side[-1][1]
    cy = _number(cut, "centerY", length / 2, 3, length - 3, "La hauteur au milieu")
    sy = _number(cut, "sideY", length / 2, 3, length - 3, "La hauteur au côté")
    if min(cy, sy, length - cy, length - sy) < max(hem, allowance) + 1:
        raise ValueError("Éloignez la découpe de la taille ou de l’ourlet.")
    sx = _width_at(side, sy)
    slope = (sy - cy) / sx
    upper_marks, lower_marks = [], []
    for mark in panel["marks"]:
        if mark["type"] == "pleat":
            # Match the same fold on both sides of the sewn panel join. The
            # three intersections differ in height for a slanted design line.
            above, below = [], []
            for guide in mark["guides"]:
                start, end = guide["points"]
                x = start[0]
                join = _point(x, cy + slope * x)
                above.append((start, join))
                below.append((join, end))
            upper_marks.append(_pleat_mark(above))
            lower_marks.append(_pleat_mark(below))
            continue
        dist = [y - cy - slope * x for x, y in mark["points"]]
        if min(dist) < .1 and max(dist) > -.1:
            raise ValueError(f"La découpe traverse le repère « {mark['label']} ». Déplacez la ligne.")
        (upper_marks if max(dist) < 0 else lower_marks).append(deepcopy(mark))
    notch_x = .48 * sx
    notch_y = cy + slope * notch_x
    notch = _mark("notch", "Raccord de découpe", (notch_x, notch_y - .4), (notch_x, notch_y + .4))
    border = _point(sx, sy)
    upper = [[0, 0]] + [p for p in side if p[1] < sy] + [border, [0, cy]]
    lower = [[0, cy], border] + [p for p in side if p[1] > sy] + [[0, length]]
    divided = []
    for suffix, name, shape, marks, bottom in [
        ("upper", "haut", upper, upper_marks, allowance),
        ("lower", "bas", lower, lower_marks, hem),
    ]:
        amounts = [allowance] * len(shape)
        amounts[-2:] = [bottom, center_allowance]
        piece = _piece(panel["id"] + "-" + suffix, panel["name"] + " · " + name, shape,
                       amounts, panel["quantity"], marks + [notch], panel["cutInstruction"],
                       panel["fold"], panel["pair"])
        piece["stitchRanges"] = {"side": [1, len(shape) - 2]}
        divided.append(piece)
    panel["marks"].append(_mark("cut-seam", "Couture de découpe", (0, cy), border))
    return divided


def _flat_outline(piece):
    half = piece["points"]
    axis = half[0][0]
    return half + [_point(2*axis-x, y) for x, y in reversed(half[1:-1])]


def _place(pieces, fabric_width, folded):
    work_width = fabric_width / (2 if folded else 1)
    spacing = 1.0
    todo = []
    for piece in pieces:
        paired = folded and piece["pair"]
        reps = piece["quantity"] // 2 if paired else piece["quantity"]
        for i in range(reps):
            on_fold = folded and piece["fold"]
            mirrored = (piece["pair"] and i % 2 == 1 or
                        on_fold and min(p[0] for p in piece["points"]) < piece["points"][0][0]-1e-5)
            pts = _flat_outline(piece) if piece["fold"] and not folded else piece["points"]
            pts = [[-x if mirrored else x, y] for x, y in pts]
            xmin, ymin, xmax, ymax = _bounds(pts)
            width, height = xmax - xmin, ymax - ymin
            if width > work_width + 1e-6:
                raise ValueError(f"La pièce « {piece['name']} » dépasse les {work_width:g} cm disponibles. Augmentez la laize ou choisissez la coupe à plat.")
            note = "Au pli" if on_fold else "Deux épaisseurs en miroir" if paired else "Une épaisseur"
            todo.append({"pieceId": piece["id"], "cutMaterial": piece.get("cutMaterial", "fabric"),
                         "id": f"{piece.get('placementId', piece['id'])}:{i + 1}", "name": piece["name"], "mirrored": mirrored,
                         "quantity": 2 if paired else 1, "note": note, "onFold": on_fold, "width": width,
                         "height": height, "shape": [[x - xmin, y - ymin] for x, y in pts]})
    # First-fit decreasing shelves place the straight grain along the roll and reserve its
    # fold edge. Bounding boxes provide a conservative clearance for curved pieces.
    todo.sort(key=lambda rec: (not rec["onFold"], -rec["height"]))
    rows, placements = [], []
    used = 0.0
    for item in todo:
        row = next((r for r in rows if not item["onFold"] and item["height"] <= r["height"] + 1e-7
                    and r["end"] + item["width"] <= work_width + 1e-7), None)
        if row is None:
            row = {"y": used + (spacing if rows else 0), "height": item["height"], "end": 0.0}
            used = row["y"] + row["height"]
            rows.append(row)
        x, y = row["end"], row["y"]
        row["end"] = x + item["width"] + spacing
        shape = item.pop("shape")
        item.update({"x": round(x, 5), "y": round(y, 5),
                     "points": [_point(px + x, py + y) for px, py in shape]})
        placements.append(item)
    return {"widthCm": fabric_width, "workingWidthCm": work_width,
            "lengthCm": math.ceil(used * 100 - 1e-6) / 100, "placements": placements,
            "fabricFold": folded, "spacingCm": spacing}


def _distance_sq(point, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length_sq = dx * dx + dy * dy
    t = max(0, min(1, ((point[0]-a[0]) * dx + (point[1]-a[1]) * dy) / length_sq)) if length_sq else 0
    return (point[0] - a[0] - t * dx) ** 2 + (point[1] - a[1] - t * dy) ** 2


def _inside(point, polygon):
    x, y = point
    within = False
    for a, b in zip(polygon, polygon[1:] + polygon[:1]):
        if ((a[1] > y) != (b[1] > y) and
                x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]):
            within = not within
    return within


def _too_close(first, second, gap):
    ax, ay, bx, by = _bounds(first)
    cx, cy, dx, dy = _bounds(second)
    tolerance = 0.00002
    if max(cx-bx, ax-dx, cy-by, ay-dy) >= gap - tolerance:
        return False
    if _inside(first[0], second) or _inside(second[0], first):
        return True
    def turn(a, b, c):
        return (b[0]-a[0]) * (c[1]-a[1]) - (b[1]-a[1]) * (c[0]-a[0])
    min_dist = (gap - tolerance) ** 2
    for a, b in zip(first, first[1:] + first[:1]):
        for c, d in zip(second, second[1:] + second[:1]):
            if turn(a,b,c) * turn(a,b,d) < 0 and turn(c,d,a) * turn(c,d,b) < 0:
                return True
            if min(_distance_sq(a,c,d), _distance_sq(b,c,d),
                   _distance_sq(c,a,b), _distance_sq(d,a,b)) < min_dist:
                return True
    return False


def _adjust_placement(layout, manual):
    # Fingerprint cutting shapes, instances and fabric. Cosmetic edits can safely
    # keep a placement. A new width, fold or changed contour starts a fresh one.
    copies = layout["placements"]
    shape_data = [layout["widthCm"], layout["fabricFold"], layout["spacingCm"],
                  [[p["id"], p["points"], p["onFold"]] for p in copies]]
    serialized = json.dumps(shape_data, separators=(",", ":")).encode()
    signature = hashlib.sha256(serialized).hexdigest()[:24]
    layout.update(signature=signature, manual=False, placementStale=False)
    if manual is None:
        return
    if not isinstance(manual, dict) or not isinstance(manual.get("moves"), dict):
        raise ValueError("Le réglage du placement est illisible. Rétablissez le placement automatique.")
    if manual.get("base") != signature:
        layout["placementStale"] = True
        return
    moves = manual["moves"]
    by_id = {p["id"]: p for p in copies}
    for key, move in moves.items():
        if key not in by_id or not isinstance(move, dict) or set(move) != {"x", "y"}:
            raise ValueError("Le placement accepte les déplacements en X et Y des exemplaires de ce patron, en gardant leur droit-fil.")
        item = by_id[key]
        x = _number(move, "x", 0, 0, layout["workingWidthCm"], "La position en largeur")
        y = _number(move, "y", 0, 0, 3000, "La position en longueur")
        if item["onFold"] and abs(x) > 1e-6:
            raise ValueError(f"Le bord de « {item['name']} » doit rester sur le pli, à 0 cm.")
        if x + item["width"] > layout["workingWidthCm"] + .00002:
            raise ValueError(f"« {item['name']} » dépasse la largeur de travail du tissu.")
        shift_x, shift_y = x - item["x"], y - item["y"]
        item["points"] = [_point(px + shift_x, py + shift_y) for px, py in item["points"]]
        item.update(x=x, y=y)
    if not moves:
        return
    for i, first in enumerate(copies):
        for second in copies[i+1:]:
            if first["id"] not in moves and second["id"] not in moves:
                continue
            if _too_close(first["points"], second["points"], layout["spacingCm"]):
                raise ValueError(f"Gardez {layout['spacingCm']:g} cm entre « {first['name']} » et « {second['name']} ».")
    used = max(y for item in copies for _, y in item["points"])
    layout.update(lengthCm=math.ceil(used * 100 - 1e-6) / 100, manual=True)


def pattern(project: dict) -> dict:
    """Draft the selected garment; a project without a garment key is a skirt."""
    if not isinstance(project, dict):
        raise ValueError("Le projet doit être un objet.")
    garment = project.get("garment", "skirt")
    if garment in ("shirt", "trousers", "waistcoat", "jacket", "dress", "custom"):
        from .garments import garment_pattern
        return garment_pattern(project)
    from .garments import selected_garment
    selected_garment(project)
    from .fastenings import apply_fastenings, has_waist_opening, requires_center_seam
    profile = project.get("profile", "femme")
    if not isinstance(profile, str) or profile not in PROFILE_MEASURES:
        raise ValueError("Choisissez un mannequin femme, homme ou enfant.")
    measures, raw = project.get("measures", {}), project.get("settings", {})
    if not isinstance(measures, dict) or not isinstance(raw, dict):
        raise ValueError("Les mensurations et les réglages doivent être des objets.")
    defaults = PROFILE_MEASURES[profile]
    measure_limits = {"height": (60, 230, "La stature"), "waist": (34, 200, "Le tour de taille"),
                      "hip": (36, 220, "Le tour de bassin"), "hipDepth": (7, 45, "La hauteur de bassin")}
    mm = {key: _number(measures, key, defaults[key], *bounds) for key, bounds in measure_limits.items()}
    options = {}
    for key in FEATURES:
        value = raw.get(key, key == "waistband")
        if not isinstance(value, bool):
            raise ValueError(f"Option invalide pour {key}.")
        options[key] = value
    ease = _number(raw, "ease", 4, -3, 35, "L’aisance à la taille")
    hip_ease = _number(raw, "hipEase", 4, -3, 45, "L’aisance au bassin")
    flare = _number(raw, "flare", 4, -35, 160, "L’évasement")
    length = _number(raw, "length", 40 if profile == "enfant" else 60, 15, 150, "La longueur de jupe")
    hem = _number(raw, "hem", 3, .5, 10, "La valeur d’ourlet")
    a = _number(raw, "allowance", 1, .3, 4, "La marge de couture")
    fabric = _number(raw, "fabricWidth", 140, 25, 350, "La laize")
    band = 3.0 if options["waistband"] else 0.0
    configured = "buttonConfig" in raw or "zipConfig" in raw
    legacy_buttons = options["buttons"] and "buttonConfig" not in raw
    back_hooks = configured and not has_waist_opening(project)
    body, hip_y = length - band, mm["hipDepth"] - band
    if hip_y + hem + 1 >= body:
        raise ValueError("La jupe doit descendre au-dessous du bassin en laissant la place à l’ourlet.")
    waist, hip = mm["waist"] + ease, mm["hip"] + hip_ease
    if options["loops"] and not band:
        raise ValueError("Activez la ceinture pour y ajouter des passants.")
    dart = min(3, max(0, (hip - waist) * .11))
    if dart < .45:
        dart = 0.0
    pleat = round(min(5, waist * .055), 5) if options["pleats"] else 0.
    slit_height = min(18, max(5, body * .25)) if options["slit"] else 0.
    zip_depth = min(20, max(9, hip_y + 2))
    hem_circ = hip + flare
    if hem_circ < waist * .62:
        raise ValueError("Le bas est trop étroit pour cette coupe. Augmentez l’évasement.")
    if options["slit"] and (back_hooks or (not configured and not options["fly"])) and slit_height + zip_depth + 3 >= body:
        raise ValueError("La fente et la fermeture dos se chevauchent. Réduisez la fente ou allongez la jupe.")
    cut = raw.get("cut")
    if cut is not None and (not isinstance(cut, dict) or cut.get("panel") not in ("front", "back")):
        raise ValueError("La découpe doit désigner le devant ou le dos.")
    from .patch_pockets import SQUARE, panel_design, placement, pocket_piece
    patch = None
    pocket_w = min(14, hip * .135)
    pocket_h = pocket_w * 1.14
    if options["pocket"] and not raw.get("patchPocket") and pocket_h + 8 >= body - hem:
        raise ValueError("La jupe est trop courte pour placer les poches.")
    panels, pieces, center_margins = [], [], {}
    for pid, name in [("front", "Devant"), ("back", "Dos")]:
        front = pid == "front"
        extra = pleat if front else 0
        waist_x = waist / 4 + dart + extra
        hip_x = hip / 4 + extra
        hem_x = hem_circ / 4 + extra
        side = []
        for i in range(17):
            t = i / 16
            smooth = t * t * (3 - 2 * t)
            side.append(_point(waist_x + (hip_x - waist_x) * smooth, hip_y * t))
        side.append(_point(hem_x, body))
        shape = [[0, 0], *side, [0, body]]
        fold = front and not (requires_center_seam(project, pid) if configured else options["fly"])
        has_zip = not configured and front == options["fly"]
        ca = 0. if fold else max(a, 1.5 if has_zip or (not front and slit_height) else a)
        center_margins[pid] = ca
        amounts = [a] * len(shape)
        amounts[-2:] = [hem, ca]
        marks = []
        if dart:
            center = waist * .145 + extra
            depth = min(hip_y * (.52 if front else .72), 14)
            marks.append(_mark("dart", "Pince", (center - dart / 2, 0), (center, depth), (center + dart / 2, 0)))
        if extra:
            x0 = round(min(waist * .060, hip / 4 - 1, hem_circ / 4 - 1), 5)
            marks.append(_pleat_mark([((x, 0), (x, body)) for x in (x0, x0 + extra / 2, x0 + extra)]))
        if front and options["pocket"]:
            px = min(hip_x, waist_x) - pocket_w - 1.8
            py = min(10, body * .15)
            patch = panel_design(raw, {"id": pid, "seam": shape}, "Poches devant", px, py,
                                 pocket_w, pocket_h, SQUARE, .6, body - hem - .5,
                                 inner_limit=x0 + extra if extra else 0)
            if patch["custom"]:
                marks.append(placement(patch))
            else:
                marks.append(_mark("pocket-position", "Placement de poche", (px, py), (px, py + pocket_h),
                                   (px + pocket_w, py + pocket_h), (px + pocket_w, py)))
        if not front and slit_height:
            marks.append(_mark("slit", "Fin de fente", (0, body - slit_height), (1.1, body - slit_height)))
        if has_zip:
            marks.append(_mark("zip", "Fin de fermeture", (0, zip_depth), (1.0, zip_depth)))
        if back_hooks and not front:
            marks.append(_mark("notch", "Arrêt ouverture à agrafes", (0, zip_depth), (1., zip_depth)))
            for i in range(3):
                y = 1.5 + (zip_depth - 3) * i / 2
                marks.append(_mark("notch", "Agrafe · bord gauche", (0, y), (.5, y)))
        if front and legacy_buttons and not band:
            bx = min((waist_x - extra) * .35, 7)
            if extra and bx > x0:
                bx += extra
            marks.append(_mark("button", "Bouton décoratif", (bx, 3.5)))
        marks.append(_mark("notch", "Bassin", (hip_x - .5, hip_y), (hip_x, hip_y)))
        how = "1 au pli, ou déplier par symétrie à plat" if fold else "2 pièces en miroir"
        panel = _piece(pid, name, shape, amounts, 1 if fold else 2, marks, how, fold, not fold)
        panel["stitchRanges"] = {"side": [1, len(shape) - 2]}
        panels.append(panel)
        pieces.append(panel)

    fastening_supplies, fastening_instructions = [], []
    fasteners = None
    if configured:
        bounds = dict.fromkeys(("front", "back", "left", "right"), body)
        if slit_height:
            bounds["back"] = body - slit_height - 2
        fasteners = apply_fastenings(project, pieces, fastening_supplies, fastening_instructions, a,
                                     band_height=band, usable_length=bounds)
    if cut:
        for panel in panels:
            pid = panel["id"]
            if cut["panel"] == pid:
                index = pieces.index(panel)
                pieces[index:index+1] = _divide_panel(panel, cut, a, center_margins[pid], hem)

    def rectangle(pid, label, width, height, qty=1, marks=None, top=None, pair=False):
        shape = [[0, 0], [width, 0], [width, height], [0, height]]
        how = "2 pièces en miroir" if pair else f"{qty} pièce" + ("s" if qty > 1 else "")
        return _piece(pid, label, shape, [a if top is None else top, a, a, a], qty, marks or [], how, pair=pair)

    split_band = band and configured and sum(requires_center_seam(project, place)
                                               for place in ("front", "right", "back", "left")) > 1
    if split_band:
        from .garments import _waistbands
        _waistbands(pieces, project, waist, waist/4, band, a, False, options["loops"])
    elif band:
        extension = 3
        band_marks = [_mark("fold", "Pli ceinture", (band, 0), (band, waist + extension)),
                      _mark("notch", "Fin de croisure", (0, waist), (band * 2, waist))]
        if legacy_buttons:
            band_marks.extend([_mark("button", "Bouton", (band / 2, 1.5)),
                               _mark("buttonhole", "Boutonnière 15 mm", (band / 2, waist + .75),
                                     (band / 2, waist + 2.25))])
        if options["loops"]:
            for i in range(5):
                t = (i + .5) * waist / 5
                band_marks.append(_mark("notch", "Passant", (0, t), (.7, t)))
        pieces.append(rectangle("waistband", "Ceinture", 2 * band, waist + extension, marks=band_marks))
    if options["pocket"]:
        pieces.append(pocket_piece(patch, a) if patch["custom"] else
                      rectangle("pocket", "Poche plaquée", pocket_w, pocket_h, 2, top=2.5, pair=True))
    if options["loops"] and not split_band:
        pieces.append(rectangle("loops", "Passant de ceinture", 2, band + 2, 5,
                                marks=[_mark("fold", "Pli", (1, 0), (1, band + 2))]))
    if back_hooks:
        hook_marks = [_mark("fold", "Pli sous-patte", (2, 0), (2, zip_depth))]
        for i in range(3):
            y = 1.5 + (zip_depth - 3) * i / 2
            hook_marks.append(_mark("notch", "Porte d’agrafe", (1, y), (1.5, y)))
        pieces.append(rectangle("hook-stand", "Sous-patte à agrafes dos", 4, zip_depth, marks=hook_marks))
    if options["fly"] and not configured:
        for fid, label, width in [("fly-facing", "Parement de braguette", 3.5), ("fly-shield", "Sous-patte", 7)]:
            marks = [_mark("fold", "Pli", (3.5, 0), (3.5, zip_depth + 2))] if fid == "fly-shield" else []
            pieces.append(rectangle(fid, label, width, zip_depth + 2, marks=marks))

    from .fabric_zones import cloth_layouts
    from .seam_checks import check_assembly
    pieces, seam_checks = check_assembly(pieces, raw, "skirt")
    reserve = _number(raw, "reserve", 0, 0, 100, "La réserve d’achat")
    layout, other_cloths = cloth_layouts(project, {"fabric": pieces}, fabric, options["fabricFold"], reserve)
    supplies = ["Toile de coton peu extensible", *fastening_supplies]
    if not configured:
        supplies.append(f"Fermeture à glissière à ajuster à {zip_depth:g} cm")
    if back_hooks:
        supplies.append("3 agrafes plates avec leurs portes pour l’ouverture dos")
    if band:
        supplies.append("Entoilage de ceinture")
        supplies.append("Bouton de 12 mm" if legacy_buttons else "2 agrafes de ceinture"
                        if split_band else "Agrafe de ceinture")
    else:
        supplies.append(f"Biais de finition taille, prévoir au moins {waist + 5:g} cm")
        if legacy_buttons:
            supplies.append("2 boutons décoratifs")
    instructions = ["Reporter les lignes, les pinces et tous les repères sur l’envers. Surfiler les bords libres."]
    if cut:
        instructions.append("Réunir les pièces haut et bas à la ligne de découpe en faisant coïncider les crans.")
    if dart:
        instructions.append("Fermer les pinces depuis la taille et repasser vers le milieu.")
    if pleat:
        instructions.append("Reporter A (arête), B (fond) et C (placement) sur les deux moitiés du devant. "
                            "Sur chaque moitié, pincer sur A, amener A sur C en laissant rentrer B "
                            "puis coucher le pli vers la couture "
                            "de côté. Bâtir en travers à la taille et laisser les plis libres jusqu’à l’ourlet.")
    if options["pocket"]:
        instructions.append("Replier le haut de chaque poche de 2,5 cm, rentrer les autres marges et surpiquer sur les repères du devant.")
    if configured:
        instructions.extend(fastening_instructions)
        if back_hooks:
            instructions.append("Pour pouvoir enfiler la jupe, réserver l’ouverture au milieu dos jusqu’au cran. "
                                "Replier la sous-patte et la fixer sous le bord droit, puis poser les trois "
                                "agrafes sur le bord gauche et leurs portes en vis-à-vis sur la sous-patte.")
    instructions.append("Assembler les côtés en raccordant les crans de bassin et en respectant les ouvertures.")
    if not configured and options["fly"]:
        instructions.append("Assembler le milieu devant sous la fermeture. Monter la glissière avec le parement et la sous-patte repliée.")
    elif not configured:
        instructions.append("Poser la glissière dans la couture du milieu dos, entre la taille et le repère de fin de fermeture.")
    instructions.append("Fermer la couture dos jusqu’au repère de fente, puis replier et piquer les bords de la fente."
                        if slit_height else "Fermer le reste de la couture dos.")
    if options["loops"]:
        instructions.append("Coudre les passants en tubes et les retourner. Fixer leurs extrémités aux cinq repères de ceinture.")
    if split_band:
        instructions.append("Entoiler les deux parties de ceinture. Raccorder les crans de milieu et de côté, "
                            "puis rabattre le bord intérieur et poser une agrafe à chaque croisure de 3 cm.")
    elif band:
        instructions.append("Entoiler et assembler la ceinture à la taille. Replier en longueur, finir les extrémités et fermer la croisure " +
                            ("par bouton et boutonnière." if legacy_buttons else "par une agrafe."))
    else:
        instructions.append("Finir le haut par le biais et rentrer ses extrémités au niveau de l’ouverture de taille.")
        if legacy_buttons:
            instructions.append("Coudre les deux boutons décoratifs aux repères du devant.")
    instructions.append(f"Faire un essayage. Replier l’ourlet de {hem:g} cm et piquer.")
    inputs = [profile, mm, raw]
    if pleat:
        inputs.append("pleat-guides-v2")
    rev_data = json.dumps(inputs, sort_keys=True, allow_nan=False, ensure_ascii=False).encode()
    revision = hashlib.sha256(rev_data).hexdigest()[:8].upper()
    return {**({"patchPocket": patch} if patch else {}),
            **({"materialLayouts": other_cloths} if other_cloths else {}),
            **({"fasteners": fasteners} if configured else {}), "garment": "skirt",
            "pieces": pieces, "panels": panels, "seamChecks": seam_checks,
            "layout": layout, "unit": "cm", "revision": revision,
            "finishedWaist": waist, "finishedHip": hip, "hemCircumference": hem_circ,
            "pleats": ({"count": 2, "intakePerPleatCm": round(pleat, 5),
                        "depthCm": round(pleat / 2, 5), "totalIntakeCm": round(2 * pleat, 5)} if pleat else None),
            "hipY": hip_y, "bodyLength": body, "waistbandHeight": band, "slitHeight": slit_height,
            "length": length, "allowance": a, "hem": hem, "supplies": supplies, "instructions": instructions}
