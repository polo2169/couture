"""Original woven trouser drafts. All construction lines use the sewn dimensions in cm."""

import itertools
from math import atan2, cos, sin

from .fastenings import _config, _near_detail
from .garments import _curve, _enabled, _rectangle, _template, _trousers
from .guide_bas import _trousers as basic_trouser_steps
from .guide_fermetures import step
from .pattern import _inside, _mark, _width_at
from .patch_pockets import JEAN, panel_design, pocket_piece

TROUSER_STYLES = {
    "five-pocket-jeans": {
        "name": "Jean cinq poches",
        "fabric": "denim",
        "band": 4,
        "ease": 2,
        "hipEase": 4,
        "thighEase": 4,
        "minThigh": 0.54,
        "hemRatio": 0.68,
        "pleated": False,
    },
    "chinos": {
        "name": "Chino",
        "fabric": "twill",
        "band": 3.5,
        "ease": 3,
        "hipEase": 7,
        "thighEase": 7,
        "minThigh": 0.56,
        "hemRatio": 0.61,
        "pleated": False,
    },
    "dress-trousers": {
        "name": "Pantalon de costume à plis",
        "fabric": "suiting",
        "band": 3.5,
        "ease": 3,
        "hipEase": 9,
        "thighEase": 10,
        "minThigh": 0.58,
        "hemRatio": 0.73,
        "pleated": True,
    },
}
FABRICS = {
    "denim": "Denim tissé peu extensible, fil assorti et fil de surpiqûre",
    "twill": "Sergé de coton peu extensible",
    "suiting": "Gabardine ou lainage de costume tissé",
}


def _portion(side, start, end):
    """Part of the original side seam, retaining the exact intermediate vertices."""
    return [
        (_width_at(side, start), start),
        *[p for p in side if start + 1e-6 < p[1] < end - 1e-6],
        (_width_at(side, end), end),
    ]


def _side(panel):
    seam = panel["seam"]
    hem = max(y for _, y in seam)
    return seam[1 : next(i for i, p in enumerate(seam) if p[1] == hem) + 1]


def _clip_marks(marks, signed):
    """Clip transfer lines at a new panel edge. Keep hand and numbering of closures."""
    clipped = []
    for mark in marks:
        points = mark["points"]
        if all(signed(p) >= -1e-6 for p in points):
            clipped.append(mark)
            continue
        part = []
        for a, b in itertools.pairwise(points):
            sa, sb = signed(a), signed(b)
            if sa >= 0 and not part:
                part.append(a)
            if (sa >= 0) != (sb >= 0):
                low, high = 0, 1
                for _ in range(24):
                    t = (low + high) / 2
                    cross = [a[k] + t * (b[k] - a[k]) for k in (0, 1)]
                    if (signed(cross) >= 0) == (sa >= 0):
                        low = t
                    else:
                        high = t
                part.append(cross)
            if sb >= 0:
                part.append(b)
            elif part:
                clipped.append(dict(mark, points=part))
                part = []
        if part:
            clipped.append(dict(mark, points=part))
    return clipped


def _recut_leg(panel, outline, allowance, hem, marks, side_start):
    bottom = max(y for _, y in outline)
    hem_edge = next(i for i, p in enumerate(outline) if p[1] == bottom and outline[i + 1][1] == bottom)
    piece = _template(panel["id"], panel["name"], outline, allowance, marks, pair=True, edges={hem_edge: hem})
    piece["stitchRanges"] = {"side": [side_start, hem_edge], "inseam": [hem_edge + 1, hem_edge + 3]}
    piece["grain"] = panel["grain"]
    return piece


def _replace(result, part):
    index = next(i for i, old in enumerate(result["pieces"]) if old["id"] == part["id"])
    result["pieces"][index] = part


def _pocket_opening(start, end, curved):
    if not curved:
        return [start, end]
    dx, dy = end[0] - start[0], end[1] - start[1]
    return _curve(
        start, (start[0] + 0.08 * dx, start[1] + 0.73 * dy), (end[0] - 0.4 * dx, end[1] - 0.06 * dy), end
    )


