"""Paper pieces drawn by the maker. All coordinates and allowances are centimetres."""
import hashlib
import json
import math
import re

from .drawing_template import apply_reference, layers_for
from .fabric_zones import cloth_layouts
from .garments import _length, _seam_notch
from .pattern import PROFILE_MEASURES, _adjust_placement, _bounds, _number, _offset, _place, _point


def _coordinate(value):
    if not isinstance(value, list) or len(value) != 2 or not all(
        type(n) in (float, int) and -250 <= n <= 250 for n in value
    ):
        raise ValueError("Chaque point du dessin doit se trouver entre −250 et 250 cm sur chaque axe.")
    return _point(*value)


def _edge(start, end, control):
    if not control:
        return [start, end]
    # For a quadratic, the maximum distance to its chord decays as 1/n².
    # Keep the paper tracing within 0.02 cm of the curve drawn on screen.
    curvature = math.hypot(*(start[i] - 2 * control[i] + end[i] for i in range(2)))
    steps = max(1, math.ceil(math.sqrt(curvature / .08)))
    points = [start]
    for j in range(1, steps):
        t = j / steps
        points.append(_point(*((1-t)**2 * a + 2*t*(1-t) * b + t*t * c
                               for a, b, c in zip(start, control, end))))
    return [*points, end]


def _turn(a, b, c):
    return (b[0]-a[0]) * (c[1]-a[1]) - (b[1]-a[1]) * (c[0]-a[0])


def _signed_area(polygon):
    return sum(x*v-y*u for (x,y), (u,v) in zip(polygon, polygon[1:]+polygon[:1])) / 2


def _validate_outline(points, name):
    # Include touching and collinear overlaps. For a printable closed piece
    # each vertex belongs to just its two neighbours.
    if len(set(map(tuple, points))) != len(points):
        raise ValueError(f"Le contour de « {name} » repasse par le même point.")
    for i, a in enumerate(points):
        b, c = points[i-1], points[(i+1) % len(points)]
        if abs(_turn(a, b, c)) < 1e-7 and (b[0]-a[0])*(c[0]-a[0]) + (b[1]-a[1])*(c[1]-a[1]) > 0:
            raise ValueError(f"Deux bords de « {name} » se superposent.")
    edges = list(zip(points, points[1:] + points[:1]))
    ordered = sorted((min(a[0], b[0]), max(a[0], b[0]), min(a[1], b[1]), max(a[1], b[1]), i)
                     for i, (a,b) in enumerate(edges))
    active = []
    for left, right, top, bottom, i in ordered:
        active = [entry for entry in active if entry[0] >= left]
        a, b = edges[i]
        for _, low, high, j in active:
            if high < top or bottom < low or abs(i-j) in (1, len(points)-1):
                continue
            c, d = edges[j]
            if _turn(a, b, c) * _turn(a, b, d) <= 0 and _turn(c, d, a) * _turn(c, d, b) <= 0:
                raise ValueError(f"Le contour de « {name} » se croise. Écartez les bords qui se touchent.")
        active.append((right, top, bottom, i))
    if abs(_signed_area(points)) < .25:
        raise ValueError(f"La pièce « {name} » doit entourer au moins 0,25 cm².")


def _grain(seam):
    # A box centre can lie in the opening of a concave piece. Intersect
    # vertical lines with the actual sewing contour and use an inner span.
    left, _, right, _ = _bounds(seam)
    best = None
    for fraction in (.5, .375, .625, .25, .75, .125, .875):
        x = left + fraction * (right-left)
        ys = sorted(a[1] + (b[1]-a[1])*(x-a[0])/(b[0]-a[0])
                    for a,b in zip(seam, seam[1:]+seam[:1]) if (a[0] <= x < b[0]) or (b[0] <= x < a[0]))
        for lo, hi in zip(ys[::2], ys[1::2]):
            if best is None or hi-lo > best[0]:
                best = hi-lo, x, lo
    height, x, y = best
    return [_point(x, y + .28*height), _point(x, y + .72*height)]


def _cut(seam, allowance, name):
    if not allowance:
        return seam.copy()
    raw = _offset(seam, [allowance] * len(seam))
    points = []
    for i, (corner, miter) in enumerate(zip(seam, raw)):
        # Limit needle-like spikes on convex corners by joining the two
        # parallel cutting edges with a bevel.
        previous, following = seam[i-1], seam[(i+1) % len(seam)]
        if math.dist(corner, miter) > 4 * allowance and _turn(previous, corner, following) > 0:
            for a,b in ((previous,corner), (corner,following)):
                run = math.dist(a,b)
                points.append(_point(corner[0] + allowance*(b[1]-a[1])/run,
                                     corner[1] - allowance*(b[0]-a[0])/run))
        else:
            points.append(miter)
    try:
        _validate_outline(points, name)
    except ValueError as exc:
        raise ValueError(f"La marge de « {name} » se recoupe. Réduisez-la ou écartez les bords du dessin.") from exc
    return points


