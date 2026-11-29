"""Draft fasteners on the metric sewing lines of one garment.

Depth increases down the body from the top of the main panel. At front/back,
positive offsets run toward the wearer's right. At either side seam positive
offsets run toward the front. Only the named half receives an asymmetric mark.
"""
from __future__ import annotations

import math

from .pattern import _distance_sq, _inside, _mark, _number, _piece


PLACES = {"front": "milieu devant", "back": "milieu dos", "left": "côté gauche", "right": "côté droit"}
DIRECTIONS = {"vertical": (0., 1.), "horizontal": (1., 0.), "diagonal": (2**-.5, 2**-.5)}


def _choice(config, key, default, choices, label):
    value = config.get(key, default)
    if not isinstance(value, str) or value not in choices:
        raise ValueError(f"{label} invalide.")
    return value


def _configured(project, flag, default):
    enabled = project.get("settings", {}).get(flag, default)
    if not isinstance(enabled, bool):
        raise ValueError(f"Option invalide pour {flag}.")
    return enabled


def _config(project, key):
    config = project.get("settings", {}).get(key, {})
    if not isinstance(config, dict):
        raise ValueError("Les réglages de fermeture doivent être des objets.")
    return config


def _buttons(project):
    shirt = project.get("garment") == "shirt"
    if not _configured(project, "buttons", shirt):
        return None
    if project.get("garment", "skirt") == "skirt" and "buttonConfig" not in project.get("settings", {}):
        # Earlier skirts use a waistband button or a pair of ornamental buttons.
        return None
    raw = _config(project, "buttonConfig")
    child = project.get("profile") == "enfant"
    count = raw.get("count", (4 if child else 5) if shirt else 3)
    if type(count) is not int or not 1 <= count <= 30:
        raise ValueError("Le nombre de boutons doit être un entier entre 1 et 30.")
    diameter = _number(raw, "diameter", 1.2, .5, 4, "Le diamètre du bouton")
    spacing = _number(raw, "spacing", (6 if child else 8) if shirt else 4, .5, 30, "L’espacement des boutons")
    reverse = raw.get("reverse", False)
    if not isinstance(reverse, bool):
        raise ValueError("Le sens inversé de la rangée doit être un booléen.")
    if count > 1 and spacing < diameter + .2 - 1e-7:
        raise ValueError("Écartez les boutons d’au moins leur diamètre plus 0,2 cm.")
    return dict(count=count, diameter=diameter, spacing=spacing, reverse=reverse,
                start=_number(raw, "start", 2, 0, 130, "Le départ des boutons"),
                offset=_number(raw, "offset", 0, -75, 75, "Le décalage des boutons"),
                mode=_choice(raw, "mode", "opening" if shirt else "decorative",
                             ("decorative", "opening"), "La fonction du bouton"),
                position=_choice(raw, "position", "front", PLACES, "La position des boutons"),
                orientation=_choice(raw, "orientation", "vertical", DIRECTIONS, "Le sens de la rangée"),
                holeDirection=_choice(raw, "holeDirection", "vertical",
                                      ("vertical", "horizontal"), "Le sens de la boutonnière"))


def _zip(project):
    if not _configured(project, "fly", project.get("garment") == "trousers"):
        return None
    raw = _config(project, "zipConfig")
    visible = raw.get("visible", True)
    if not isinstance(visible, bool):
        raise ValueError("La visibilité de la glissière doit être un booléen.")
    return dict(position=_choice(raw, "position", "front", PLACES, "La position de la glissière"),
                length=_number(raw, "length", 10 if project.get("profile") == "enfant" else 15,
                               3, 100, "La longueur de glissière"), visible=visible)


def _seam_button(buttons):
    return bool(buttons and buttons["mode"] == "opening" and buttons["orientation"] == "vertical"
                and buttons["offset"] == 0)


def requires_center_seam(project, position):
    buttons, zipper = _buttons(project), _zip(project)
    return bool((zipper and zipper["position"] == position)
                or (_seam_button(buttons) and buttons["position"] == position))


def has_waist_opening(project):
    return bool(_zip(project) or _seam_button(_buttons(project)))


