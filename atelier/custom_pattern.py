"""Paper pieces drawn by the maker. All coordinates and allowances are centimetres."""
import hashlib
import json
import math
import re

from .studio_finishes import apply_finishes, connect_native_linings, finish_links
from .drawing_template import apply_reference, layers_for
from .fabric_zones import cloth_layouts
from .garments import _length, _seam_notch
from .pattern import PROFILE_MEASURES, _adjust_placement, _bounds, _distance_sq, _inside, _number, _offset, _place, _point


def _coordinate(value):
    if not isinstance(value, list) or len(value) != 2 or not all(
        type(n) in (float, int) and -250 <= n <= 250 for n in value
    ):
        raise ValueError("Chaque point du dessin doit se trouver entre −250 et 250 cm sur chaque axe.")
    return _point(*value)


def _curve_control(value):
    if isinstance(value, list) and len(value) == 2 and isinstance(value[0], list):
        return [_coordinate(p) for p in value]
    return _coordinate(value)


def _edge(start, end, control):
    if not control:
        return [start, end]
    # Linear interpolation error is at most max|B''|/(8 n²). Bound B''
    # over the entire interval, including cubic inflections.
    if isinstance(control[0], list):
        c, d = control
        curvature = 3 * max(math.hypot(*(v-2*w+x for v,w,x in zip(a,b,e)))
                            for a,b,e in ((start,c,d),(c,d,end)))
        steps = max(1, math.ceil(math.sqrt(curvature / .08)))
        points = [start]
        for j in range(1, steps):
            t = j/steps
            u = 1-t
            points.append(_point(*(u**3*a + 3*u*u*t*b + 3*u*t*t*c1 + t**3*d1
                                   for a,b,c1,d1 in zip(start,c,d,end))))
        return [*points, end]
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


def _reverses_on_chord(a, b, control):
    controls = control if isinstance(control[0], list) else [control]
    if any(abs(_turn(a,b,c)) >= 1e-8 for c in controls):
        return False
    dx, dy = b[0]-a[0], b[1]-a[1]
    stations = [0, *((c[0]-a[0])*dx + (c[1]-a[1])*dy for c in controls), dx*dx+dy*dy]
    derivatives = [end-start for start,end in zip(stations,stations[1:])]
    if len(derivatives) == 3:
        p,q,r = derivatives
        # A quadratic derivative can have an interior minimum.
        if p-2*q+r > 0:
            t = (p-q)/(p-2*q+r)
            if 0 < t < 1 and (1-t)**2*p+2*t*(1-t)*q+t*t*r < -1e-8:
                return True
    return min(derivatives[0],derivatives[-1]) < -1e-8


def _signed_area(polygon):
    return sum(x*v-y*u for (x,y), (u,v) in zip(polygon, polygon[1:]+polygon[:1])) / 2


def _validate_outline(points, name, unchanged_native_edges=None):
    # Include touching and collinear overlaps. For a printable closed piece
    # each vertex belongs to just its two neighbours.
    # A tailored master can contain an intentional overlap at a vent. Only
    # identical, ordered native segments may retain their original intersections.
    old = unchanged_native_edges or set()
    retained = [bool(old) and (tuple(a),tuple(b)) in old for a,b in zip(points,points[1:]+points[:1])]
    duplicates = set()
    seen = set()
    for point in map(tuple,points):
        if point in seen:
            duplicates.add(point)
        seen.add(point)
    if any(tuple(point) in duplicates and not (retained[i-1] and retained[i]) for i,point in enumerate(points)):
        raise ValueError(f"Le contour de « {name} » repasse par le même point.")
    for i, a in enumerate(points):
        b, c = points[i-1], points[(i+1) % len(points)]
        if not (retained[i-1] and retained[i]) and abs(_turn(a, b, c)) < 1e-7 and (b[0]-a[0])*(c[0]-a[0]) + (b[1]-a[1])*(c[1]-a[1]) > 0:
            raise ValueError(f"Deux bords de « {name} » se superposent.")
    edges = list(zip(points, points[1:] + points[:1]))
    ordered = sorted((min(a[0], b[0]), max(a[0], b[0]), min(a[1], b[1]), max(a[1], b[1]), i)
                     for i, (a,b) in enumerate(edges))
    active = []
    for left, right, top, bottom, i in ordered:
        active = [entry for entry in active if entry[0] >= left]
        a, b = edges[i]
        for _, low, high, j in active:
            if high < top or bottom < low or abs(i-j) in (1, len(points)-1) or retained[i] and retained[j]:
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


