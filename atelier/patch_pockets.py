"""Finished patch-pocket geometry, in the coordinate system used on the worn panel."""
from math import ceil, cos, floor, pi, sin

from .pattern import _mark, _number, _point

SHAPES = {"original", "round", "square", "point"}
SHAPE_NAMES = {"round": "arrondie", "square": "à angles droits", "point": "en pointe", "original": "du modèle"}


def span_at(poly, y):
    """Intersections with a design-line section, ordered from centre towards the side."""
    xs = [a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
          for a, b in zip(poly, [*poly[1:], poly[0]]) if min(a[1], b[1]) <= y < max(a[1], b[1])]
    if not xs:
        raise ValueError("La poche dépasse du panneau. Remontez-la ou réduisez sa hauteur.")
    return min(xs), max(xs)


def local_outline(shape, w, h, original):
    if shape == "original":
        return [_point(x * w, y * h) for x, y in original]
    if shape == "square":
        return [[0., 0.], [w, 0.], [w, h], [0., h]]
    if shape == "point":
        # A straight section at the mouth lets the 2.5 cm turnback fold inside.
        shoulder = min(2.6, h * .38)
        return [[0., 0.], [w, 0.], [w, shoulder], [w / 2, h], [0., shoulder]]
    # A rounded bottom with a horizontal mouth that retains its full opening.
    radius = min(w / 2, h * .54)
    right = [_point(w - radius + radius * cos(i * pi / 20), h - radius + radius * sin(i * pi / 20))
             for i in range(11)]
    left = [_point(radius + radius * cos(i * pi / 20), h - radius + radius * sin(i * pi / 20))
            for i in range(10, 21)]
    if left[0] == right[-1]:
        left = left[1:]
    return [[0., 0.], [w, 0.], *right, *left]


SQUARE = [(0, 0), (1, 0), (1, 1), (0, 1)]
CLASSIC = [(0, 0), (1, 0), (1, .8), (.5, 1), (0, .8)]
JEAN = [(0, 0), (1, 0), (1, .78), (.51, 1), (0, .78)]


def patch_design(settings, *, title, target, x, y, width, height, original, span,
                 top, bottom, levels=(), welt=False):
    """Compute a matched pair and expose slider ranges in cm, keeping the mouth on the cloth."""
    cfg = settings.get("patchPocket", {})
    if not isinstance(cfg, dict) or set(cfg) - {"shape", "width", "height", "x", "y"}:
        raise ValueError("Les réglages de la poche sont illisibles.")
    shape = cfg.get("shape", "original")
    if not isinstance(shape, str) or shape not in SHAPES | ({"welt"} if welt else set()):
        raise ValueError("Choisissez une forme de poche disponible pour ce modèle.")
    native_welt = welt and shape in ("original", "welt")
    if native_welt and set(cfg) - {"shape"}:
        raise ValueError("Choisissez une poche plaquée avant de modifier ses dimensions ou sa position.")
    custom = bool(cfg) and not native_welt

    def measure(key, default, lo, hi, label):
        if key not in cfg:
            return default
        return _number(cfg, key, default, lo, hi, label)

    def limits(lo, hi):
        return [ceil(lo * 10 - 1e-5) / 10, floor(hi * 10 + 1e-5) / 10]

    # The upper part of a leg or bodice is a single horizontal interval.
    # Section extrema of the polygon can only occur at one of its vertices.
    w = measure("width", width, 3, 40, "La largeur de poche")
    h = measure("height", height, 3, min(45, bottom - top), "La hauteur de poche")
    py = measure("y", y, top, bottom - h, "La position verticale de poche")
    if custom and (py < top - .001 or py + h > bottom + .001):
        raise ValueError("La poche dépasse de la zone de pose. Remontez-la ou réduisez sa hauteur.")
    depths = [py + .0001, py + h - .0001, *(v for v in levels if py < v < py + h)]
    sides = [span(z) for z in depths]
    left, right = max(a for a, b in sides) + .45, min(b for a, b in sides) - .45
    xmin, xmax = left + w / 2, right - w / 2
    px = measure("x", x, xmin, xmax, "La position horizontale de poche")
    if custom and (px < xmin - .001 or px > xmax + .001):
        raise ValueError("La poche dépasse du panneau. Rapprochez-la du milieu ou réduisez sa largeur.")
    contour = [] if native_welt else local_outline(shape, w, h, original)
    placed = [_point(px - w / 2 + a, py + b) for a, b in contour]
    return dict(title=title, target=target, shape="welt" if native_welt else shape, custom=custom,
                width=round(w, 5), height=round(h, 5), x=round(px, 5), y=round(py, 5),
                outline=placed, bounds=dict(width=limits(3, min(40, 2 * min(px-left, right-px))),
                height=limits(3, min(45, bottom-py)), x=limits(xmin, xmax), y=limits(top, bottom-h)))


def panel_design(settings, panel, title, x, y, width, height, original, top, bottom, *, welt=False, inner_limit=0):
    seam = panel["seam"]
    def span(depth):
        left, right = span_at(seam, depth)
        return max(inner_limit, left), right
    return patch_design(settings, title=title, target=panel["id"], x=x + width / 2, y=y, width=width,
                        height=height, original=original, span=span, top=top,
                        bottom=bottom, levels=(p[1] for p in seam), welt=welt)


def pocket_piece(design, allowance, pid="pocket", name="Poche plaquée", marks=()):
    from .garments import _template
    x0, y0 = design["outline"][0]
    contour = [_point(x - x0, y-y0) for x, y in design["outline"]]
    part = _template(pid, name, contour, allowance, list(marks), pair=True, edges={0: 2.5})
    if design["custom"]:
        center = design["width"] / 2
        part["grain"] = [_point(center, design["height"] * t) for t in (.30, .70)]
    return part