def _span(panel, y):
    """Horizontal intercepts of the sewing line, including horizontal end edges."""
    xs = []
    outline = panel["seam"]
    for (x1, y1), (x2, y2) in zip(outline, outline[1:] + outline[:1]):
        if min(y1, y2) - 1e-7 <= y <= max(y1, y2) + 1e-7:
            if abs(y2 - y1) < 1e-8:
                xs.extend([x1, x2])
            else:
                xs.append(x1 + (x2 - x1) * (y - y1) / (y2 - y1))
    if not xs:
        raise ValueError("Le réglage dépasse la hauteur du panneau. Rapprochez la fermeture du haut.")
    return min(xs), max(xs)


def _carriers(panels, place):
    return [panels[place]] if place in ("front", "back") else [panels["front"], panels["back"]]


def _edge(panel, place, y):
    left, right = _span(panel, y)
    return (left if place in ("front", "back") else right, y)


def _edge_path(panel, place, top, bottom):
    levels = sorted({top, bottom, *(y for _, y in panel["seam"] if top < y < bottom)})
    return [_edge(panel, place, y) for y in levels]


def _zip_path(panel, place, top, limit, length):
    edge = _edge_path(panel, place, top, limit)
    path = [edge[0]]
    remaining = length
    for p, q in zip(edge, edge[1:]):
        dist = math.dist(p, q)
        if remaining <= dist + 1e-7:
            t = min(1, remaining / dist)
            path.append((p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])))
            return path
        remaining -= dist
        path.append(q)
    raise ValueError("La glissière dépasse la couture disponible. Réduisez sa longueur ou changez sa position.")


def _strip(pid, name, width, length, allowance, marks):
    return _piece(pid, name, [[0, 0], [width, 0], [width, length], [0, length]],
                  [allowance] * 4, 1, marks, "1 pièce")


def _segments(path):
    return tuple(zip(path, path[1:])) or [(path[0], path[0])]


def _near_detail(path, detail, margin, closed=False):
    """Compare in pattern space, including intersections between the marked points."""
    if closed and any(_inside(p, detail) for p in path):
        return True
    def turn(a, b, c):
        return (b[0]-a[0]) * (c[1]-a[1]) - (b[1]-a[1]) * (c[0]-a[0])
    for a, b in _segments(path):
        for c, d in _segments(detail + [detail[0]] if closed else detail):
            if turn(a,b,c) * turn(a,b,d) < 0 and turn(c,d,a) * turn(c,d,b) < 0:
                return True
            if min(_distance_sq(a,c,d), _distance_sq(b,c,d),
                   _distance_sq(c,a,b), _distance_sq(d,a,b)) < margin * margin:
                return True
    return False


def _check_details(panel, path, half, width, functional):
    for m in panel["marks"]:
        if m.get("hand") not in (None, "milieu", half):
            continue
        closed = m["type"] in ("dart", "pleat", "pocket-position")
        if m["type"] not in ("zip", "slit") and not (closed and functional):
            continue
        if _near_detail(path, m["points"], width/2, closed):
            raise ValueError(f"Les boutons se superposent au repère « {m['label']} ». Décalez la rangée ou la fermeture.")


def _zipper(zipper, panels, pieces, supplies, instructions, allowance, origin, limit):
    place, length = zipper["position"], zipper["length"]
    label = PLACES[place]
    for panel in _carriers(panels, place):
        path = _zip_path(panel, place, origin, limit, length)
        zipper.setdefault("endDepth", round(path[-1][1], 5))
        x, y = path[-1]
        inward = 1 if place in ("front", "back") else -1
        zip_mark = _mark("zip", f"Pose zip · {label}", *path)
        end_mark = _mark("notch", f"Arrêt zip · {label}", (x, y), (x + inward * .7, y))
        if place in ("left", "right"):
            zip_mark["hand"] = end_mark["hand"] = "gauche" if place == "left" else "droite"
        panel["marks"].extend([zip_mark, end_mark])
    zipper["startDepth"] = origin
    kind = "apparente" if zipper["visible"] else "invisible"
    supplies.append(f"Glissière {kind} de {length:g} cm")
    if zipper["visible"]:
        pieces.append(_strip("zip-facing", "Parement de fermeture apparente", 5, length + 2, allowance,
                             [_mark("zip", "Axe glissière", (2.5, 0), (2.5, length))]))
        instructions.append(f"Au {label}, bâtir la couture au-dessus de l’arrêt. Entoiler le parement, "
                            "piquer une fenêtre de la largeur des dents autour de son axe, cranter puis retourner. "
                            "Centrer la glissière dans la fenêtre et surpiquer les deux rubans.")
    else:
        instructions.append(f"Au {label}, entoiler les marges puis piquer séparément chaque ruban de la glissière "
                            "invisible, endroit contre endroit, au ras des spirales déroulées jusqu’au cran d’arrêt.")
    if place == "front":
        pieces.append(_strip("zip-shield", "Sous-patte de braguette", 6, length + 2, allowance,
                             [_mark("fold", "Pli de sous-patte", (3, 0), (3, length + 2))]))
        instructions.append("Plier la sous-patte de braguette en deux, finir son pied et fixer ses bords "
                            "longs sous un seul ruban pour protéger la peau.")
    instructions.append(f"Fermer la couture au-dessous de l’arrêt de glissière au {label}.")