def _draft_piece(raw, allowance):
    if not isinstance(raw, dict):
        raise ValueError("Chaque pièce du dessin doit avoir un identifiant, un nom et des points.")
    if "allowance" in raw:
        allowance = _number(raw, "allowance", allowance, 0, 4, "La marge de la pièce")
    pid, name = raw.get("id"), raw.get("name")
    if not isinstance(pid, str) or not re.fullmatch(r"[A-Za-z][A-Za-z0-9-]{0,63}", pid):
        raise ValueError("Identifiant de pièce du dessin invalide.")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 64 or not name.isprintable():
        raise ValueError("Donnez à chaque pièce un nom de 1 à 64 caractères.")
    closed, count = raw.get("closed", True), raw.get("quantity", 1)
    if type(closed) is not bool or type(count) is not int or not 1 <= count <= (32 if "paper" in raw else 8):
        raise ValueError("Indiquez si la pièce est fermée et une quantité entière entre 1 et 8.")
    vertices, curves = raw.get("vertices"), raw.get("curves", {})
    if not isinstance(vertices, list) or not (3 if closed else 0) <= len(vertices) <= (512 if "paper" in raw else 128):
        raise ValueError("Tracez de 3 à 128 sommets pour fermer une pièce (128 maximum pour une esquisse).")
    vertices = [_coordinate(v) for v in vertices]
    edge_count = len(vertices) if closed else max(0, len(vertices)-1)
    if not isinstance(curves, dict) or not curves.keys() <= {str(i) for i in range(edge_count)}:
        raise ValueError(f"Une courbe de « {name} » désigne un bord absent du dessin.")
    curves = {int(i):_coordinate(v) for i,v in curves.items()}
    if not closed:
        if "paper" in raw:
            from .drawing_template import validate_paper
            validate_paper(raw["paper"])
        return None, None
    edges = []
    for i, a in enumerate(vertices):
        b = vertices[(i+1) % len(vertices)]
        if math.dist(a, b) < (.000001 if "paper" in raw else .05):
            raise ValueError(f"Deux sommets de « {name} » sont distants de moins de 0,05 cm.")
        edge = _edge(a, b, curves.get(i))
        # A turn-back of the Bézier on its own chord is already invalid if a
        # very shallow curve happens to flatten to a single segment.
        if i in curves and abs(_turn(a, b, curves[i])) < 1e-8:
            c = curves[i]
            if (c[0]-a[0])*(c[0]-b[0]) + (c[1]-a[1])*(c[1]-b[1]) > 0:
                raise ValueError(f"Un bord courbe de « {name} » revient sur lui-même.")
        edges.append(edge)
    seam = [point for edge in edges for point in edge[:-1]]
    _validate_outline(seam, name)
    original_edges = edges
    if _signed_area(seam) < 0:
        seam.reverse()
        # Preserve the user's edge numbers while orienting notches inwards.
        edges = [edge[::-1] for edge in edges]
    out = {"id": pid, "name": name.strip(), "seam": seam, "points": [] if "paper" in raw else _cut(seam, allowance, name),
            "fold": False, "pair": False, "quantity": count, "grain": _grain(seam), "marks": [],
            "edgePaths": original_edges, "edgeLengths": [round(_length(edge), 3) for edge in edges],
            "cutInstruction": f"{count} exemplaire" + ("s" if count > 1 else "") + " sur une seule épaisseur"}
    if "paper" in raw:
        apply_reference(raw, out, original_edges)
        out["seam"] = [p for edge in original_edges for p in edge[:-1]]
    return out, edges


def _assemblies(raw, edge_paths, pieces):
    if not isinstance(raw, list) or len(raw) > 128:
        raise ValueError("Déclarez au maximum 128 coutures dans le dessin.")
    sewn, used = [], set()
    for number, seam in enumerate(raw, 1):
        if not isinstance(seam, dict):
            raise ValueError("Une couture doit relier deux bords de pièces fermées.")
        result = {}
        for side in ("a", "b"):
            ref = seam.get(side)
            pid = ref.get("pieceId") if isinstance(ref, dict) else None
            edge = ref.get("edge") if isinstance(ref, dict) else None
            if not isinstance(pid, str) or pid not in edge_paths or type(edge) is not int or not 0 <= edge < len(edge_paths[pid]):
                raise ValueError(f"La couture {number} doit désigner deux bords existants de pièces fermées.")
            if (pid, edge) in used:
                raise ValueError(f"Le bord {edge+1} de « {pieces[pid]['name']} » est déjà associé à une couture.")
            used.add((pid, edge))
            path = edge_paths[pid][edge]
            mark = _seam_notch(path, .5, f"Assemblage {number}")
            mark["labelInside"] = True
            pieces[pid]["marks"].append(mark)
            result[side] = {"pieceId": pid, "edge": edge}
            result["length" + side.upper()] = pieces[pid]["edgeLengths"][edge]
        sewn.append(result)
    return sewn


