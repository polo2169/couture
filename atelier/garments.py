"""Metric woven shirt and trouser blocks. All dimensions are on the stitching line."""

from __future__ import annotations

import hashlib
import json
import math

from .measurements import OPTIONAL
from .tailoring import draft_tailoring
from .fastenings import PLACES, apply_fastenings, has_waist_opening, requires_center_seam
from .pattern import PROFILE_MEASURES, _mark, _number, _piece


EXTRA_MEASURES = {
    "femme": dict(chest=92, neck=36, shoulder=38, armLength=59, inseam=77, rise=26, thigh=56),
    "homme": dict(chest=100, neck=40, shoulder=44, armLength=63, inseam=81, rise=28, thigh=60),
    "enfant": dict(chest=65, neck=29, shoulder=30, armLength=43, inseam=58, rise=21, thigh=39),
}
MEASURE_LIMITS = {
    "height": (60, 230, "La stature"),
    "waist": (34, 200, "Le tour de taille"),
    "hip": (36, 220, "Le tour de bassin"),
    "hipDepth": (7, 45, "La hauteur de bassin"),
    "chest": (42, 210, "Le tour de poitrine"),
    "neck": (22, 65, "Le tour de cou"),
    "shoulder": (20, 75, "La carrure d’épaule à épaule"),
    "armLength": (18, 95, "La longueur de bras"),
    "inseam": (15, 120, "L’entrejambe"),
    "rise": (12, 48, "Le montant"),
    "thigh": (20, 125, "Le tour de cuisse"),
}


def _enabled(settings, feature, default=False):
    value = settings.get(feature, default)
    if not isinstance(value, bool):
        raise ValueError(f"Option invalide pour {feature}.")
    return value