def _button_on_panels(panels, place, depth, offset, radius):
    # Distances entered on the mannequin are measured after forming the pleat.
    if place in ("front", "back"):
        panel = panels[place]
        half = "droite" if offset > 0 else "gauche" if offset < 0 else "milieu"
    else:
        panel = panels["front" if offset >= 0 else "back"]
        half = "gauche" if place == "left" else "droite"
    low, high = _span(panel, depth)
    pleat = next((m for m in panel["marks"] if m["type"] == "pleat"), None)
    if pleat:
        high -= pleat["intakeCm"]
    if place in ("front", "back"):
        x = low + abs(offset)
        valid = x + radius <= high + 1e-7
    else:
        x = high - abs(offset)
        valid = x - radius >= low - 1e-7
    if not valid:
        raise ValueError("La rangée sort du panneau. Réduisez le décalage, l’espacement ou le nombre de boutons.")
    return panel, (x, depth), half


def _flat_button_paths(panel, path):
    """Transfer an exterior point or slit from the worn skirt onto the flat panel."""
    pleat = next((m for m in panel["marks"] if m["type"] == "pleat"), None)
    if not pleat:
        return [path]
    edge = pleat["points"][0][0]
    intake = pleat["intakeCm"]
    if len(path) == 1:
        x, y = path[0]
        return [[(x + intake if x > edge else x, y)]]
    sections = []
    for start, end in zip(path, path[1:]):
        stops = [start]
        if min(start[0], end[0]) < edge < max(start[0], end[0]):
            t = (edge - start[0]) / (end[0] - start[0])
            stops.append((edge, start[1] + t * (end[1] - start[1])))
        stops.append(end)
        for a, b in zip(stops, stops[1:]):
            shift = intake if (a[0] + b[0]) / 2 > edge else 0
            first, last = (a[0] + shift, a[1]), (b[0] + shift, b[1])
            if not sections or sections[-1][-1] != first:
                sections.append([first])
            sections[-1].append(last)
    return sections


def _seam_placket(b, panels, width, origin, limit, garment, instructions):
    place = b["position"]
    label = PLACES[place]
    pad = width / 2 + .25
    last = b["points"][-1]["depth"]
    end = limit if garment == "shirt" and place in ("front", "back") else min(limit, last + pad)
    def along(y):
        route = _edge_path(_carriers(panels, place)[0], place, origin, y)
        return sum(math.dist(p, q) for p, q in zip(route, route[1:]))
    length = along(end)
    distances = [along(p["depth"]) for p in b["points"]]
    for panel in _carriers(panels, place):
        # The original closed seam is the centre of the finished overlap.
        route = _edge_path(panel, place, origin, end)
        shift = width / 2 if place in ("front", "back") else -width / 2
        marks = [(x + shift, y) for x, y in route]
        hand = "gauche" if place == "left" else "droite" if place == "right" else "milieu"
        _check_details(panel, route, hand, width, True)
        panel["marks"].append(dict(_mark("placket", f"Piquage patte · {label}", *marks), hand=hand))
        panel["marks"].append(dict(_mark("notch", f"Pied de patte · {label}", route[-1], marks[-1]), hand=hand))
    instructions.append(f"Au {label}, réserver l’ouverture jusqu’au cran. Appliquer une patte sur chaque "
                        f"bord au trait de piquage, à {width/2:g} cm de la couture d’origine. "
                        "Dégarnir les marges après piqûre. Superposer les deux pattes sur leur axe.")
    return length, distances