def _clear_pocket_opening(draft, marks, region):
    for mark in marks:
        if mark["type"] == "placket" and mark["label"].startswith("Fente à ouvrir"):
            width = max(2.5, draft["fasteners"]["buttons"]["diameter"] + 1)
            if _near_detail(mark["points"], region, width / 2, closed=True):
                raise ValueError(
                    "La fente boutonnée empiète sur une poche. Décalez la rangée ou désactivez les poches."
                )


def _patch_buttons(garment_marks, contour, origin, right_only=False):
    """Transfer the exact decoration position onto the layer visible when worn."""
    on_patch = []
    for mark in list(garment_marks):
        if mark["type"] != "button" or right_only and not mark["label"].endswith("droite"):
            continue
        point = mark["points"][0]
        if _inside(point, contour):
            on_patch.append(dict(mark, points=[(point[0] - origin[0], point[1] - origin[1])]))
            garment_marks.remove(mark)
    return on_patch


def _front_pockets(result, jean, allowance, hem):
    front = result["pieces"][0]
    side = _side(front)
    waist = side[0][0]
    depth = min(16, result["hipY"] * 0.83)
    width = min(11, waist * (0.40 if jean else 0.30))
    top = (waist - width, 0)
    end = (_width_at(side, depth), depth)
    entry = _pocket_opening(top, end, jean)
    _clear_pocket_opening(result, front["marks"], [*entry, *reversed(_portion(side, 0, depth)[:-1])])
    style = result["style"]
    style["frontPocketOpening"] = entry
    bag_x = max(0.6, top[0] - max(2.5, width * 0.55))
    bag_depth = min(result["bodyLength"] - hem - 1, depth + min(13, result["finishedHip"] * 0.105))
    bottom = (_width_at(side, bag_depth), bag_depth)
    round_corner = _curve(
        bottom,
        (bottom[0] - 3, bag_depth + 1),
        (bag_x, bag_depth + 1),
        (bag_x, bag_depth - min(5, bag_depth * 0.19)),
    )
    bag_foot = [*round_corner, (bag_x, 0)]
    bag_outline = [*_portion(side, 0, bag_depth)[:-1], *bag_foot]
    lining = [*entry, *_portion(side, depth, bag_depth)[1:-1], *bag_foot]
    facing_depth = min(depth + max(2, width * 0.35), bag_depth - 1)
    facing_entry = _pocket_opening(
        (max(bag_x, top[0] - 2.8), 0), (_width_at(side, facing_depth), facing_depth), jean
    )
    upper_side = _portion(side, 0, depth)
    facing_shape = [*upper_side, *_portion(side, depth, facing_depth)[1:], *reversed(facing_entry[:-1])]
    signed = lambda p: max(p[1] - depth, _width_at(entry, min(depth, max(0, p[1]))) - p[0])
    kept = _clip_marks(front["marks"], signed)
    if jean:
        rivets = [(entry[i][0] - 0.55, entry[i][1] + 0.85) for i in (2, -3)]
        style["frontRivets"] = rivets
        kept.extend(_mark("rivet", "Rivet de poche", p) for p in rivets)
    transferred = _clip_marks(front["marks"], lambda p: -signed(p))
    corner_start = next(i for i, p in enumerate(side) if p[1] > depth + 1e-6) + 1
    outline = [front["seam"][0], *entry, *front["seam"][corner_start:]]
    _replace(result, _recut_leg(front, outline, allowance, hem, kept, len(entry)))
    bag_marks = [
        _mark("fold", "Position de la parementure", *facing_entry),
        *[m for m in transferred if m["type"] != "button"],
    ]
    facing_marks = [_mark("notch", "Ouverture de poche", *entry), *transferred]
    if jean:
        coin_w = min(7, width * 0.61)
        x = waist - coin_w - max(0.8, width * 0.1)
        y = max(0.9, depth * 0.13)
        coin_h = max(2.6, coin_w * 0.82)
        corners = [
            (x, y),
            (x + coin_w, y),
            (x + coin_w, y + coin_h - 0.6),
            (x + coin_w / 2, y + coin_h),
            (x, y + coin_h - 0.6),
        ]
        style["coinPocket"] = corners
        mark = _mark("notch", "Poche ticket · côté droit porté", *corners, corners[0])
        mark["hand"] = "droite"
        facing_marks.append(mark)
        coin = [(a - x, b - y) for a, b in corners]
        coin_marks = _patch_buttons(facing_marks, corners, (x, y), right_only=True)
        result["pieces"].append(
            _template("coin-pocket", "Poche ticket droite", coin, allowance, coin_marks, edges={0: 2})
        )
    facing = _template(
        "pocket-facing", "Parementure de poche devant", facing_shape, allowance, facing_marks, pair=True
    )
    facing["stitchRanges"] = {"side": [0, len(upper_side) - 1]}
    # The facing narrows toward its foot. Place a true vertical grain line
    # inside the common horizontal span of its upper and lower stations.
    stations = [depth * 0.12, depth * 0.46]
    fx = (max(_width_at(facing_entry, y) for y in stations) + min(_width_at(side, y) for y in stations)) / 2
    facing["grain"] = [[fx, y] for y in stations]
    result["pieces"].extend(
        [
            _template("pocket-entry-bag", "Sac de poche · côté ouverture", lining, allowance, [], pair=True),
            _template(
                "pocket-stay", "Fond de poche · côté corps", bag_outline, allowance, bag_marks, pair=True
            ),
            facing,
        ]
    )