def _curve(p0, p1, p2, p3):
    result = []
    for i in range(13):
        t = i / 12
        weights = ((1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t**3)
        result.append(tuple(sum(p[k] * w for p, w in zip((p0, p1, p2, p3), weights)) for k in (0, 1)))
    return result


def _length(points):
    return sum(math.dist(a, b) for a, b in zip(points, points[1:]))


def _solve_length(make_length, target, low, high):
    for _ in range(36):
        mid = (low + high) / 2
        if make_length(mid) < target:
            low = mid
        else:
            high = mid
    return (low + high) / 2


def _seam_notch(points, fraction, label):
    """Walk the stitching line to match the two sides of a seam by length."""
    distance = _length(points) * fraction
    for a, b in zip(points, points[1:]):
        run = math.dist(a, b)
        if distance <= run:
            t = distance / run
            x, y = (a[i] + (b[i] - a[i]) * t for i in (0, 1))
            return _mark(
                "notch", label, (x, y), (x - (b[1] - a[1]) * 0.55 / run, y + (b[0] - a[0]) * 0.55 / run)
            )
        distance -= run
    raise ValueError("Impossible de positionner le cran sur la couture.")


def _template(pid, name, seam, allowance, marks, *, fold=False, pair=False, qty=1, edges=None):
    margins = [allowance] * len(seam)
    if fold:
        margins[-1] = 0
    for i, value in (edges or {}).items():
        margins[i] = value
    if fold:
        instruction = f"{qty} au pli, ou déplier par symétrie à plat"
    elif pair:
        instruction = "2 pièces en miroir" if qty <= 2 else f"{qty // 2} paires en miroir"
    else:
        instruction = f"{qty} pièce" + ("s" if qty > 1 else "")
    return _piece(pid, name, seam, margins, max(qty, 2) if pair else qty, marks, instruction, fold, pair)


def _rectangle(pid, name, width, height, allowance, marks, **kwargs):
    return _template(
        pid, name, [(0, 0), (width, 0), (width, height), (0, height)], allowance, marks, **kwargs
    )


def _pocket(panel, x, y, width, height, allowance, pieces, instructions, settings, top, bottom):
    from .patch_pockets import CLASSIC, panel_design, placement, pocket_piece
    title = "Poches poitrine" if panel["id"] == "front" else "Poches dos"
    design = panel_design(settings, panel, title, x, y, width, height, CLASSIC, top, bottom)
    panel["marks"].append(placement(design, "Poche plaquée") if design["custom"] else
                          _mark("pocket-position", "Poche plaquée", *design["outline"]))
    pieces.append(pocket_piece(design, allowance))
    instructions.append(
        "Rentrer le haut de chaque poche de 2,5 cm, presser les autres marges puis surpiquer les poches aux repères."
    )
    return design


SHIRT_MODELS = {
    "overshirt": {
        "name": "Chemise ample à pans arrondis",
        "length": {"femme": 72, "homme": 78, "enfant": 56},
        "ease": (24, 18),
        "hipEase": (16, 12),
        "collar": "point",
    },
    "band-blouse": {
        "name": "Blouse à col officier",
        "length": {"femme": 60, "homme": 65, "enfant": 47},
        "ease": (16, 12),
        "hipEase": (10, 8),
        "collar": "band",
    },
}


def selected_garment(project):
    """Check the stored model identity without changing historical project data."""
    garment = project.get("garment", "skirt")
    from .dresses import DRESS_MODELS
    from .trouser_styles import TROUSER_STYLES

    if garment not in ("skirt", "shirt", "trousers", "waistcoat", "jacket", "dress", "custom"):
        raise ValueError("Le vêtement choisi est inconnu.")
    # The original skirt, shirt and trousers deliberately omit patternId.
    if "patternId" in project:
        model_id = project["patternId"]
        if not isinstance(model_id, str) or not model_id:
            raise ValueError("Le modèle de patron doit être un identifiant.")
        models = {"skirt": (), "shirt": SHIRT_MODELS, "trousers": ("wide-trousers", *TROUSER_STYLES),
                  "waistcoat": ("tailored-waistcoat",), "jacket": ("suit-jacket",), "dress": DRESS_MODELS,
                  "custom": ("custom",)}
        if model_id not in models[garment]:
            raise ValueError("Ce modèle de patron ne correspond pas au vêtement choisi.")
    return garment


def _crop_mark(points, axis, value, keep_less):
    """Clip an open transfer line, keeping crossings at their exact sewing coordinates."""

    def inside(p):
        return p[axis] <= value if keep_less else p[axis] >= value

    clipped = []
    previous = None
    for point in points:
        if previous is not None and inside(point) != inside(previous):
            f = (value - previous[axis]) / (point[axis] - previous[axis])
            cross = [a + f * (b - a) for a, b in zip(previous, point)]
            if not clipped or clipped[-1] != cross:
                clipped.append(cross)
        if inside(point) and (not clipped or clipped[-1] != point):
            clipped.append(point)
        previous = point
    return clipped


def _shirt_yoke(panel, style, allowance, hem, hem_start):
    """Cut across the back armhole and open a box pleat below the doubled yoke."""
    y = style["yokeDepth"]
    intake = style["backPleatIntake"] / 2
    placement = max(1.8, intake)
    contour = panel["seam"]
    above = _crop_mark(contour, 1, y, True)
    below = _crop_mark(contour, 1, y, False)
    # The omitted closing side is always the centre back.
    above.append([0, y])
    under = [[0, y]]
    # Spread the lower hem at the fold. Its curved sections meet again
    # when the pleat is folded closed.
    hem_corner = contour[hem_start]
    for i, (x, depth) in enumerate(below):
        if (x, depth) == tuple(hem_corner):
            hem_first = len(under)
        if i and below[i - 1][0] > placement >= x:
            px, py = below[i - 1]
            cross_y = py + (depth - py) * (placement - px) / (x - px)
            if x < placement:
                under.extend([[placement + intake, cross_y], [placement, cross_y]])
            else:
                under.append([placement + intake, cross_y])
        under.append([x + (intake if x > placement else 0), depth])
    # Align the joined seam at the armhole end and at a balance notch.
    join_width = above[-2][0]
    balance = join_width * 0.65
    upper_marks = [_mark("notch", "Raccord dos", (balance, y), (balance, y - 0.65))]
    lower_marks = [_mark("notch", "Raccord dos", (balance + intake, y), (balance + intake, y + 0.65))]
    for mark in panel["marks"]:
        top = _crop_mark(mark["points"], 1, y, True)
        bottom = _crop_mark(mark["points"], 1, y, False)
        if top:
            upper_marks.append({**mark, "points": top})
        if bottom:
            # A mark above the box pleat belongs to the yoke. Below it, the two
            # sections reconnect once the extra fabric is folded.
            for direction in (True, False):
                if not direction and all(pt[0] <= placement for pt in bottom):
                    continue
                part = _crop_mark(bottom, 0, placement, direction)
                if part:
                    dx = 0 if direction else intake
                    lower_marks.append({**mark, "points": [[x + dx, h] for x, h in part]})
    fold_guide = min(10, (style["frontLength"] - y) * 0.27)
    for x, label in [
        (placement, "C"),
        (placement + intake / 2, "B"),
        (placement + intake, "A"),
    ]:
        lower_marks.append(_mark("fold", label, (x, y), (x, y + fold_guide)))
    style["backPleatOffset"] = placement
    folded = panel["fold"]
    yoke = _template(
        "back-yoke",
        "Empiècement dos",
        above,
        allowance,
        upper_marks,
        qty=2 if folded else 4,
        fold=folded,
        pair=not folded,
    )
    lower = _template(
        "back",
        "Dos sous empiècement",
        under,
        allowance,
        lower_marks,
        fold=folded,
        pair=not folded,
        edges={i: hem for i in range(hem_first, len(under) - 1)},
    )
    return yoke, lower


def _cuffed_sleeve(pieces, style, left, cap, marks, m, allowance):
    """Build a real bound wrist slit and match the sleeve to its button cuff."""
    child_scale = m["height"] / 168
    cuff = style["cuffHeight"]
    circumference = style["cuffCircumference"]
    extension = min(2.5, max(1.7, 2.3 * child_scale))
    takeup = style["wristOpening"] - circumference
    half = style["wristOpening"] / 2
    bottom = style["sleeveLength"] - cuff
    if bottom < cap[-1][1] + 6:
        raise ValueError(
            "La manche doit dépasser l’emmanchure et laisser assez de place pour la fente du poignet."
        )
    slit = min(11 * child_scale, (bottom - cap[-1][1]) * 0.47)
    slit_x = half * 0.55
    marks.append(_mark("slit", "Fente de poignet côté dos", (slit_x, bottom), (slit_x, bottom - slit)))
    if style["cuffFinish"] == "gathers":
        start, end = -half + 2, slit_x - 1
        marks.append(
            _mark(
                "gather",
                "Fronces",
                (start, bottom),
                (start, bottom - 0.65),
                (end, bottom - 0.65),
                (end, bottom),
            )
        )
        # Bow the lower sleeve slightly outward to keep fullness above the narrow cuff.
        top_x, top_y = cap[-1]
        span = bottom - top_y
        side = _curve(
            (top_x, top_y),
            (top_x + 0.035 * span, top_y + 0.35 * span),
            (half + 0.075 * span, bottom - 0.20 * span),
            (half, bottom),
        )
        outline = left + cap[1:] + side[1:] + [(-x, y) for x, y in reversed(side[1:])]
    else:
        for x in (-half * 0.40, half * 0.14):
            to = x + takeup / 2
            marks.append(
                _mark(
                    "fold",
                    "Plier vers la fente",
                    (x, bottom),
                    (x, bottom - 2.5),
                    (to, bottom - 2.5),
                    (to, bottom),
                )
            )
        outline = left + cap[1:] + [(half, bottom), (-half, bottom)]
    pieces.append(_template("sleeve", "Manche à fente de poignet", outline, allowance, marks, pair=True))
    width = circumference + extension
    cuff_marks = [
        _mark("fold", "Repli du poignet", (0, cuff), (width, cuff)),
        _mark("notch", "Fin de croisure", (circumference, 0), (circumference, 0.65)),
        _mark("button", "Bouton de poignet", (extension / 2, cuff / 2)),
        _mark(
            "buttonhole",
            "Boutonnière 14 mm",
            (width - extension / 2 - 0.7, cuff / 2),
            (width - extension / 2 + 0.7, cuff / 2),
        ),
    ]
    pieces.append(_rectangle("cuff", "Poignet boutonné", width, 2 * cuff, allowance, cuff_marks, pair=True))
    binding = _rectangle(
        "cuff-binding", "Bordure de fente de manche", 2.8, 2 * slit + 1, allowance, [], qty=2
    )
    pieces.append(binding)


def _shirt(project, m, s, profile, allowance, hem):
    child = profile == "enfant"
    model = SHIRT_MODELS.get(project.get("patternId"))
    lengths = model["length"] if model else {"femme": 65, "homme": 72, "enfant": 51}
    length = _number(s, "length", lengths[profile], 25, 120, "La longueur de chemise")
    ease = _number(
        s, "ease", model["ease"][child] if model else (8 if child else 12), 3, 40, "L’aisance de poitrine"
    )
    hip_ease = _number(s, "hipEase", model["hipEase"][child] if model else 6, 2, 45, "L’aisance au bassin")
    flare = _number(s, "flare", 0, -12, 30, "L’évasement du bas de chemise")
    chest, hip = m["chest"] + ease, m["hip"] + hip_ease
    waist = max(m["waist"] + ease, chest * 0.92)
    # Scale the front and back neck curves so the complete sewn neckline matches the collar exactly.
    neck = m["neck"] + 1.5

    def neckline(width, depth_ratio):
        depth = width * depth_ratio
        return _curve((0, depth), (0.47 * width, depth), (0.79 * width, 0.67 * depth), (width, 0))

    neck_width = neck / (2 * (_length(neckline(1, 0.97)) + _length(neckline(1, 0.30))))
    shoulder = m["shoulder"] / 2
    shoulder_drop = max(2.2, m["shoulder"] * 0.079)
    if "shoulderSlope" in m:
        shoulder_drop = (shoulder - neck_width) * math.tan(math.radians(m["shoulderSlope"]))
    estimated_waist_depth = m["height"] * 0.25
    waist_depth = m.get("hpsToWaistBack", estimated_waist_depth)
    estimated_armhole_depth = m["chest"] * 0.12 + m["height"] * 0.057
    armhole_y = waist_depth - m.get("waistToArmpit", estimated_waist_depth - estimated_armhole_depth)
    if armhole_y < shoulder_drop + 4:
        raise ValueError("Vérifiez la pente d’épaule, la longueur du dos et la hauteur taille-aisselle. L’emmanchure doit descendre sous l’épaule.")
    style = {}
    if model:
        pointed = model["collar"] == "point"
        scale = min(1.18, max(0.65, m["height"] / 168))
        extension = (4 if pointed else 0.65) * scale
        base_shoulder = math.hypot(shoulder - neck_width, shoulder_drop)
        shoulder += extension
        shoulder_drop += extension * 0.43
        added_shoulder = math.hypot(shoulder - neck_width, shoulder_drop) - base_shoulder
        armhole_y += (2.5 if pointed else 1.2) * scale
        wrist = m["wrist"] + (2 if child else 3)
        style = dict(
            collar=model["collar"],
            shoulderExtension=extension,
            shoulderDrop=shoulder_drop,
            cuffHeight=(7 if pointed else 2.8) * scale,
            cuffCircumference=wrist,
            wristOpening=wrist + (5 if pointed else 13) * scale,
            sleeveLength=m["armLength"] - added_shoulder,
            cuffFinish="pleats" if pointed else "gathers",
            sideHemLift=(5.5 if pointed else 2.7) * scale,
            backHemDrop=(4 if pointed else 1.2) * scale,
            backPleatIntake=(7 if pointed else 4.5) * scale,
            yokeDepth=armhole_y * 0.50,
            frontLength=length,
        )
    if not neck_width + 2 < shoulder < chest / 4 + 1:
        raise ValueError("Vérifiez la carrure par rapport au cou et à la poitrine de la chemise.")
    side_length = length - style.get("sideHemLift", 0)
    waist_y = min(side_length - 5, max(armhole_y + 4, waist_depth))
    if length < armhole_y + hem + 8 or waist_y <= armhole_y + 1:
        raise ValueError("La chemise doit dépasser l’emmanchure et laisser de la place à l’ourlet.")
    hip_y = min(side_length, waist_y + m["hipDepth"])
    armhole = _curve(
        (shoulder, shoulder_drop),
        (shoulder - 0.3, armhole_y * 0.60),
        (shoulder - 1, armhole_y - 0.7),
        (chest / 4, armhole_y),
    )
    pieces = []
    instructions = [
        "Reporter les crans et les lignes de couture. Bâtir une toile pour vérifier l’encolure, la carrure et l’amplitude du bras."
    ]
    if model:
        instructions.extend(
            [
                "Sous l’empiècement dos, rabattre chaque arête A sur la ligne C en formant le creux en B. Bâtir au bord supérieur et faire coïncider les crans de raccord.",
                "Prendre le dos plissé entre les deux empiècements, piquer, retourner et repasser.",
            ]
        )
    supplies = ["Toile de coton peu extensible", "Entoilage fin pour un col et un pied de col"]
    starts = {"left": armhole_y, "right": armhole_y}
    necklines = {}
    for pid, name, ratio, notch_fraction in (
        ("front", "Devant de chemise", 0.97, 0.60),
        ("back", "Dos de chemise", 0.30, 0.48),
    ):
        line = neckline(neck_width, ratio)
        necklines[pid] = _length(line)
        starts[pid] = line[0][1]
        body_hem = (hip + flare) / 4
        side = [(waist / 4, waist_y)]
        if hip_y < side_length - 0.5:
            side.append((hip / 4, hip_y))
        center_hem = length + (style.get("backHemDrop", 0) if pid == "back" else 0)
        if model:
            # The front and back meet at precisely the same side-seam height.
            hemline = _curve(
                (body_hem, side_length),
                (body_hem * 0.77, side_length),
                (body_hem * 0.50, center_hem),
                (0, center_hem),
            )
        else:
            hemline = [(body_hem, length), (0, length)]
        hem_start = len(line) + len(armhole) + len(side)
        seam = [*line, *armhole, *side, *hemline]
        folded = not requires_center_seam(project, pid)
        marks = [_seam_notch(armhole, notch_fraction, "Manche devant" if pid == "front" else "Manche dos")]
        pieces.append(
            _template(
                pid,
                name,
                seam,
                allowance,
                marks,
                fold=folded,
                pair=not folded,
                edges={i: hem for i in range(hem_start, len(seam) - 1)},
            )
        )
        pieces[-1]["stitchRanges"] = {
            "neck": [0, len(line) - 1],
            "armhole": [len(line), len(line) + len(armhole) - 1],
            "side": [len(line) + len(armhole) - 1, hem_start],
        }
    panels = pieces.copy()
    patch = None
    if _enabled(s, "pocket"):
        pw = min(13, chest * 0.105)
        if not s.get("patchPocket") and waist_y - armhole_y < pw * 0.90:
            raise ValueError("Allongez la chemise pour placer les poches.")
        patch = _pocket(panels[0], chest / 8 - pw / 2, armhole_y + 1, pw, pw * 1.08, allowance,
                        pieces, instructions, s, armhole_y * .52, side_length - hem - .5)
    # Distribute any requested sleeve-head ease equally between front and back.
    run = _length(armhole)
    cap_ease = _number(s, "sleeveCapEase", 0, 0, 4, "L’embu de tête de manche")
    half_sleeve = 0.76 * run
    if "biceps" in m:
        arm_ease = (12 if project.get("patternId") == "overshirt" else 8) * (0.72 if child else 1)
        half_sleeve = (m["biceps"] + arm_ease) / 2
        if half_sleeve >= run - 0.3:
            raise ValueError("Le tour de bras et son aisance dépassent la place disponible dans l’emmanchure. Vérifiez le tour de bras et la hauteur taille-aisselle.")

    def half_cap(height):
        return _curve((0, 0), (half_sleeve * 0.42, 0), (half_sleeve * 0.61, height), (half_sleeve, height))

    cap_height = _solve_length(lambda y: _length(half_cap(y)), run + cap_ease / 2, 0, run + cap_ease / 2)
    cap = half_cap(cap_height)
    arm = m["armLength"]
    if arm < cap_height + hem + 4:
        raise ValueError("La longueur de bras est insuffisante pour cette tête de manche.")
    half_wrist = min(half_sleeve * 0.90, max(8.5, m["neck"] * 0.31))
    if not model and "wrist" in m:
        half_wrist = (m["wrist"] + (4 if child else 6)) / 2
        if half_wrist >= half_sleeve:
            raise ValueError("Le poignet doit être plus étroit que le haut de la manche.")
    left = [(-x, y) for x, y in reversed(cap)]
    sleeve = left + cap[1:] + [(half_wrist, arm), (-half_wrist, arm)]
    sleeve_marks = [
        _mark("notch", "Épaule", (0, 0), (0, 0.75)),
        # Reserve ease above the front/back balance marks. The underarm
        # sections sew one-to-one, without drawing up the lower armhole.
        _seam_notch(left, run * .40 / _length(left), "Devant"),
        _seam_notch(cap, (run * .48 + cap_ease / 2) / _length(cap), "Dos"),
    ]
    if model:
        _cuffed_sleeve(pieces, style, left, cap, sleeve_marks, m, allowance)
        supplies.extend(["2 boutons de poignet de 12 mm", "Entoilage de poignets"])
    else:
        pieces.append(
            _template("sleeve", "Manche longue", sleeve, allowance, sleeve_marks, pair=True, edges={-2: hem})
        )
    sleeve_piece = next(p for p in pieces if p["id"] == "sleeve")
    crown = len(left) - 1
    sleeve_piece["stitchRanges"] = {"frontCap": [crown, 0], "backCap": [crown, crown + len(cap) - 1]}
    # A rectangular straight stand meets the sewn neckline. The upper collar stops
    # slightly before each end of the stand to allow the front tips to turn.
    stand_h = min(3, max(2, neck * 0.069))
    if model and model["collar"] == "band":
        stand_h = min(2.7, max(1.65, neck * 0.058))
        supplies[1] = "Entoilage fin pour le col officier"
    half = neck / 2
    front_open = requires_center_seam(project, "front")
    back_open = requires_center_seam(project, "back")
    # Keep a decorative front button row clear of a neck slit. If the back
    # opens, split the collar at center back while retaining the points in front.
    row_on_front = (
        _enabled(s, "buttons", True) and s.get("buttonConfig", {}).get("position", "front") == "front"
    )
    neck_at_back = not front_open and (back_open or row_on_front)
    shoulder_notch = necklines["front" if neck_at_back else "back"]
    stand_marks = [_mark("notch", "Épaule", (shoulder_notch, stand_h), (shoulder_notch, stand_h - 0.6))]
    collar_start = 0.8 if neck_at_back else half - 0.8
    band_collar = model and model["collar"] == "band"
    if band_collar:
        rounded = _curve((half - 1.1, 0), (half - 0.4, 0), (half, 0.28), (half, stand_h * 0.66))
        stand = [(0, 0), *rounded, (half, stand_h), (0, stand_h)]
        pieces.append(
            _template("stand", "Col officier arrondi", stand, allowance, stand_marks, qty=2, fold=True)
        )
    else:
        stand_marks.append(_mark("notch", "Pointe devant", (collar_start, 0), (collar_start, 0.55)))
        pieces.append(
            _rectangle("stand", "Pied de col", half, stand_h, allowance, stand_marks, qty=2, fold=True)
        )
    stand_piece = pieces[-1]
    last = len(stand_piece["seam"]) - 1
    stand_piece["stitchRanges"] = {"foot": [last, last - 1]}
    if not band_collar:
        stand_piece["stitchRanges"]["top"] = [0, 1]
    stand_piece["foldAtFront"] = neck_at_back
    leaf_length = half - 0.8
    leaf_h = stand_h * 1.65
    if model:
        style.update(standHeight=stand_h, collarHeight=0 if band_collar else leaf_h)
    if not band_collar:
        leaf = [(0, 0), (leaf_length + 1.5, -1), (leaf_length, leaf_h), (0, leaf_h)]
        back_shoulder = necklines["back"]
        leaf_marks = [_mark("notch", "Épaule", (back_shoulder, leaf_h), (back_shoulder, leaf_h - 0.6))]
        pieces.append(
            _template(
                "collar",
                "Col à pointes",
                leaf,
                allowance,
                leaf_marks,
                qty=4 if neck_at_back else 2,
                fold=not neck_at_back,
                pair=neck_at_back,
            )
        )
    if not (front_open or back_open):
        pid = "back" if neck_at_back else "front"
        panel = panels[1] if neck_at_back else panels[0]
        slit = min(15, length * 0.24, m["neck"] * 0.35)
        cy = starts[pid]
        panel["marks"].append(_mark("slit", "Fente d’encolure", (0, cy), (0, cy + slit)))
        supplies.append(f"Biais fin pour la fente d’encolure, prévoir {math.ceil(2 * slit + 5)} cm")
        location = "dos" if neck_at_back else "devant"
        instructions.append(
            f"Ouvrir le milieu {location} sur la ligne de fente. Border les deux bords d’un biais fin et renforcer la pointe."
        )
    neck_finish = (
        "Finir séparément les extrémités du col au milieu dos, en gardant l’ouverture libre. Positionner les pointes vers le devant et monter le pied, extrémités à l’ouverture dos."
        if neck_at_back
        else "Monter le pied, extrémités au milieu devant."
    )
    instructions.append(
        "Fermer les épaules avec les deux épaisseurs d’empiècement. Monter chaque manche à plat, tête au cran d’épaule, en raccordant les crans devant et dos."
        if model
        else "Piquer les épaules. Monter chaque manche à plat, tête au cran d’épaule, en raccordant les crans devant et dos."
    )
    fasteners = apply_fastenings(
        project,
        pieces,
        supplies,
        instructions,
        allowance,
        band_height=0,
        usable_length={
            "front": length,
            "back": length + style.get("backHemDrop", 0),
            "left": side_length,
            "right": side_length,
        },
        start_depths=starts,
    )
    instructions.append("Fermer les dessous de manche et les côtés en respectant les ouvertures repérées.")
    if band_collar:
        instructions.append(
            "Entoiler un col officier. Piquer les deux épaisseurs sur le haut et les bouts arrondis, dégarnir et retourner. Poser la base sur l’encolure, crans aux épaules et extrémités à l’ouverture, rabattre l’intérieur et surpiquer."
        )
    else:
        instructions.extend(
            [
                "Entoiler un col et un pied. Piquer les deux cols sur les bords extérieurs, dégarnir les pointes et retourner. Prendre le bord droit du col entre les pieds, aux crans de fin de col.",
                neck_finish + " Faire coïncider les crans d’épaule, rabattre le pied intérieur et surpiquer.",
            ]
        )
    if model:
        yoke, lower = _shirt_yoke(panels[1], style, allowance, hem, hem_start)
        # Walk the rear armhole across the yoke join, with the box pleat folded.
        upper_end = len(yoke["seam"]) - 2
        underarm = [armhole[-1][0] + style["backPleatIntake"] / 2, armhole[-1][1]]
        lower_end = min(range(len(lower["seam"])), key=lambda i: math.dist(underarm, lower["seam"][i]))
        yoke["stitchRanges"] = {"neck": [0, len(line) - 1], "armhole": [len(line), upper_end]}
        lower["stitchRanges"] = {"armhole": [1, lower_end], "side": [lower_end, lower_end + len(side) + 1]}
        pieces[1:2] = [yoke, lower]
        wrist_step = (
            "Former les deux plis vers la fente de poignet aux repères."
            if style["cuffFinish"] == "pleats"
            else "Passer deux fils de fronces entre les crans et répartir la largeur de manche jusqu’au cran de croisure du poignet."
        )
        instructions.extend(
            [
                "Ouvrir les fentes de manche et les border avec les bandes, en renforçant leur pointe.",
                wrist_step
                + " Entoiler un côté du poignet. Monter le poignet en réservant sa croisure libre. Le replier, finir ses extrémités, poser le bouton et broder la boutonnière suivant les repères.",
                f"Essayer puis piquer l’ourlet arrondi de {hem:g} cm en deux replis fins.",
            ]
        )
    else:
        instructions.append(
            f"Essayer la chemise, puis piquer les ourlets du corps et des manches de {hem:g} cm."
        )
    return dict(
        style={**style, "shoulderDrop": shoulder_drop, "sleeveBicep": 2 * half_sleeve,
               "wristOpening": style.get("wristOpening", 2 * half_wrist)},
        **({"patternId": project["patternId"]} if model else {}),
        **({"patchPocket": patch} if patch else {}),
        pieces=pieces,
        panels=panels,
        supplies=supplies,
        instructions=instructions,
        fasteners=fasteners,
        garmentName=model["name"] if model else "Chemise",
        finishedChest=chest,
        finishedWaist=waist,
        finishedHip=hip,
        hemCircumference=hip + flare,
        hipY=hip_y,
        bodyLength=length,
        waistbandHeight=0,
        slitHeight=0,
        length=length,
        waistY=waist_y,
        armholeDepth=armhole_y,
        sleeveCapHeight=cap_height,
    )


def _waistbands(pieces, project, cloth_waist, front_quarter, band, allowance, elastic, loops):
    # Distances around the sewn waist, starting at center front, turning right.
    locations = {
        "front": 0,
        "right": front_quarter,
        "back": cloth_waist / 2,
        "left": cloth_waist - front_quarter,
    }
    openings = [key for key in locations if requires_center_seam(project, key)]
    starts = openings or ["front"]
    for i, place in enumerate(starts):
        following = starts[(i + 1) % len(starts)]
        arc = (locations[following] - locations[place]) % cloth_waist if len(starts) > 1 else cloth_waist
        length = arc + (0 if elastic else 3)
        marks = [_mark("fold", "Pli ceinture", (band, 0), (band, length))]
        for location, distance in locations.items():
            at = (distance - locations[place]) % cloth_waist
            if 0 < at < arc:
                marks.append(_mark("notch", PLACES[location], (0, at), (0.65, at)))
        if not elastic:
            marks.append(_mark("notch", "Fin de croisure", (0, arc), (2 * band, arc)))
        if loops:
            # Spread five belt loops around the waist, keeping them off the ends.
            for j in range(5):
                at = ((j + 0.5) * cloth_waist / 5 - locations[place]) % cloth_waist
                if at < arc:
                    at = max(1.2, min(arc - 1.2, at))
                    marks.append(_mark("notch", "Passant", (0, at), (0.7, at)))
        name = f"Ceinture · {PLACES[place]} vers {PLACES[following]}" if len(openings) > 1 else "Ceinture"
        piece_id = f"waistband-{place}" if len(openings) > 1 else "waistband"
        pieces.append(_rectangle(piece_id, name, 2 * band, length, allowance, marks))
    if loops:
        pieces.append(
            _rectangle(
                "loops",
                "Passant",
                2,
                band + 2,
                allowance,
                [_mark("fold", "Pli", (1, 0), (1, band + 2))],
                qty=5,
            )
        )
    return len(openings)


def _trousers(project, m, s, profile, allowance, hem, *, style_fit=None):
    band = (style_fit["band"] if style_fit else 3.0) if _enabled(s, "waistband", True) else 0.0
    rise, inseam = m["rise"], m["inseam"]
    length = _number(s, "length", rise + inseam, 30, 155, "La longueur extérieure du pantalon")
    waist = m["waist"] + _number(s, "ease", 4, 0, 30, "L’aisance à la taille")
    wide = project.get("patternId") == "wide-trousers"
    hip = m["hip"] + _number(s, "hipEase", 10 if wide else 6, 2, 45, "L’aisance au bassin")
    flare = _number(s, "flare", 0, -16, 30, "L’ampleur du bas de jambe")
    elastic = not has_waist_opening(project)
    # With an elasticated waist the woven edge must pass the hip before gathering.
    cloth_waist = max(waist, hip) if elastic else waist
    if elastic and not band:
        raise ValueError("Activez la ceinture élastiquée ou ajoutez une ouverture fonctionnelle au pantalon.")
    loops = _enabled(s, "loops")
    if loops and not band:
        raise ValueError("Activez la ceinture pour y ajouter des passants.")
    leg_run = length - rise
    if leg_run <= hem + 7:
        raise ValueError("La longueur du pantalon doit dépasser le montant et laisser la place à l’ourlet.")
    hip_y = min(rise * 0.76, m["hipDepth"]) - band
    finished_thigh = max(m["thigh"] + (4 if profile == "enfant" else 6), hip * 0.55)
    hem_circ = max(24, min(58, 0.66 * (m["thigh"] + 6))) + flare
    if wide:
        finished_thigh = max(m["thigh"] + (9 if profile == "enfant" else 13), hip * 0.61)
        hem_circ = finished_thigh * 0.88 + flare
    if style_fit:
        thigh_ease = style_fit["thighEase"] * (0.72 if profile == "enfant" else 1)
        finished_thigh = max(m["thigh"] + thigh_ease, hip * style_fit["minThigh"])
        hem_circ = finished_thigh * style_fit["hemRatio"] + flare
    model_id = project.get("patternId")
    scale = 0.72 if profile == "enfant" else 1.0
    if "ankle" in m:
        ankle_ease = {"five-pocket-jeans": 15, "chinos": 12, "dress-trousers": 18, "wide-trousers": 28}.get(model_id, 14)
        hem_circ = m["ankle"] + scale * ankle_ease + flare
    knee_circ = finished_thigh + 0.76 * (hem_circ - finished_thigh)
    if "knee" in m:
        knee_ease = {"five-pocket-jeans": 6, "chinos": 8, "dress-trousers": 11, "wide-trousers": 18}.get(model_id, 8)
        knee_circ = m["knee"] + scale * knee_ease
    measured_knee = m.get("crotchToKnee")
    if measured_knee is not None and measured_knee >= inseam:
        raise ValueError("La distance de l’entrejambe au genou doit être inférieure à l’entrejambe complète.")
    cropped = measured_knee is not None and measured_knee >= leg_run
    if cropped:
        # The hem intersects the upper leg before the anatomical knee.
        hem_circ = finished_thigh + (knee_circ - finished_thigh) * leg_run / measured_knee
        knee_circ = (finished_thigh + hem_circ) * 0.5
    if hem_circ < max(16, m["thigh"] * 0.36) or hem_circ > finished_thigh * 1.55:
        raise ValueError("L’ampleur du bas de jambe est incompatible avec le tour de cuisse.")
    # Use the same taper on each panel, so the front and back inseams and
    # side seams have matching lengths. A larger portion of the thigh is behind.
    taper = (finished_thigh - hem_circ) / 4
    knee_taper = (finished_thigh - knee_circ) / 4
    lower_taper = taper - knee_taper
    knee_fraction = 0.5 if cropped else min(0.72, max(0.27, 0.53 * inseam / leg_run))

    def inseam_length(drop):
        return math.hypot(knee_taper, knee_fraction * drop) + math.hypot(
            lower_taper, (1 - knee_fraction) * drop
        )

    if inseam_length(0) >= leg_run:
        raise ValueError("La longueur d’entrejambe est trop courte pour cette ampleur de jambe.")
    if measured_knee is not None and not cropped:
        lower_length = leg_run - measured_knee
        if measured_knee <= abs(knee_taper) or lower_length <= abs(lower_taper):
            raise ValueError("La distance entre le genou et l’ourlet est insuffisante pour ces largeurs de jambe.")
        upper_drop = math.sqrt(measured_knee ** 2 - knee_taper ** 2)
        drop = upper_drop + math.sqrt(lower_length ** 2 - lower_taper ** 2)
        knee_fraction = upper_drop / drop
    else:
        drop = _solve_length(inseam_length, leg_run, 0, leg_run)
    body = length - band
    crotch_y = body - drop
    if hip_y < 2 or hip_y + 1.5 >= crotch_y:
        raise ValueError("Vérifiez les hauteurs de bassin et de montant.")
    knee_y = crotch_y + knee_fraction * drop
    dart = 0 if elastic else min(2.8, max(0, (hip - waist) * 0.085))
    if dart < 0.6:
        dart = 0
    front_intake = dart
    if style_fit:
        front_intake = min(4, hip * 0.032) if style_fit["pleated"] else 0
    # Keep the same side-seam contour on both legs, even with a flat front
    # and a dart in the back or with a pleated front. Transfer the balance
    # to the front/back waistband arcs after closing the intakes.
    raw_intake = (front_intake + dart) / 2
    half_extension = (finished_thigh - hip / 2) / 2
    seat_split = max(0, min(1.8, half_extension * 0.35, half_extension - 2.5))
    panels, pieces = [], []
    instructions = [
        "Reporter les crans de bassin et de genou, la ligne de taille et les repères de fermeture. Bâtir une toile et vérifier la hauteur de fourche assis."
    ]
    supplies = ["Toile de coton peu extensible"]
    if dart:
        instructions.append(
            "Piquer les pinces et les presser vers le milieu. Mesurer la taille après avoir fermé toutes les pinces."
        )
    starts = {"front": 0.0, "back": 0.0, "left": 0.0, "right": 0.0}
    level = "Jambe" if cropped else "Genou"
    for pid, name, sign in (("front", "Jambe devant", -1), ("back", "Jambe dos", 1)):
        # Raising the back at the seat adds coverage, while retaining the exact waist seam length.
        seat_lift = min(3, rise * 0.085) if pid == "back" else 0.0
        delta = sign * min(1, hip * 0.008)
        raw_waist = cloth_waist / 4 + delta + raw_intake
        wx = raw_waist
        center = wx - math.sqrt(raw_waist**2 - seat_lift**2)
        side = hip / 4 + delta
        ext = half_extension + sign * seat_split
        inner = -ext
        outer_hem = side - taper
        inner_hem = inner + taper
        outer_knee = side - knee_taper
        inner_knee = inner + knee_taper
        # Smooth quarter hip to waist, and a separate J-shaped crotch to the center seam.
        upper_side = _curve((wx, 0), (wx, hip_y * 0.4), (side, hip_y * 0.68), (side, hip_y))
        hook_top = max(hip_y, crotch_y - 1.1 * ext)
        hook = _curve(
            (inner, crotch_y),
            (inner + 0.5523 * ext, crotch_y),
            (0, hook_top + 0.5523 * (crotch_y - hook_top)),
            (0, hook_top),
        )
        if hook_top > hip_y:
            hook.append((0, hip_y))
        seam = [
            (center, -seat_lift),
            *upper_side,
            (side, crotch_y),
            (outer_knee, knee_y),
            (outer_hem, body),
            (inner_hem, body),
            (inner_knee, knee_y),
            *hook,
        ]
        hem_index = 1 + len(upper_side) + 2
        marks = [
            _mark("notch", "Bassin", (side - 0.6, hip_y), (side, hip_y)),
            _mark("notch", level + " côté", (outer_knee - 0.6, knee_y), (outer_knee, knee_y)),
            _mark("notch", level + " intérieur", (inner_knee, knee_y), (inner_knee + 0.6, knee_y)),
        ]
        intake = front_intake if pid == "front" else dart
        if intake:
            # Measure dart intake on the sloped waist, not its horizontal projection.
            axis = 0.48 if pid == "front" else 0.52

            def waist_point(f):
                return (center + (wx - center) * f, -seat_lift * (1 - f))

            spread = intake / (2 * raw_waist)
            tip = waist_point(axis)
            marks.append(
                _mark(
                    "dart",
                    "Pince",
                    waist_point(axis - spread),
                    (tip[0], tip[1] + hip_y * (0.60 if sign == -1 else 0.78)),
                    waist_point(axis + spread),
                )
            )
        piece = _template(pid, name, seam, allowance, marks, pair=True, edges={hem_index: hem})
        piece["stitchRanges"] = {"side": [1, hem_index], "inseam": [hem_index + 1, hem_index + 3]}
        # Put the straight grain down the center of the leg, beyond the crotch.
        gx = (outer_hem + inner_hem) / 2
        piece["grain"] = [[gx, crotch_y + drop * 0.20], [gx, crotch_y + drop * 0.80]]
        panels.append(piece)
        pieces.append(piece)
        if pid == "back":
            starts["back"] = -seat_lift
    patch = None
    if _enabled(s, "pocket"):
        pw = min(14, hip * 0.122)
        patch = _pocket(
            panels[1],
            hip / 8 - pw / 2,
            max(3, hip_y * 0.48),
            pw,
            pw * 1.1,
            allowance,
            pieces,
            instructions,
            s, 1, min(body - hem - .5, crotch_y + .42 * leg_run),
        )
    instructions.append(
        "Assembler les devants aux dos par les entrejambes en raccordant les crans de genou. Bâtir les côtés et la fourche en laissant libres les segments d’ouverture."
    )
    opening_count = 0
    if band:
        front_quarter = cloth_waist / 4 - min(1, hip * 0.008) + (raw_intake - front_intake)
        opening_count = _waistbands(
            pieces, project, cloth_waist, front_quarter, band, allowance, elastic, loops
        )
    limits = {"front": crotch_y - 1, "back": crotch_y - 1, "left": body - hem, "right": body - hem}
    fasteners = apply_fastenings(
        project,
        pieces,
        supplies,
        instructions,
        allowance,
        band_height=band,
        usable_length=limits,
        button_limits=body,
        start_depths=starts,
    )
    instructions.append(
        "Essayer puis piquer les côtés et la fourche en dehors des ouvertures. Renforcer la couture de fourche et surfiler."
    )
    if band and elastic:
        supplies.append("Élastique de 2 cm à régler à l’essayage")
        instructions.append(
            "Fermer la ceinture en anneau, la plier et l’assembler au pantalon. Laisser un passage pour l’élastique, le régler à la taille à l’essayage, le fermer et refermer le passage."
        )
    elif band:
        supplies.extend(["Entoilage de ceinture", f"{opening_count} agrafe(s) de ceinture"])
        instructions.append(
            "Entoiler et poser chaque partie de ceinture en raccordant les crans de milieu et de côté. Réserver la croisure de 3 cm à son extrémité. Rabattre le bord intérieur, surpiquer et fixer une agrafe par ouverture."
        )
    else:
        supplies.append(f"Biais de taille, prévoir {math.ceil(cloth_waist + 5)} cm")
        instructions.append("Border la taille d’un biais et finir aux bords de l’ouverture.")
    if loops:
        instructions.append(
            "Fermer les cinq passants en tubes et les retourner. Replier les extrémités puis les fixer aux repères de ceinture."
        )
    instructions.append(
        f"Faire l’essayage avec les chaussures prévues. Replier et piquer chaque ourlet de {hem:g} cm."
    )
    return dict(
        **({"patchPocket": patch} if patch else {}),
        pieces=pieces,
        panels=panels,
        supplies=supplies,
        instructions=instructions,
        fasteners=fasteners,
        **({"patternId": "wide-trousers", "style": {"leg": "wide"}} if wide else {}),
        garmentName="Pantalon ample" if wide else "Pantalon",
        finishedWaist=waist,
        finishedHip=hip,
        finishedThigh=finished_thigh,
        finishedInseam=leg_run,
        crotchY=crotch_y,
        kneeY=knee_y,
        legBalanceCircumference=knee_circ,
        backRiseLift=-starts["back"],
        hemCircumference=hem_circ,
        hipY=hip_y,
        bodyLength=body,
        waistClothLength=cloth_waist,
        elasticWaist=elastic,
        waistbandHeight=band,
        slitHeight=0,
        length=length,
    )


def garment_pattern(project):
    garment = selected_garment(project)
    if garment == "custom":
        from .custom_pattern import custom_pattern
        return custom_pattern(project)
    from .fabric_zones import cloth_layouts
    from .shape_edits import validate_shape_edits
    from .trouser_styles import TROUSER_STYLES, draft_styled_trousers

    if garment == "skirt":
        raise ValueError("Utiliser le moteur de patron pour jupe.")
    profile = project.get("profile", "femme")
    if not isinstance(profile, str) or profile not in EXTRA_MEASURES:
        raise ValueError("Choisissez un mannequin femme, homme ou enfant.")
    measures, s = project.get("measures", {}), project.get("settings", {})
    if not isinstance(s, dict) or not isinstance(measures, dict):
        raise ValueError("Les mensurations et les réglages doivent être des objets.")
    base = {**PROFILE_MEASURES[profile], **EXTRA_MEASURES[profile]}
    m = {k: _number(measures, k, base[k], *lim) for k, lim in MEASURE_LIMITS.items()}
    allowance = _number(s, "allowance", 1, 0.3, 4, "La marge de couture")
    model_id = project.get("patternId")
    extra = {"shirt": ("shoulderSlope", "hpsToWaistBack", "waistToArmpit", "biceps", "wrist"),
             "dress": ("shoulderSlope", "hpsToWaistBack", "waistToArmpit"),
             "trousers": ("crotchToKnee", "knee", "ankle")}.get(garment, ())
    if model_id == "strapless-dress":
        extra += ("upperBust", "underBust", "hpsToBust")
    for key in extra:
        if key in measures:
            low, high, label = OPTIONAL[key]
            m[key] = _number(measures, key, None, low, high, label.capitalize(),
                             unit="°" if key == "shoulderSlope" else "cm")
    if model_id in SHIRT_MODELS:
        wrist = {"femme": 16, "homme": 18, "enfant": 13}[profile]
        m["wrist"] = _number(measures, "wrist", wrist, 8, 38, "Le tour de poignet")
    default_hem = 1 if model_id in SHIRT_MODELS else (2 if garment == "shirt" else 3)
    default_hem = {"five-pocket-jeans": 2, "dress-trousers": 4}.get(model_id, default_hem)
    fabric = _number(s, "fabricWidth", 140, 25, 350, "La laize")
    if garment in ("waistcoat", "jacket"):
        model_id = model_id or ("suit-jacket" if garment == "jacket" else "tailored-waistcoat")
        result = draft_tailoring({**project, "patternId": model_id}, m, s, profile, allowance)
        hem = result["hem"]
    else:
        hem = _number(s, "hem", default_hem, 0.5, 10, "La valeur d’ourlet")
        if garment == "dress":
            from .dresses import draft_dress
            draft = draft_dress
            model_id = model_id or "a-line-dress"
        else:
            draft = draft_styled_trousers if model_id in TROUSER_STYLES else (_shirt if garment == "shirt" else _trousers)
        result = draft(project, m, s, profile, allowance, hem)
    if garment == "trousers" and (s.get("fabricZones") or s.get("pieceFabrics") or s.get("shapeEdits")):
        from .trouser_sides import separate_legs
        validate_shape_edits(s)
        separate_legs(project, result, hem)
    from .seam_checks import check_assembly
    result["pieces"], result["seamChecks"] = check_assembly(result["pieces"], s, garment)
    fold = _enabled(s, "fabricFold", True)
    reserve = _number(s, "reserve", 0, 0, 100, "La réserve d’achat")
    groups = {}
    for piece in result["pieces"]:
        if "materialCuts" in piece:
            for cut in piece["materialCuts"]:
                placed = {**piece, "quantity": cut["quantity"], "pair": cut["pair"]}
                if cut.get("net"):
                    placed["points"] = piece["seam"]
                if cut.get("bias"):
                    angle = math.radians(cut["bias"])
                    c, t = math.cos(angle), math.sin(angle)
                    placed["points"] = [[x * c - y * t, x * t + y * c] for x, y in placed["points"]]
                groups.setdefault(cut["material"], []).append(placed)
        else:
            groups.setdefault(piece.get("material", "fabric"), []).append(piece)
    layout, other_cloths = cloth_layouts(project, groups, fabric, fold, reserve)
    if other_cloths:
        result["materialLayouts"] = other_cloths
    signature = [garment, profile, m, s]
    if model_id:
        signature.append(model_id)
    rev_data = json.dumps(signature, sort_keys=True, allow_nan=False, ensure_ascii=False).encode()
    result.update(
        garment=garment,
        unit="cm",
        layout=layout,
        revision=hashlib.sha256(rev_data).hexdigest()[:8].upper(),
        allowance=allowance,
        hem=hem,
    )
    return result