def _inset_placket(b, panels, width, origin, limit, at, dx, instructions):
    place = b["position"]
    label = PLACES[place]
    pad = width / 2 + .25
    dist = (b["count"] - 1) * b["spacing"]
    # A fold opens to a single continuous panel. If a slit crosses it,
    # print each half of the slit with its handedness on the half-template.
    folded = place in ("front", "back") and panels[place]["fold"]
    stations = [i * b["spacing"] for i in range(b["count"])]
    samples = [-pad, *stations, dist + pad]
    if folded and dx:
        crossing = -b["offset"] / dx
        if samples[0] < crossing < samples[-1] and crossing not in samples:
            samples = sorted([*samples, crossing])
    depths = {}
    points = []
    for s in samples:
        depth, offset = at(s)
        if (depth < origin + width/2 or depth > limit - width/2
                or (not folded and abs(offset) < width/2)):
            raise ValueError("Décalez la fente boutonnée d’au moins une demi-largeur de patte des bords, "
                             "ou placez une rangée verticale à décalage nul sur la couture.")
        panel, pt, half = _button_on_panels(panels, place, depth, offset, width / 2)
        depths[s] = 0 if not points else depths[points[-1][0]] + math.dist(points[-1][2], pt)
        points.append((s, panel, pt, half))
    segments = []
    for (s, panel, pt, half), (t, next_panel, end, other_half) in zip(points, points[1:]):
        if panel is not next_panel or (not folded and half != other_half):
            raise ValueError("La fente boutonnée traverse une couture. Décalez la rangée sur un seul panneau.")
        if folded:
            _, midpoint_offset = at((s+t)/2)
            half = "droite" if midpoint_offset >= 0 else "gauche"
        if not segments or segments[-1][0] != half:
            segments.append((half, panel, [pt]))
        segments[-1][2].append(end)
    across_pleat = False
    for half, panel, path in segments:
        sections = _flat_button_paths(panel, path)
        across_pleat |= len(sections) > 1
        for section in sections:
            _check_details(panel, section, half, width, True)
            panel["marks"].append(dict(_mark("placket", f"Fente à ouvrir · {half}", *section), hand=half))
    length = depths[samples[-1]]
    distances = [depths[s] for s in stations]
    if across_pleat:
        instructions.append("Reporter les segments de fente avant de former les plis du devant. "
                            "Ramener A sur C et bâtir le pli autour de la future fente pour que les segments "
                            "se rejoignent. Garder les épaisseurs bâties pendant la pose des pattes.")
        prefix = f"Entoiler la fente bâtie au {label}. "
    else:
        prefix = f"Déplier le tissu, reporter chaque segment de fente au {label} sur la moitié indiquée et entoiler. "
    instructions.append(prefix + f"Poser les pattes de part et d’autre de l’axe à {width/2:g} cm, piquer les grands côtés, "
                        "fendre entre les piqûres et cranter les petits côtés en Y. Retourner les marges, "
                        "superposer les pattes et fixer les triangles aux deux extrémités.")
    return length, distances