def _jean_yoke(result, allowance, hem):
    """Close the rear dart in the yoke at the joining seam, as on the sewn jeans."""
    back = result["panels"][1]
    side = _side(back)
    wc, ws = back["seam"][:2]
    sy = result["hipY"] * 0.24
    cy = result["hipY"] * 0.56
    # The centre rises at the waist; interpolate its real seam at the yoke level.
    bottom_centre = back["seam"][-1]
    cx = wc[0] + (bottom_centre[0] - wc[0]) * (cy - wc[1]) / (bottom_centre[1] - wc[1])
    centre, outer = (cx, cy), (_width_at(side, sy), sy)
    slope = (sy - cy) / (outer[0] - cx)
    above = lambda p: cy + slope * (p[0] - cx) - p[1]
    darts = [m for m in back["marks"] if m["type"] == "dart"]
    marks = [m for m in back["marks"] if m["type"] != "dart"]
    upper_side = _portion(side, 0, sy)
    top_marks = _clip_marks(marks, above)
    low_marks = _clip_marks(marks, lambda p: -above(p))
    join = [centre, outer]
    yoke = [wc, *upper_side, centre]
    if darts:
        left, _, right = darts[0]["points"]
        mid = [(a + b) / 2 for a, b in zip(left, right)]
        tilt = (ws[1] - wc[1]) / (ws[0] - wc[0])
        run = above(mid) / (1 + slope * tilt)
        apex = (mid[0] - tilt * run, mid[1] + run)
        angle = atan2(left[1] - apex[1], left[0] - apex[0]) - atan2(right[1] - apex[1], right[0] - apex[0])

        def rotate(p):
            x, y = p[0] - apex[0], p[1] - apex[1]
            return (apex[0] + cos(angle) * x - sin(angle) * y, apex[1] + sin(angle) * x + cos(angle) * y)

        def side_of_dart(p):
            return p[0] > mid[0] - tilt * (p[1] - mid[1])

        yoke = [wc, left, *[rotate(p) for p in upper_side], apex, centre]
        top_marks = [
            dict(m, points=[rotate(p) if side_of_dart(p) else p for p in m["points"]]) for m in top_marks
        ]
        join.insert(1, apex)
    else:
        apex = [(a + b) / 2 for a, b in zip(centre, outer)]
    top_marks.append(_mark("notch", "Raccord empiècement", apex, (apex[0], apex[1] - 0.55)))
    low_marks.append(_mark("notch", "Raccord empiècement", apex, (apex[0], apex[1] + 0.55)))
    leg_index = next(i for i, p in enumerate(side) if p[1] > sy + 1e-6) + 1
    lower = [*join, *back["seam"][leg_index:]]
    _replace(result, _recut_leg(back, lower, allowance, hem, low_marks, len(join) - 1))
    result["pieces"].append(
        _template("back-yoke", "Empiècement dos du jean", yoke, allowance, top_marks, pair=True)
    )
    start = 2 if darts else 1
    result["pieces"][-1]["stitchRanges"] = {"side": [start, start + len(upper_side) - 1]}
    # The whole panel is used by the mannequin; the sewn yoke has absorbed its dart.
    back["marks"] = marks
    result["style"]["backYokeSeam"] = join


