"""Portable paper geometry retained when a drafted piece becomes an editable drawing."""
import bisect
import math
from copy import deepcopy

from .pattern import _point, _offset
from .tailoring import FABRICS


def points(value, minimum=1, maximum=1024):
    if not isinstance(value, list) or not minimum <= len(value) <= maximum:
        raise ValueError("Le tracé de la pièce de référence est incomplet.")
    for p in value:
        if not isinstance(p, list) or len(p) != 2 or any(type(n) not in (int, float) or not -360 <= n <= 360 for n in p):
            raise ValueError("Les coordonnées de la pièce de référence sont invalides.")
    return value


def reference(piece):
    # Repeated samples at the join of two source curves are a single handle.
    vertices = []
    for xy in piece["seam"]:
        if not vertices or xy != vertices[-1]:
            vertices.append(xy)
    if vertices[-1] == vertices[0]:
        vertices.pop()
    # Some tailoring paths enter an internal dart and return along the
    # very same segment. The source also supplies the dart as a transfer mark.
    if any(m.get("type") == "dart" for m in piece.get("marks", [])):
        seen, boundary = {}, []
        for point in vertices:
            key = tuple(point)
            if key in seen:
                boundary = boundary[:seen[key]+1]
                seen = {tuple(p):i for i,p in enumerate(boundary)}
            else:
                seen[key] = len(boundary)
                boundary.append(point)
        vertices = boundary
    paper = {key: deepcopy(piece[key]) for key in ("points", "grain", "marks", "fold", "pair", "quantity",
             "cutInstruction", "materialCuts", "material") if key in piece}
    paper["vertices"] = vertices
    return paper


def _text(value, maximum):
    return isinstance(value, str) and 0 < len(value) <= maximum and value.isprintable()


def _area(polygon):
    return sum(a[0]*b[1] - a[1]*b[0] for a, b in zip(polygon, polygon[1:]+polygon[:1]))/2


def _fold_edge(line):
    axis = line[0][0]
    return abs(line[-1][0]-axis) < 1e-5 and (
        min(p[0] for p in line) >= axis-1e-5 or max(p[0] for p in line) <= axis+1e-5)


def validate_paper(source):
    if not isinstance(source, dict):
        raise ValueError("La pièce de référence est illisible.")
    from .custom_pattern import _validate_outline
    base = points(source.get("vertices"), 3, 512)
    cut = points(source.get("points"), 3, 2048)
    grain = points(source.get("grain"), 2, 2)
    if any(math.dist(a, b) < 1e-6 for a, b in zip(base, base[1:]+base[:1])):
        raise ValueError("Deux sommets de la référence de couture sont confondus.")
    _validate_outline(base, "référence de couture")
    # Tailoring cutlines can contain intentional intersections at vents and
    # mitres. Their overall orientation must still follow the stitching line.
    if _area(base)*_area(cut) <= 0 or abs(_area(cut)) < .01 or grain[0] == grain[1]:
        raise ValueError("Le contour de coupe ou le droit-fil de référence est dégénéré.")
    if "materialCuts" not in source:
        _validate_outline(cut, "référence de coupe")
    if (type(source.get("fold")) is not bool or type(source.get("pair")) is not bool or
            type(source.get("quantity")) is not int or not 1 <= source["quantity"] <= 32 or
            source["pair"] and (source["fold"] or source["quantity"] % 2) or
            not _text(source.get("cutInstruction"), 300) or
            not isinstance(source.get("material", "fabric"), str) or source.get("material", "fabric") not in FABRICS):
        raise ValueError("Les indications de coupe de la pièce de référence sont invalides.")
    if source["fold"] and not (_fold_edge(base) and _fold_edge(cut) and abs(base[0][0]-cut[0][0]) < 1e-5):
        raise ValueError("Les bords de coupe et de couture au pli doivent suivre le même axe vertical.")
    marks = source.get("marks")
    if not isinstance(marks, list) or len(marks) > 160:
        raise ValueError("Les repères de la pièce de référence sont invalides.")
    for m in marks:
        if (not isinstance(m, dict) or not _text(m.get("label"), 240) or not _text(m.get("type"), 48)
                or type(m.get("labelInside", False)) is not bool
                or m.get("hand") not in (None, "gauche", "droite", "milieu")):
            raise ValueError("Un repère de la pièce est illisible.")
        points(m.get("points"), minimum=3 if m["type"] == "dart" else 1)
        if m["type"] != "pleat" and "guides" in m:
            raise ValueError("Les guides A, B et C sont réservés aux repères de pli.")
        if m["type"] == "pleat":
            points(m["points"], 3, 3)
            guides = m.get("guides")
            if not isinstance(guides, list) or len(guides) != 3:
                raise ValueError("Les trois lignes du pli sont nécessaires.")
            for guide, code in zip(guides, "ABC"):
                if not isinstance(guide, dict) or guide.get("code") != code:
                    raise ValueError("Le repère de pli est incomplet.")
                points(guide.get("points"), 2)
            for key in ("depthCm","intakeCm"):
                if type(m.get(key)) not in (int,float) or not 0 <= m[key] <= 250:
                    raise ValueError("La valeur de pli est invalide.")
    if "materialCuts" in source:
        cuts = source["materialCuts"]
        if not isinstance(cuts, list) or not 1 <= len(cuts) <= len(FABRICS):
            raise ValueError("Les couches à couper sont invalides.")
        for c in cuts:
            if (not isinstance(c, dict) or not isinstance(c.get("material"), str) or c["material"] not in FABRICS or
                    type(c.get("quantity")) is not int or not 1 <= c["quantity"] <= 32 or type(c.get("pair")) is not bool or
                    c["pair"] and c["quantity"] % 2 or type(c.get("bias", 0)) not in (int,float) or
                    not -180 <= c.get("bias", 0) <= 180 or type(c.get("net", False)) is not bool):
                raise ValueError("La quantité ou le sens de coupe de la couche est invalide.")
        if len({c["material"] for c in cuts}) != len(cuts):
            raise ValueError("Une même matière apparaît deux fois dans les couches à couper.")