def _boundary_spans(start, end, outline):
    """Partition a line at the outline, treating points on its boundary as inside."""
    dx, dy = end[0]-start[0], end[1]-start[1]
    if not dx and not dy:
        return
    segments = list(zip(outline, outline[1:] + outline[:1]))
    stops = [0, 1]
    for a, b in segments:
        ax, ay = a[0]-start[0], a[1]-start[1]
        bx, by = b[0]-a[0], b[1]-a[1]
        determinant = dx*by-dy*bx
        if abs(determinant) > 1e-10:
            t, u = (ax*by-ay*bx)/determinant, (ax*dy-ay*dx)/determinant
            if 0 < t < 1 and -1e-9 <= u <= 1+1e-9:
                stops.append(t)
        elif abs(ax*dy-ay*dx) < 1e-9:
            for x, y in (a, b):
                t = ((x-start[0])*dx+(y-start[1])*dy)/(dx*dx+dy*dy)
                if 0 < t < 1:
                    stops.append(t)
    stops.sort()
    for lo, hi in zip(stops, stops[1:]):
        if hi-lo < 1e-8:
            continue
        t = (lo+hi)/2
        p = [start[0]+t*dx, start[1]+t*dy]
        inside = _inside(p, outline) or any(_distance_sq(p,a,b) < 1e-10 for a,b in segments)
        yield lo, hi, inside


def _line_in_piece(start, end, outline):
    """Check each span between boundary crossings, including concave cutouts."""
    return all(inside for _, _, inside in _boundary_spans(start, end, outline))


def _oval_mark(line, number, name, seam):
    center = _coordinate(line.get("center"))
    angle = line.get("angle", 0)
    if type(angle) not in (int, float) or not -360 <= angle <= 360:
        raise ValueError("L’orientation du repère doit se mesurer en degrés entre −360 et 360.")
    c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    if line["type"] == "circle":
        diameter = line.get("diameter")
        if type(diameter) not in (int, float) or not .1 <= diameter <= 250:
            raise ValueError("Le diamètre du cercle interne doit être compris entre 0,1 et 250 cm.")
        rx = ry = diameter/2
        title, measure = "Cercle", f"Ø {diameter:g} cm"
    else:
        radii = line.get("radii")
        if (not isinstance(radii, list) or len(radii) != 2 or
                any(type(r) not in (float, int) or not .05 <= r <= 125 for r in radii)):
            raise ValueError("Les diamètres de l’ellipse interne doivent être compris entre 0,1 et 250 cm.")
        rx, ry = radii
        title, measure = "Ellipse", f"{2*rx:g} × {2*ry:g} cm"
    if seam is not None:
        # Test in unit-circle space so concave outlines and narrow notches are
        # checked along their entire segments, not only at sampled oval points.
        unit = [[((x-center[0])*c + (y-center[1])*s)/rx, (-(x-center[0])*s + (y-center[1])*c)/ry] for x,y in seam]
        if not _inside([0,0], unit) or any(_distance_sq([0,0],a,b) < (1-1e-5/max(rx,ry))**2
                                            for a,b in zip(unit,unit[1:]+unit[:1])):
            raise ValueError(f"Le tracé « {title} interne {number} » doit tenir entièrement dans « {name} ».")
    r = max(rx,ry)
    count = max(16, 4*math.ceil(math.pi/(4*math.acos(1-.02/r))))
    local = [(rx*math.cos(i*math.tau/count), ry*math.sin(i*math.tau/count)) for i in range(count)]
    points = [_point(center[0]+c*x-s*y, center[1]+s*x+c*y) for x,y in local]
    label = f"{title} interne {number} · {measure}".replace(".", ",")
    return {"type":"internal", "label":label, "points":points+[points[0]]}