def _back_pockets(result, jean, allowance, settings):
    back = next(p for p in result["pieces"] if p["id"] == "back")
    width = min(15, result["finishedHip"] * 0.123)
    x = (result["finishedHip"] / 4 - width) * 0.52
    y = result["hipY"] * (0.60 if jean else 0.83) + 0.6
    top = result["hipY"] * .56 + .35 if jean else 1
    design = panel_design(settings, back, "Poches dos", x, y, width, width * 1.06, JEAN, top,
                          min(result["bodyLength"] - 3, result["crotchY"] + 15), welt=not jean)
    result["patchPocket"] = design
    if design["shape"] != "welt":
        placed = design["outline"]
        _clear_pocket_opening(result, back["marks"], placed)
        result["style"]["rearPatchPocket"] = placed
        back["marks"].append(_mark("notch", "Plaquer la poche dos", *placed, placed[0]))
        patch_marks = _patch_buttons(back["marks"], placed, placed[0])
        result["pieces"].append(pocket_piece(design, allowance, "back-patch", "Poche plaquée dos", patch_marks))
        return
    h = min(1.3, max(0.7, width * 0.083))
    slot = [(x, y), (x + width, y), (x + width, y + h), (x, y + h)]
    _clear_pocket_opening(result, back["marks"], slot)
    back["marks"].append(_mark("welt", "Fenêtre du passepoil", *slot, slot[0]))
    result["style"]["rearWelt"] = [(x, y + h / 2), (x + width, y + h / 2)]
    result["style"]["weltHeight"] = h
    depth = min(19, result["finishedHip"] * 0.158)
    result["supplies"].append("Entoilage léger pour les fenêtres de poches au dos")
    result["pieces"].extend(
        [
            _rectangle(
                "rear-welt",
                "Passepoil dos",
                width,
                2 * h,
                allowance,
                [_mark("fold", "Pli du passepoil", (0, h), (width, h))],
                pair=True,
            ),
            _rectangle(
                "rear-bag-short", "Sac de poche dos · court", width + 2.4, depth, allowance, [], pair=True
            ),
            _rectangle(
                "rear-bag-long", "Sac de poche dos · long", width + 2.4, depth + h, allowance, [], pair=True
            ),
        ]
    )


def _pressed_legs(result):
    for panel in result["panels"]:
        knee = [m["points"] for m in panel["marks"] if m["label"].startswith(("Genou ", "Jambe "))]
        kx = (knee[0][-1][0] + knee[1][0][0]) / 2
        bottom = max(y for _, y in panel["seam"])
        hx = sum(x for x, y in panel["seam"] if y == bottom) / 2
        crease = [(kx, result["crotchY"]), (kx, result["kneeY"]), (hx, bottom)]
        if panel["id"] == "front":
            dart = next(m for m in panel["marks"] if m["type"] == "dart")
            panel["marks"].remove(dart)
            a, _, c = dart["points"]
            b = ((a[0] + c[0]) / 2, 0)
            length = result["hipY"] * 0.72
            for pt, label in ((a, "A · arête"), (b, "B · fond"), (c, "C · placement")):
                panel["marks"].append(_mark("fold", label, pt, (pt[0], length)))
            result["style"]["frontPleat"] = [c, (c[0], length)]
            crease.insert(0, (c[0], length))
        panel["marks"].append(_mark("crease", "Pli au fer", *crease))
        result["style"][panel["id"] + "Crease"] = crease