def custom_pattern(project):
    profile = project.get("profile", "femme")
    if not isinstance(profile, str) or profile not in PROFILE_MEASURES:
        raise ValueError("Choisissez un mannequin femme, homme ou enfant.")
    settings = project.get("settings", {})
    if not isinstance(settings, dict):
        raise ValueError("Les réglages du dessin doivent être un objet.")
    raw = settings.get("customPieces", [])
    if not isinstance(raw, list) or len(raw) > 24:
        raise ValueError("Le dessin peut contenir au maximum 24 pièces.")
    allowance = _number(settings, "allowance", 1, 0, 4, "La marge de couture")
    width = _number(settings, "fabricWidth", 140, 25, 350, "La laize")
    reserve = _number(settings, "reserve", 0, 0, 100, "La réserve d’achat")
    folded = settings.get("fabricFold", False)
    if type(folded) is not bool:
        raise ValueError("Indiquez si le tissu est ouvert ou plié.")
    ids, pieces, paths = set(), {}, {}
    for source in raw:
        p, edges = _draft_piece(source, allowance)
        pid = source["id"]
        if pid in ids:
            raise ValueError("Chaque pièce du dessin doit avoir son propre identifiant.")
        ids.add(pid)
        if p:
            pieces[pid] = p
            paths[pid] = edges
    seams = _assemblies(settings.get("customSeams", []), paths, pieces)
    ready = list(pieces.values())
    max_width = width / (2 if folded else 1)
    too_wide = next((p for p in ready if _bounds(p["points"])[2] - _bounds(p["points"])[0] > max_width + 1e-6), None)
    extra = {}
    if too_wide or not ready:
        layout = _place([], width, folded)
        _adjust_placement(layout, None)
        layout.update(purchaseCm=0, reserveCm=reserve)
        if too_wide:
            extra["layoutError"] = (f"« {too_wide['name']} » dépasse les {max_width:g} cm disponibles pour la coupe. "
                                    "Augmentez la laize ou choisissez le tissu ouvert à plat.")
    else:
        layout, other = cloth_layouts(project, layers_for(ready), width, folded, reserve)
        if other:
            extra["materialLayouts"] = other
    revision = hashlib.sha256(json.dumps(settings, ensure_ascii=False, sort_keys=True, allow_nan=False).encode()).hexdigest()[:8].upper()
    return {"garment": "custom", "patternId": "custom", "garmentName": "Dessin libre", "unit": "cm", "revision": revision,
            "pieces": ready, "openPieceCount": len(raw)-len(ready), "customSeams": seams, "layout": layout,
            "allowance": allowance, "supplies": ["Tissu du projet", "Fil assorti"], **extra}


def require_finished_drawing(draft):
    if draft["openPieceCount"] or not draft["pieces"]:
        raise ValueError("Fermez chaque pièce du dessin avant de préparer la notice ou le patron A4.")
    if draft.get("layoutError"):
        raise ValueError(draft["layoutError"])


def construction_steps(draft):
    pieces = {p["id"]:p["name"] for p in draft["pieces"]}
    steps = [{"title": "Reporter les pièces sur le tissu",
              "pieces": [], "text": "Aligner la flèche de droit-fil avec la lisière et respecter le nombre indiqué sur chaque gabarit. "
                                     "Reporter les lignes de couture sur l’envers du tissu."}]
    for number, seam in enumerate(draft["customSeams"], 1):
        a, b = seam["a"], seam["b"]
        la, lb = seam["lengthA"], seam["lengthB"]
        def cm(n):
            return f"{n:.2f}".rstrip("0").rstrip(".").replace(".", ",") + " cm"
        text = (f"Épingler endroit contre endroit le bord {a['edge']+1} de « {pieces[a['pieceId']]} » ({cm(la)}) "
                f"et le bord {b['edge']+1} de « {pieces[b['pieceId']]} » ({cm(lb)}). "
                f"Faire coïncider les crans Assemblage {number} puis bâtir le long de la ligne de couture.")
        if abs(la-lb) >= .01:
            text += f" L’écart entre les lignes de couture est de {cm(abs(la-lb))}. Vérifier l’embu ou modifier le dessin avant de piquer."
        steps.append({"title": f"Assembler les bords du raccord {number}",
                      "pieces": list(dict.fromkeys((a["pieceId"], b["pieceId"]))), "text": text})
    steps.append({"title": "Vérifier le montage sur une toile", "pieces": [],
                  "text": "Choisir les finitions des bords libres selon le vêtement dessiné. Les ourlets, fermetures et pinces "
                          "sont à prévoir dans le dessin. Essayer la toile avant de couper le tissu définitif."})
    return steps