def _offset_margins(base, cut):
    """Recognize ordinary offset-line paper; native tailored vents can have extra corners."""
    if len(base) != len(cut):
        return None
    margins = []
    for a, b, point in zip(base, base[1:]+base[:1], cut):
        vx, vy = b[0]-a[0], b[1]-a[1]
        margins.append(((point[0]-a[0])*vy - (point[1]-a[1])*vx) / math.hypot(vx, vy))
    recreated = _offset(base, margins)
    return margins if all(math.dist(a, b) <= .002 for a, b in zip(cut, recreated)) else None


def _mapping(base, times, edges):
    count = len(base)
    def target(where):
        where = (where-times[0]) % count + times[0]
        j = bisect.bisect_right(times, where)-1
        end = times[j+1] if j+1 < len(times) else times[0]+count
        path = edges[j]
        pos = min(len(path)-1, max(0, (where-times[j])/(end-times[j])*(len(path)-1)))
        k = min(len(path)-2, int(pos))
        a, b = path[k:k+2]
        return ([a[d]+(b[d]-a[d])*(pos-k) for d in (0,1)], [b[d]-a[d] for d in (0,1)])

    segments = []
    for i, a in enumerate(base):
        b = base[(i+1) % count]
        dx, dy = b[0]-a[0], b[1]-a[1]
        segments.append((i, a, dx, dy, dx*dx+dy*dy))

    # Include newly inserted handles and Bézier samples in the deformation cage.
    stations = set(range(count))
    for j, path in enumerate(edges):
        end = times[j+1] if j+1 < len(times) else times[0]+count
        stations.update((times[j]+(end-times[j])*k/(len(path)-1)) % count for k in range(len(path)-1))
    cage = []
    for t in sorted(stations):
        i = int(t)
        a, b = base[i], base[(i+1) % count]
        xy = [a[d]+(b[d]-a[d])*(t-i) for d in (0,1)]
        if not cage or math.dist(cage[-1][0], xy) > 1e-7:
            cage.append((xy, target(t)[0]))
    flipped = -1 if _area(base)*_area([p for path in edges for p in path[:-1]]) < 0 else 1

    def move(point, marking=False):
        best = math.inf
        for i, (x, y), dx, dy, norm in segments:
            t = max(0, min(1, ((point[0]-x)*dx + (point[1]-y)*dy)/norm))
            ox, oy = point[0]-x-t*dx, point[1]-y-t*dy
            distance = ox*ox + oy*oy
            if distance < best:
                best = distance
                where = i+t
                source = (dx, dy)
                offset = (ox, oy)
                edge_index, edge_t = i, t
        anchor, tangent = target(where)
        if best < 1e-12:
            return _point(*anchor)
        if marking:
            # Mean-value coordinates reproduce affine changes (including rotation
            # and shear) and extend local boundary edits smoothly to internal marks.
            rays = [(p[0]-point[0], p[1]-point[1]) for p, _ in cage]
            lengths = [math.hypot(*v) for v in rays]
            halves = []
            for j, (x, y) in enumerate(rays):
                k = (j+1) % len(rays)
                u, v = rays[k]
                halves.append(math.tan(.5*math.atan2(x*v-y*u, x*u+y*v)))
            weights = [(halves[j-1]+halves[j])/length for j, length in enumerate(lengths)]
            total = sum(weights)
            if abs(total) > 1e-8:
                return _point(*(sum(w*q[d] for w, (_, q) in zip(weights, cage))/total for d in (0,1)))
        # Native cut marks retain their physical distance in centimetres, with
        # their local perpendicular turning with the edge. At the end of an edge
        # take its own tangent, not the outgoing direction around the next corner.
        if edge_t == 1:
            _, tangent = target(edge_index+1-1e-8)
        tx, ty = tangent
        sx, sy = source
        ox, oy = offset
        length = math.hypot(sx, sy)*math.hypot(tx, ty)
        along, across = ox*sx+oy*sy, flipped*(oy*sx-ox*sy)
        return _point(anchor[0]+(along*tx-across*ty)/length, anchor[1]+(along*ty+across*tx)/length)
    return move