def _closed_fly(result, allowance):
    zipper = result["fasteners"].get("zip")
    if not zipper or zipper["position"] != "front" or zipper["visible"]:
        return
    length = zipper["length"]
    width = min(3.6, max(1.8, length * 0.25))
    front = result["panels"][0]
    centre = next(m["points"] for m in front["marks"] if m["type"] == "zip")
    line = [(centre[0][0] + width, centre[0][1])]
    y = max(centre[0][1] + 1, centre[-1][1] - width)
    line.extend(
        _curve(
            (line[0][0], y),
            (line[0][0], y + width * 0.75),
            (centre[-1][0] + width * 0.5, centre[-1][1]),
            centre[-1],
        )
    )
    mark = _mark("topstitch", "Piqûre de braguette · devant gauche porté", *line)
    mark["hand"] = "gauche"
    front["marks"].append(mark)
    depth = length + 1.5
    shape = [
        (0, 0),
        (width + 1.2, 0),
        (width + 1.2, depth - 2.5),
        *_curve((width + 1.2, depth - 2.5), (width + 1.2, depth), (width * 0.65, depth), (0, depth))[1:],
    ]
    result["pieces"].append(_template("zip-facing", "Parement de braguette gauche", shape, allowance, []))
    result["style"]["flyTopstitch"] = line
    zipper["construction"] = "fly"
    original = f"Glissière invisible de {length:g} cm"
    result["supplies"][result["supplies"].index(original)] = (
        f"Zip de pantalon de {length:g} cm sous braguette"
    )


def _waist_button(result, model):
    """Close an unsplit front-opening waistband at its actual overlap."""
    band = next((p for p in result["pieces"] if p["id"] == "waistband"), None)
    zipper = result["fasteners"].get("zip")
    if not band or model == "dress-trousers" or not zipper or zipper["position"] != "front":
        return
    height = result["waistbandHeight"]
    diameter = 1.5 if model == "five-pocket-jeans" else 1.4
    half = (diameter + 0.2) / 2
    x = height / 2
    y = result["waistClothLength"] + 1.5
    band["marks"].extend(
        [
            _mark("button", "Bouton de ceinture", (x, 1.5)),
            _mark("buttonhole", "Boutonnière de ceinture", (x, y - half), (x, y + half)),
        ]
    )
    result["style"]["waistButton"] = {"diameter": diameter, "depth": -height / 2, "offset": 1.5}
    result["supplies"].remove("1 agrafe(s) de ceinture")
    result["supplies"].append(f"1 bouton de ceinture de {diameter * 10:g} mm")


def draft_styled_trousers(project, m, s, profile, allowance, hem):
    model = project["patternId"]
    fit = TROUSER_STYLES[model]
    settings = {
        "ease": fit["ease"],
        "hipEase": fit["hipEase"],
        "loops": model != "dress-trousers" and s.get("waistband", True),
        **s,
    }
    # The generic block first fits the figure and positions the actual closures.
    # Pocket pieces are constructed on that stitching line below.
    zip_config = {"visible": False, **_config(project, "zipConfig")}
    cutting_project = dict(project, settings={**settings, "zipConfig": zip_config})
    result = _trousers(
        cutting_project, m, {**settings, "pocket": False}, profile, allowance, hem, style_fit=fit
    )
    style = {
        "fabric": fit["fabric"],
        "waistbandHeight": result["waistbandHeight"],
        "beltLoopCount": 5 if settings["loops"] else 0,
        "kneeCircumference": result["legBalanceCircumference"],
    }
    result.update(garmentName=fit["name"], patternId=model, style=style)
    result["supplies"][0] = FABRICS[fit["fabric"]]
    _closed_fly(result, allowance)
    _waist_button(result, model)
    if fit["pleated"]:
        _pressed_legs(result)
    jean = model == "five-pocket-jeans"
    if jean:
        _jean_yoke(result, allowance, hem)
    if _enabled(s, "pocket", True):
        _front_pockets(result, jean, allowance, hem)
        _back_pockets(result, jean, allowance, s)
        for p in result["pieces"]:
            if p["id"] in ("pocket-entry-bag", "pocket-stay", "rear-bag-short", "rear-bag-long"):
                p["material"] = "lining"
                p["cutInstruction"] += " · toile de poche"
        result["supplies"].append("Toile de poche légère pour les sacs")
        if jean:
            result["supplies"].append("4 rivets de poches, ou brides d’arrêt au fil")
    # Historical callers read this field separately from the illustrated guide.
    result["instructions"] = [
        stage["text"] for stage in styled_trouser_steps(project, dict(result, garment="trousers", hem=hem))
    ]
    return result