def _internal_mark(line, number, name, seam):
    if isinstance(line, dict) and line.get("type") in ("circle","ellipse"):
        return _oval_mark(line, number, name, seam)
    if not isinstance(line, list) or len(line) not in (2, 3, 4):
        raise ValueError("Une ligne interne comporte deux extrémités et jusqu’à deux poignées de courbe.")
    points = list(map(_coordinate, line))
    a, b = points[0], points[-1]
    control = points[1:-1] if len(points) == 4 else points[1] if len(points) == 3 else None
    path = _edge(a, b, control)
    if math.dist(a,b) < .05 or seam is not None and any(
        not _line_in_piece(start, end, seam) for start, end in zip(path, path[1:]) if start != end
    ):
        raise ValueError(f"La ligne interne {number} doit rester dans « {name} » et mesurer au moins 0,05 cm.")
    label = "Bézier interne" if len(points) == 4 else "Courbe interne" if control else "Ligne interne"
    return {"type":"internal", "label":f"{label} {number}", "points":path}


def _authored_marks(raw):
    notches = raw.get("notches", [])
    lines = raw.get("internalLines", [])
    if not isinstance(notches, list) or not isinstance(lines, list) or len(notches)+len(lines) > 96:
        raise ValueError("Une pièce peut porter jusqu’à 96 crans et lignes internes.")
    return notches, lines


def _drawing_marks(raw, out, paths, reversed_edges):
    notches, lines = _authored_marks(raw)
    for number, n in enumerate(notches, 1):
        if (not isinstance(n, dict) or type(n.get("edge")) is not int or not 0 <= n["edge"] < len(paths)
                or type(n.get("fraction")) not in (int, float) or not 0 <= n["fraction"] <= 1):
            raise ValueError("Chaque cran doit être placé sur un bord existant.")
        f = 1 - n["fraction"] if reversed_edges else n["fraction"]
        mark = _seam_notch(paths[n["edge"]], min(f, 1-1e-12), f"Cran {number}")
        out["marks"].append({**mark, "labelInside": True})
    for number, line in enumerate(lines, 1):
        out["marks"].append(_internal_mark(line, number, out["name"], out["seam"]))


def _stroke_geometry(raw, name, loop, limit):
    vertices, curves = raw.get("vertices"), raw.get("curves", {})
    if not isinstance(vertices, list) or not (2 if loop else 0) <= len(vertices) <= limit:
        raise ValueError(f"Tracez au moins deux sommets pour fermer un contour et jusqu’à {limit} sommets par pièce.")
    vertices = [_coordinate(v) for v in vertices]
    edge_count = len(vertices) if loop else max(0, len(vertices)-1)
    if not isinstance(curves, dict) or not curves.keys() <= {str(i) for i in range(edge_count)}:
        raise ValueError(f"Une courbe de « {name} » désigne un bord absent du dessin.")
    return vertices, {int(i): _curve_control(v) for i, v in curves.items()}


def _piece_geometry(raw, name, closed):
    loop = raw.get("sketchLoop", False)
    editing = raw.get("sketchEditing", False)
    strokes = raw.get("sketchStrokes", [])
    if type(loop) is not bool or type(editing) is not bool or not isinstance(strokes, list):
        raise ValueError("Les tracés de l’esquisse doivent indiquer leurs sommets et leur état de fermeture.")
    if (closed or "sketchRole" in raw) and (loop or editing or strokes):
        raise ValueError("Validez les tracés de la pièce avant de préparer son contour de coupe.")
    limit = 512 if "paper" in raw else 128
    vertices, curves = _stroke_geometry(raw, name, closed or loop, limit)
    total = len(vertices)
    for stroke in strokes:
        if not isinstance(stroke, dict) or type(stroke.get("closed", False)) is not bool:
            raise ValueError("Chaque tracé de l’esquisse doit indiquer ses sommets.")
        points, _ = _stroke_geometry(stroke, name, stroke.get("closed", False), limit)
        total += len(points)
        if total > limit:
            raise ValueError(f"Les tracés de « {name} » peuvent contenir jusqu’à {limit} sommets au total.")
    return vertices, curves