def _button_row(b, panels, pieces, supplies, instructions, allowance, origin, limit, garment):
    place, radius = b["position"], b["diameter"] / 2
    label = PLACES[place]
    b["originDepth"] = origin
    dx, dy = DIRECTIONS[b["orientation"]]
    if b["reverse"]:
        dx = -dx
    def at(s):
        return origin + b["start"] + dy * s, b["offset"] + dx * s
    b["points"] = []
    for i in range(b["count"]):
        depth, offset = at(i * b["spacing"])
        if not origin + radius <= depth <= limit - radius:
            raise ValueError("La rangée de boutons dépasse la hauteur disponible. Ajustez son départ ou son espacement.")
        panel, pt, half = _button_on_panels(panels, place, depth, offset, radius)
        b["points"].append(dict(depth=round(depth, 5), offset=round(offset, 5)))
        if b["mode"] == "decorative":
            flat = _flat_button_paths(panel, [pt])[0]
            _check_details(panel, flat, half, b["diameter"], False)
            panel["marks"].append(dict(_mark("button", f"Bouton {i+1} · {half}", *flat), hand=half))
    supplies.append(f"{b['count']} bouton(s) de {b['diameter'] * 10:g} mm")
    if b["mode"] == "decorative":
        instructions.append(f"Coudre les boutons décoratifs aux points du {label}. Sur les pièces en miroir "
                            "ou au pli, reporter chaque point une seule fois sur la moitié indiquée.")
        return
    # Two equal folded bands cover the opening, with their centres superposed.
    hole = b["diameter"] + .2
    width = max(2.5, hole + .8)
    if _seam_button(b):
        length, distances = _seam_placket(b, panels, width, origin, limit, garment, instructions)
    else:
        length, distances = _inset_placket(b, panels, width, origin, limit, at, dx, instructions)
    for buttonhole in (False, True):
        name = "Patte de boutonnières" if buttonhole else "Sous-patte de boutons"
        marks = [_mark("fold", "Pli de patte", (width, 0), (width, length)),
                 _mark("notch", "Début de rangée", (0, 0), (width/2, 0))]
        for i, s in enumerate(distances, 1):
            x = width / 2
            if buttonhole:
                vx, vy = (dy, dx) if b["holeDirection"] == "horizontal" else (-dx, dy)
                half_hole = hole / 2
                marks.append(_mark("buttonhole", f"Boutonnière {i}", (x-vx*half_hole, s-vy*half_hole),
                                   (x+vx*half_hole, s+vy*half_hole)))
            else:
                marks.append(_mark("button", f"Bouton {i}", (x, s)))
        pieces.append(_strip("buttonholes" if buttonhole else "button-stand", name,
                             width * 2, length, allowance, marks))
    supplies.append("Entoilage pour les pattes de boutonnage")
    instructions.append(f"Entoiler et replier les pattes. Broder les boutonnières de {hole*10:g} mm "
                        "sur la patte supérieure, dans le sens du tracé. Coudre les boutons aux points "
                        "de la sous-patte après vérification de la croisure sur toile.")


def apply_fastenings(project, pieces, supplies, instructions, allowance, band_height=0,
                     usable_length=None, start_depths=None, button_limits=None):
    """Add transferable marks and cutting pieces before layout and panel subdivision.

    start_depths and usable_length are absolute panel Y coordinates keyed by
    front/back/left/right. A single usable_length may be supplied for all seams.
    Waistband ends are finished independently by the garment draft.
    """
    panels = {p["id"]: p for p in pieces if p["id"] in ("front", "back")}
    buttons, zipper = _buttons(project), _zip(project)
    origins = start_depths or {}
    def bounds(position, limits):
        top = origins.get(position, 0)
        if isinstance(limits, dict):
            limit = limits[position]
        elif limits is not None:
            limit = limits
        else:
            limit = min(max(y for _, y in p["seam"]) for p in _carriers(panels, position))
        return top, limit
    if zipper:
        _zipper(zipper, panels, pieces, supplies, instructions, allowance, *bounds(zipper["position"], usable_length))
    if buttons:
        limits = usable_length if button_limits is None or _seam_button(buttons) else button_limits
        _button_row(buttons, panels, pieces, supplies, instructions, allowance,
                    *bounds(buttons["position"], limits), project.get("garment", "skirt"))
    if zipper and buttons and zipper["position"] == buttons["position"]:
        if _seam_button(buttons) or any(abs(p["offset"]) <= buttons["diameter"]/2 + .5 and
                                        zipper["startDepth"] - 1 <= p["depth"] <= zipper["endDepth"] + 1
                                        for p in buttons["points"]):
            raise ValueError("Les boutons et la glissière se superposent. Déplacez la rangée ou la glissière.")
    if band_height and (zipper or _seam_button(buttons)):
        openings = [PLACES[zipper["position"]]] if zipper else []
        if _seam_button(buttons):
            openings.append(PLACES[buttons["position"]])
        instructions.append(f"Placer les extrémités de ceinture au {' et au '.join(openings)}, "
                            "dans le prolongement des bords ouvrants.")
    return {"buttons": buttons, "zip": zipper}