def styled_trouser_steps(project, draft):
    model = project["patternId"]
    ids = {p["id"] for p in draft["pieces"]}
    result = []
    if "back-yoke" in ids:
        result.append(
            step(
                "Monter les empiècements du dos",
                ["back", "back-yoke"],
                "Poser chaque empiècement sur sa jambe dos, endroit contre endroit. Épingler d’abord le cran "
                "de raccord, puis les extrémités, en faisant coïncider les lignes de couture. Piquer, surfiler "
                "ensemble et coucher la couture vers le haut. Faire deux surpiqûres parallèles sur l’empiècement.",
            )
        )
    if model == "dress-trousers":
        result.append(
            step(
                "Former les plis des devants",
                ["front"],
                "Plier A sur C sur chaque devant, avec B au fond du pli. Vérifier la symétrie et bâtir le pli "
                "dans la marge de taille. Laisser l’ampleur se libérer en descendant vers la cuisse.",
            )
        )
    if "coin-pocket" in ids:
        result.append(
            step(
                "Monter la poche ticket à droite",
                ["pocket-facing", "coin-pocket"],
                "Plier deux fois le bord haut de la petite poche sur 1 cm et piquer. Rentrer les autres marges, "
                "plaquer la poche sur l’endroit de la parementure droite aux repères et surpiquer les côtés et le fond.",
            )
        )
    if "pocket-entry-bag" in ids:
        result.append(
            step(
                "Assembler les poches devant",
                ["front", "pocket-entry-bag", "pocket-stay", "pocket-facing"],
                "Surfiler le bord intérieur de la parementure et la plaquer sur l’endroit du fond de poche côté corps, "
                "en alignant taille et côté. Piquer l’entrée du devant avec son sac côté ouverture, endroit contre endroit. "
                "Cranter si nécessaire, retourner et surpiquer. Placer les deux sacs endroit contre endroit, aligner le "
                "côté et la taille au cran d’ouverture, puis piquer et surfiler leur contour intérieur arrondi. Bâtir "
                "les sacs dans les marges du côté et de la taille. Reporter tout repère de fermeture sur cet ensemble.",
            )
        )
    if "back-patch" in ids:
        result.append(
            step(
                "Plaquer les deux poches dos",
                ["back", "back-patch"],
                "Rentrer le bord supérieur de 2,5 cm et le piquer. Presser les autres marges sur l’envers. "
                "Épingler chaque poche sur les repères du dos et surpiquer sur deux rangs les côtés et le fond. "
                "Renforcer les angles supérieurs par de petits points d’arrêt.",
            )
        )
    if "coin-pocket" in ids:
        result.append(
            step(
                "Renforcer les entrées de poches du jean",
                ["front", "pocket-entry-bag"],
                "Aux deux emplacements indiqués sur chaque entrée de poche, poser les rivets avec leur outil "
                "après un essai sur une chute de même épaisseur. Une bride au point zigzag serré peut également "
                "renforcer chacun de ces quatre emplacements. Garder l’ouverture du sac libre.",
            )
        )
    base = basic_trouser_steps(draft)
    if base and base[0]["title"] == "Piquer les pinces de taille":
        result.insert(0, base.pop(0))
    if "rear-welt" in ids:
        result.append(
            step(
                "Ouvrir les poches dos à simple passepoil",
                ["back", "rear-welt", "rear-bag-short", "rear-bag-long"],
                "Entoiler l’envers de la fenêtre. Plier le passepoil envers contre envers au repère. Sur l’endroit du "
                "dos, centrer le passepoil et le sac court sur la ligne inférieure, bords crus ensemble. Piquer sur "
                "cette ligne. Monter le sac long sur la ligne supérieure en gardant le même écart aux extrémités. "
                "Fendre au centre puis en Y dans les angles. Retourner les sacs sur l’envers, faire remplir la fenêtre "
                "par le passepoil et fixer les triangles. Aligner les bas, piquer et surfiler les sacs ensemble.",
            )
        )
    result.extend(base)
    if model == "dress-trousers":
        result.append(
            step(
                "Presser les plis de jambe",
                ["front", "back"],
                "Avec une pattemouille adaptée au tissu, former le pli au fer sur chaque devant, dans le prolongement "
                "du pli de taille, puis au dos suivant le repère. Essayer le pantalon debout et vérifier que les plis tombent d’aplomb.",
            )
        )
    return result