def _validate_sketch_guide(raw, vertices, curves, closed):
    role = raw.get("sketchRole")
    if role not in ("axis", "point", "text", "projection"):
        raise ValueError("Type de guide d’esquisse inconnu.")
    expected = 1 if role in ("point", "text") else 2
    if closed or len(vertices) != expected or (role != "projection" and curves):
        raise ValueError("Les sommets et les bords du guide d’esquisse ne correspondent pas à son type.")
    if expected == 2 and math.dist(*vertices) < .05:
        raise ValueError("Les extrémités du guide doivent être distantes d’au moins 0,05 cm.")
    if role == "text":
        label = raw.get("sketchText")
        if not isinstance(label, str) or not label.strip() or len(label) > 120 or not label.isprintable():
            raise ValueError("Le texte du repère doit contenir de 1 à 120 caractères sur une ligne.")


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
    vertices, curves = _piece_geometry(raw, name, closed)
    if "sketchRole" in raw:
        _validate_sketch_guide(raw, vertices, curves, closed)
    guides = raw.get("sketchGuides", [])
    if not isinstance(guides, list):
        raise ValueError("Les guides de la pièce doivent former une liste.")
    for guide in guides:
        if not isinstance(guide, dict) or guide.get("closed", False) is not False:
            raise ValueError("Chaque guide de la pièce doit être un tracé de construction ouvert.")
        points, controls = _stroke_geometry(guide, name, False, 2)
        _validate_sketch_guide(guide, points, controls, False)
    if not closed:
        # A reopened piece retains its editable marks until the outline closes.
        _, lines = _authored_marks(raw)
        for number, line in enumerate(lines, 1):
            _internal_mark(line, number, name, None)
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
        if i in curves and _reverses_on_chord(a,b,curves[i]):
            raise ValueError(f"Un bord courbe de « {name} » revient sur lui-même.")
        edges.append(edge)
    seam = [point for edge in edges for point in edge[:-1]]
    _validate_outline(seam, name)
    original_edges = edges
    reversed_edges = _signed_area(seam) < 0
    if reversed_edges:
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
    _drawing_marks(raw, out, edges, reversed_edges)
    return out, edges


def _assemblies(raw, edge_paths, pieces):
    if not isinstance(raw, list) or len(raw) > 128:
        raise ValueError("Déclarez au maximum 128 coutures dans le dessin.")
    sewn, used = [], set()
    for number, seam in enumerate(raw, 1):
        if not isinstance(seam, dict):
            raise ValueError("Une couture doit relier deux bords de pièces fermées.")
        result = {}
        if seam.get("reverse") is not None:
            if type(seam["reverse"]) is not bool:
                raise ValueError("Le sens de couture doit être automatique, identique ou inversé.")
            result["reverse"] = seam["reverse"]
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
    connect_native_linings(raw, pieces)
    ready = list(pieces.values())
    finish_steps, finish_supplies = [], []
    for source in raw:
        piece = pieces.get(source["id"])
        if piece is None:
            continue
        extras, steps, supplies = apply_finishes(source, piece, source.get("allowance", allowance), pieces, seams, ids)
        if len(ready)+len(extras)>144:
            raise ValueError("Le patron peut contenir jusqu’à 144 gabarits de coupe avec ses finitions.")
        ready.extend(extras)
        finish_steps.extend(steps)
        finish_supplies.extend(supplies)
    links = finish_links(raw, pieces, seams)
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
            "pieces": ready, "openPieceCount": sum(p.get("closed", True) is False and "sketchRole" not in p for p in raw),
            "customSeams": seams, "layout": layout,
            "allowance": allowance, "supplies": ["Tissu du projet", "Fil assorti", *finish_supplies], "finishSteps":finish_steps, "finishLinks":links, **extra}


def require_finished_drawing(draft):
    if draft["openPieceCount"] or not draft["pieces"]:
        raise ValueError("Fermez l’esquisse avec « Valider la pièce » dans Patron avant de préparer la notice ou le patron A4.")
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
    steps.extend(draft.get("finishSteps", []))
    steps.append({"title": "Vérifier le montage sur une toile", "pieces": [],
                  "text": "Choisir les finitions des bords libres selon le vêtement dessiné. Les ourlets, fermetures et pinces "
                          "sont à vérifier sur la toile avant de couper le tissu définitif."})
    return steps