def apply_reference(raw, out, edges):
    paper = raw["paper"]
    validate_paper(paper)
    base = paper["vertices"]
    times = raw.get("paperPositions", list(range(len(base))))
    if (not isinstance(times, list) or len(times) != len(edges) or
        any(type(t) not in (int,float) or not 0 <= t < 2 * len(base) for t in times) or
        times[-1] >= times[0]+len(base) or any(b <= a for a,b in zip(times,times[1:]))):
        raise ValueError("Les sommets ne correspondent plus aux repères du patron repris.")
    seam = [p for path in edges for p in path[:-1]]
    if paper["fold"] and (not _fold_edge(seam) or str(len(edges)-1) in raw.get("curves", {})):
        raise ValueError("Gardez le bord au pli droit et vertical, avec toute la pièce du même côté.")
    fixed = base == raw["vertices"] and not raw.get("curves") and times == list(range(len(base)))
    out.update({k: deepcopy(paper[k]) for k in ("points","grain","marks","fold","pair","material","materialCuts","cutInstruction") if k in paper})
    if not fixed:
        move = _mapping(base, times, edges)
        outline = paper["points"]
        margins = _offset_margins(base, outline)
        if margins is not None:
            oriented = 1 if _area(base)*_area(seam) > 0 else -1
            amounts = []
            for j, path in enumerate(edges):
                end = times[j+1] if j+1 < len(times) else times[0]+len(base)
                for k in range(len(path)-1):
                    t = times[j]+(k+.5)/(len(path)-1)*(end-times[j])
                    index = int(t) % len(base)
                    amounts.append(0 if paper["fold"] and j == len(edges)-1 else oriented*margins[index])
            out["points"] = _offset(seam, amounts)
        else:
            if raw.get("curves") or len(times) != len(base):
                perimeter = sum(math.dist(a,b) for a,b in zip(outline, outline[1:]+outline[:1]))
                spacing = max(1.5, perimeter / 4096)
                sampled = []
                for a,b in zip(outline, outline[1:]+outline[:1]):
                    steps = max(1, math.ceil(math.dist(a,b)/spacing))
                    sampled.extend([[a[d]+(b[d]-a[d])*j/steps for d in (0,1)] for j in range(steps)])
                outline = sampled
            out["points"] = [move(p) for p in outline]
        if (any(abs(v)>360 for p in out["points"] for v in p) or _area(out["points"])*_area(seam)<=0
                or paper["fold"] and (not _fold_edge(out["points"]) or abs(out["points"][0][0]-seam[0][0]) > 1e-5)):
            raise ValueError("La marge de coupe dépasse les limites du dessin. Adoucissez les angles ou repositionnez le pli.")
        if "materialCuts" not in paper:
            from .custom_pattern import _validate_outline
            _validate_outline(out["points"], "coupe après modification")
        out["grain"] = [move(p, True) for p in paper["grain"]]
        points(out["grain"], 2, 2)
        if out["grain"][0] == out["grain"][1]:
            raise ValueError("Le droit-fil est écrasé par la modification du dessin.")
        for m in out["marks"]:
            m["points"] = points([move(p, True) for p in m["points"]])
            if m["type"] == "pleat":
                for g in m["guides"]:
                    g["points"] = points([move(p, True) for p in g["points"]], 2)
                m["intakeCm"] = round(math.dist(m["points"][0], m["points"][2]), 5)
                m["depthCm"] = round(m["intakeCm"]/2, 5)
    if out["quantity"] != paper["quantity"]:
        if paper.get("materialCuts") or paper["pair"] and out["quantity"] % 2:
            raise ValueError("Conservez les quantités par couche et les paires en miroir.")
        how = " au pli" if paper["fold"] else " en miroir" if paper["pair"] else " sur une seule épaisseur"
        out["cutInstruction"] = str(out["quantity"]) + how
    return out


def layers_for(pieces):
    layers = {}
    for p in pieces:
        if not p.get("materialCuts"):
            layers.setdefault(p.get("material", "fabric"), []).append(p)
            continue
        for cut in p["materialCuts"]:
            coords = p["seam"] if cut.get("net") else p["points"]
            if cut.get("bias"):
                r = math.radians(cut["bias"])
                coords = [[x*math.cos(r)-y*math.sin(r), x*math.sin(r)+y*math.cos(r)] for x,y in coords]
            layers.setdefault(cut["material"], []).append({**p, "points": coords, "quantity": cut["quantity"], "pair": cut["pair"]})
    return layers