def placement(design, label="Placement de poche"):
    return _mark("pocket-position", label, *design["outline"], design["outline"][0])


def guide_detail(design, garment):
    from_waist = garment in ("skirt", "trousers") or design["target"] == "skirt-front"
    datum = "la couture de taille" if from_waist else "la jonction du cou et de l’épaule"
    def cm(value):
        return f"{value:.1f}".rstrip("0").rstrip(".").replace(".", ",")
    return (f"Poche {SHAPE_NAMES[design['shape']]} de {cm(design['width'])} × {cm(design['height'])} cm finis. "
            f"Sur le patron à plat, le centre de son ouverture est à {cm(design['x'])} cm du milieu et à "
            f"{cm(design['y'])} cm sous {datum}. Reporter le contour sur les deux côtés en miroir.")


def _jacket_pose(front, side, contour):
    """Split the sewn outline at the princess seam and unfold it onto both paper pieces."""
    def front_edge(y):
        return span_at(front["seam"], y)[1]

    def drawpoint(xy, on_side):
        x, y = xy
        if on_side:
            # The small side panel is stored head-to-tail on its native grainline.
            side_start = span_at(side["seam"], -y)[1]
            return _point(side_start - (x - front_edge(y)), -y)
        return _point(x, y)

    levels = sorted({y for _, y in front["seam"]} | {-y for _, y in side["seam"]})
    lines = []
    for a, b in zip(contour, [*contour[1:], contour[0]]):
        dx, dy = b[0] - a[0], b[1] - a[1]
        def at(t):
            return (a[0] + t * dx, a[1] + t * dy)
        times = sorted([0., 1., *((v - a[1]) / dy for v in levels if min(a[1], b[1]) < v < max(a[1], b[1]))])
        for t0, t1 in zip(times, times[1:]):
            p, q = at(t0), at(t1)
            d0, d1 = p[0] - front_edge(p[1]), q[0] - front_edge(q[1])
            stops = [p, q]
            if d0 * d1 < 0:
                stops.insert(1, at(t0 + (t1 - t0) * d0 / (d0 - d1)))
            for start, end in zip(stops, stops[1:]):
                middle = [(v + w) / 2 for v, w in zip(start, end)]
                on_side = middle[0] > front_edge(middle[1])
                if not lines or lines[-1][0] != on_side:
                    lines.append((on_side, [drawpoint(start, on_side)]))
                lines[-1][1].append(drawpoint(end, on_side))
    for on_side, points in lines:
        if len(points) >= 2:
            (side if on_side else front)["marks"].append(_mark("pocket-position", "Pose de poche basse", *points))


def jacket_pockets(result, settings, allowance):
    from .garments import _template
    pieces = {p["id"]: p for p in result["pieces"]}
    front, side = pieces["front"], pieces["side"]
    style = result["style"]
    a, b = style["waistPocket"]
    width, height = b[0] - a[0], style["waistPocketDepth"]
    pocket = pieces["pocket"]
    # The native pocket has an integral facing above its fold. Follow its actual
    # rounded sewn edge, from the inner mouth around to the opposite end.
    native_bottom = [(x / width, y / height) for x, y in pocket["seam"] if y > .001]
    if native_bottom[0][0] < native_bottom[-1][0]:
        native_bottom.reverse()
    original = [(0, 0), (1, 0), *native_bottom]

    def assembled_span(y):
        left, end = span_at(front["seam"], y)
        far_side, near_side = span_at(side["seam"], -y)
        return max(left, 1.6), end + near_side - far_side

    top = max(result["armholeDepth"] + 1, -max(y for _, y in side["seam"]) + .5)
    bottom = min(style["sideLength"] - 2, -min(y for _, y in side["seam"]) - .5)
    design = patch_design(settings, title="Poches basses de veste", target="front", x=(a[0]+b[0])/2,
                          y=a[1], width=width, height=height, original=original, span=assembled_span,
                          top=top, bottom=bottom,
                          levels=[y for _, y in front["seam"]] + [-y for _, y in side["seam"]])
    side_top = max(py for _, py in side["seam"])
    front_top = max(py for _, py in front["seam"])
    design["sideOutline"] = [
        _point(span_at(front["seam"], min(-py, front_top - .0001))[1] +
               span_at(side["seam"], min(py, side_top - .0001))[1] - px, -py)
        for px, py in side["seam"]
    ]
    result["patchPocket"] = design
    if not design["custom"]:
        return
    # Remove the two corners and outline for the original pocket only.
    stock = next(m for m in front["marks"] if m["label"] == "Pose de poche plaquée")
    old_corners = stock["points"][1:3]
    front["marks"] = [m for m in front["marks"] if m is not stock and
                      not (m["type"] == "notch" and m["points"][0] in old_corners)]
    _jacket_pose(front, side, design["outline"])
    x0, y0 = design["outline"][0]
    local = [_point(x - x0, y-y0) for x, y in design["outline"]]
    w = design["width"]
    # The facing folds into the opening and joins a correspondingly shorter lining.
    fold = min(2.5, design["height"]*.24, w*.22)
    for pid in ("pocket", "pocketLining"):
        part = pieces[pid]
        level = -fold if pid == "pocket" else fold
        outline = [(0, level), (w, level), *local[2:]]
        marks = [_mark("fold", "Pli de l’ouverture", (0, 0), (w, 0))] if pid == "pocket" else []
        replacement = _template(pid, part["name"], outline, allowance, marks, pair=True)
        replacement["grain"] = [_point(w / 2, design["height"] * t) for t in (.32, .72)]
        for key in ("seam", "points", "marks", "grain"):
            part[key] = replacement[key]
    style.update(waistPocket=design["outline"][:2], waistPocketDepth=design["height"])
