"""A4 home-printing dossier. Vector coordinates use the exact centimetre master."""
from __future__ import annotations

import io
import math

from reportlab.lib.colors import HexColor, Color
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import cm
from reportlab.pdfgen import canvas

from .pattern import pattern

INK = HexColor("#1B2926")
MUTED = HexColor("#4E635C")
FAINT = HexColor("#C5D0C7")
PAPER = HexColor("#ECF2EB")
CLAY = HexColor("#894832")
PAGE_W, PAGE_H = A4
TILE_W, TILE_H, OVERLAP = 19.0, 25.7, 1.0
STRIDE_X, STRIDE_Y = TILE_W - OVERLAP, TILE_H - OVERLAP
PAD = .38


def _text(value):
    return str(value).replace("’", "'").replace("œ", "oe").replace("–", "-").replace("—", "-").replace("\n", " ")


def _label(c, x, y, string, size=10, bold=False, color=INK):
    c.setFillColor(color)
    c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
    c.drawString(x, y, _text(string))


def _wrapped(c, x, y, content, width, size=10, leading=15):
    words = _text(content).split()
    line = ""
    for word in words:
        candidate = f"{line} {word}" if line else word
        if line and c.stringWidth(candidate, "Helvetica", size) > width:
            _label(c, x, y, line, size)
            y -= leading
            line = word
        else:
            line = candidate
    if line:
        _label(c, x, y, line, size)
        y -= leading
    return y


def _head(c, title, sub):
    _label(c, 40, PAGE_H - 40, "LISIÈRE  /  ATELIER DE COUTURE", 9, True, MUTED)
    _label(c, 40, PAGE_H - 77, title, 24, True)
    return _wrapped(c, 40, PAGE_H - 99, sub, PAGE_W - 80, 10, 14) - 14


def _foot(c, revision):
    c.setStrokeColor(FAINT)
    c.line(40, 39, PAGE_W - 40, 39)
    _label(c, 40, 23, f"Patron sur mesure  /  Révision {revision}", 8, color=MUTED)
    _label(c, PAGE_W - 66, 23, str(c.getPageNumber()), 8, color=MUTED)


def _path(c, points, transform, close=False, fill=False):
    pts = [transform(point) for point in points]
    if not pts:
        return
    path = c.beginPath()
    path.moveTo(*pts[0])
    for point in pts[1:]:
        path.lineTo(*point)
    if close:
        path.close()
    c.drawPath(path, stroke=1, fill=int(fill))


def _layout_pleats(c, piece, record, folded, to_page):
    # The first cut vertex survives unfolding, mirroring and manual translation.
    px, py = piece["points"][0]
    tx, ty = record["points"][0]
    mirror = -1 if record["mirrored"] else 1
    for mark in piece["marks"]:
        if mark["type"] != "pleat":
            continue
        a, b, end = (g["points"] for g in mark["guides"])
        for half in (1, -1) if piece["fold"] and not folded else (1,):
            def placed(pt):
                return to_page((tx + mirror * (half * pt[0] - px), ty + pt[1] - py))
            c.saveState()
            c.setFillColor(HexColor("#F1E3D9"))
            c.setStrokeColor(CLAY)
            c.setLineWidth(.45)
            _path(c, [a[0], end[0], end[-1], a[-1]], placed, close=True, fill=True)
            c.setDash(2, 2)
            _path(c, b, placed)
            c.restoreState()


def _overview(c, r, project):
    layout = r["layout"]
    name = str(project.get("name") or "Patron sur mesure")[:110]
    y = _head(c, "Dossier de coupe", name)
    dimensions = [
        ("Longueur finie", f"{r['length']:g} cm"),
        *([("Tour de poitrine fini", f"{r['finishedChest']:g} cm")] if "finishedChest" in r else []),
        ("Tour de taille fini", f"{r['finishedWaist']:g} cm"),
        ("Tour de bassin fini", f"{r['finishedHip']:g} cm"),
        *([("Entrejambe finie", f"{r['finishedInseam']:g} cm")] if "finishedInseam" in r else []),
        ("Métrage net du placement", f"{layout['lengthCm']:.2f} cm"),
        ("Réserve ajoutée", f"{layout['reserveCm']:g} cm"),
        ("Longueur de tissu à prévoir", f"{layout['purchaseCm']:g} cm"),
    ]
    pleats = r.get("pleats")
    if pleats:
        intake = f"{pleats['intakePerPleatCm']:.2f}".rstrip("0").rstrip(".").replace(".", ",")
        dimensions.append(("Plis couchés sur le devant", f"{pleats['count']} plis de {intake} cm de réserve chacun"))
    for left, right in dimensions:
        _label(c, 40, y, left)
        _label(c, 236, y, right, 11, True)
        y -= 18
    y -= 14
    _label(c, 40, y, "Plan de coupe", 16, True)
    y -= 18
    mode = "Tissu plié en deux, pli à gauche" if layout["fabricFold"] else "Tissu ouvert à plat"
    legend = " Les bandes teintées indiquent la réserve des plis." if pleats else ""
    y = _wrapped(c, 40, y, f"{mode}. Laize utile de {layout['widthCm']:g} cm. Le droit-fil suit la longueur du rouleau.{legend}", PAGE_W - 80)
    y -= 9
    work_w, used_h = layout["workingWidthCm"], layout["lengthCm"]
    scale = min((PAGE_W - 80) / work_w, (y - 116) / used_h)
    left = 40
    point = lambda p: (left + p[0] * scale, y - p[1] * scale)
    c.setFillColor(PAPER)
    c.setStrokeColor(MUTED)
    c.rect(left, y - used_h * scale, work_w * scale, used_h * scale, fill=1)
    for record in layout["placements"]:
        c.setFillColor(Color(1, 1, 1))
        c.setStrokeColor(INK)
        c.setLineWidth(.65)
        _path(c, record["points"], point, close=True, fill=True)
        x, py = point([record["x"] + record["width"] * .5, record["y"] + record["height"] * .5])
        piece_no, piece = next((i, piece) for i, piece in enumerate(r["pieces"], start=1) if record["pieceId"] == piece["id"])
        if pleats:
            _layout_pleats(c, piece, record, layout["fabricFold"], point)
        c.setFont("Helvetica-Bold", min(9, max(5, record["width"] * scale * .65)))
        c.setFillColor(INK)
        c.drawCentredString(x, py, str(piece_no))
    _wrapped(c, 40, 87, "Les numéros renvoient à la liste des pièces. Sur tissu plié, couper seulement l’épaisseur supérieure des éléments indiqués « une épaisseur ».", PAGE_W - 80, 9, 12)
    _foot(c, r["revision"])
    c.showPage()


def _calibration(c, r):
    y = _head(c, "Vérifier l’impression", "Imprimer cette page seule en A4 portrait, en taille réelle ou à 100 %. Mesurer le carré avant d’imprimer les gabarits.")
    x, top = 40, y - 15
    c.setLineWidth(.65)
    c.setStrokeColor(INK)
    c.rect(x, top - 10 * cm, 10 * cm, 10 * cm)
    _label(c, x + 20, top - 5 * cm, "10 × 10 cm", 19, True)
    _label(c, x, top - 10 * cm - 21, "Mesurer horizontalement et verticalement sur les lignes.", 10)
    y = top - 10 * cm - 65
    _label(c, 40, y, "Assembler les feuilles", 16, True)
    y -= 24
    for txt in [
        "Chaque pièce commence une nouvelle série de feuilles. Ses coordonnées identifient la rangée (A, B...) et la colonne (1, 2...).",
        "Le rectangle fin délimite la zone imprimée. Pour joindre deux feuilles, recouper une marge blanche sur le trait du cadre. Superposer de 1 cm les zones hachurées jusqu’à faire coïncider les croix et les tracés.",
        "Le contour continu définit la coupe. Les tirets du contour intérieur indiquent la couture ou le bord de finition. La flèche DF indique le droit-fil.",
        *(["Sur le devant, reporter les trois lignes du pli sur les deux moitiés du tissu. A marque l’arête, B le fond et C la ligne de placement. La flèche transversale indique le sens du pli."] if r.get("pleats") else []),
        f"Marge de couture courante {r['allowance']:g} cm et ourlet {r['hem']:g} cm. Les marges prévues pour les fermetures et les replis sont déjà comprises dans le contour de coupe.",
    ]:
        y = _wrapped(c, 40, y, txt, PAGE_W - 80) - 10
    _foot(c, r["revision"])
    c.showPage()


def _index(c, r, tiles):
    y = _head(c, "Pièces et montage", "Couper les pièces dans le coton. Reporter les crans de montage sur les pièces en miroir. Pour les fermetures, suivre le côté indiqué sur le tracé, gauche et droite désignant la personne qui porte le vêtement.")
    for i, (p, tile) in enumerate(zip(r["pieces"], tiles), start=1):
        if y < 104:
            _foot(c, r["revision"])
            c.showPage()
            y = _head(c, "Pièces et montage", "Suite des pièces à couper.")
        _label(c, 40, y, f"{i:02d}", 11, True, MUTED)
        _label(c, 66, y, p["name"], 11, True)
        how = p["cutInstruction"]
        if r["layout"]["fabricFold"] and not p["fold"] and not p["pair"]:
            how += ", une épaisseur seulement"
        y = _wrapped(c, 66, y - 15, f"{how}. Gabarit sur {tile['rows']} rangée(s) × {tile['cols']} colonne(s).", PAGE_W - 120, 9, 12) - 9
    y -= 7
    if y < 145:
        _foot(c, r["revision"])
        c.showPage()
        y = _head(c, "Fournitures et montage", "Préparer les fournitures pour cette variante.")
    _label(c, 40, y, "Fournitures", 15, True)
    y = _wrapped(c, 40, y - 20, " · ".join(r["supplies"]), PAGE_W - 80) - 13
    if y < 140:
        _foot(c, r["revision"])
        c.showPage()
        y = _head(c, "Ordre de montage", "Suivre l’ordre correspondant à cette variante.")
    else:
        _label(c, 40, y, "Ordre de montage", 15, True)
        y -= 22
    for i, instruction in enumerate(r["instructions"], start=1):
        if y < 90:
            _foot(c, r["revision"])
            c.showPage()
            y = _head(c, "Ordre de montage", "Suite de la notice.")
        _label(c, 40, y, str(i), 10, True, MUTED)
        y = _wrapped(c, 62, y, instruction, PAGE_W - 104, 10, 13) - 5
    _foot(c, r["revision"])
    c.showPage()


def _tiling(piece):
    xs, ys = zip(*piece["points"])
    w, h = max(xs) - min(xs) + 2 * PAD, max(ys) - min(ys) + 2 * PAD
    cols = max(1, math.ceil((w - OVERLAP) / STRIDE_X))
    rows = max(1, math.ceil((h - OVERLAP) / STRIDE_Y))
    return {"xmin": min(xs) - PAD, "ymin": min(ys) - PAD, "cols": cols, "rows": rows}


def _draw_pleat(c, mark, coord):
    guides = mark["guides"]
    c.saveState()
    c.setStrokeColor(CLAY)
    strokes = {"A": (0.95, (7, 2)), "B": (0.70, (3, 2)), "C": (0.70, (1, 2))}
    for guide in guides:
        width, dash = strokes[guide["code"]]
        c.setLineWidth(width)
        c.setDash(dash)
        _path(c, guide["points"], coord)
        x, y = coord(guide["points"][0])
        _label(c, x + 3, y - 9, guide["code"], 8, True, CLAY)

    # An oblique panel division puts the three starts at different heights.
    # Place the transverse arrow in the shared vertical extent of this piece.
    top = max(g["points"][0][1] for g in guides)
    bottom = min(g["points"][-1][1] for g in guides)
    if bottom > top + .8:
        depth = top + min(1.4, (bottom - top) / 2)
        start, end = (coord((g["points"][0][0], depth)) for g in (guides[0], guides[-1]))
        x, y = end
        c.setDash()
        c.setLineWidth(.85)
        c.line(*start, x, y)
        c.line(x - 5, y + 3, x, y)
        c.line(x - 5, y - 3, x, y)
    c.restoreState()


def _draw_piece(c, p, coord):
    c.setLineJoin(1)
    c.setStrokeColor(INK)
    c.setLineWidth(.95)
    _path(c, p["points"], coord, close=True)
    c.setStrokeColor(MUTED)
    c.setLineWidth(.55)
    c.setDash(3, 2)
    _path(c, p["seam"], coord, close=True)
    c.setDash()
    for mark in p["marks"]:
        c.setStrokeColor(CLAY)
        if mark["type"] == "pleat":
            _draw_pleat(c, mark, coord)
            continue
        if len(mark["points"]) == 1:
            x, y = coord(mark["points"][0])
            c.circle(x, y, 2)
        else:
            _path(c, mark["points"], coord)
        x, y = coord(mark["points"][0])
        # Keep the first letter clear of the small notch itself.
        _label(c, x + 3, y + 3, mark["label"], 7, color=CLAY)
    (x, y), (xe, ye) = [coord(point) for point in p["grain"]]
    c.setStrokeColor(INK)
    c.setLineWidth(.55)
    c.line(x, y, xe, ye)
    c.line(x, y, x - 2.3, y - 5)
    c.line(x, y, x + 2.3, y - 5)
    _label(c, x + 4, (y + ye) / 2, "DF", 7, color=MUTED)
    if p["fold"]:
        xa, ya = coord(p["seam"][0])
        xb, yb = coord(p["seam"][-1])
        c.saveState()
        c.translate(xa + 9, (ya + yb) / 2)
        c.rotate(90)
        _label(c, 0, 0, "MILIEU AU PLI", 8, True)
        c.restoreState()


def _registration(c, left, top, row, col, spec):
    c.setStrokeColor(FAINT)
    c.setLineWidth(.5)
    x0, x1 = left, left + TILE_W * cm
    y0, y1 = top - TILE_H * cm, top
    strips = []
    if col:
        strips.append((x0, y0, cm, TILE_H * cm))
    if col + 1 < spec["cols"]:
        strips.append((x1 - cm, y0, cm, TILE_H * cm))
    if row:
        strips.append((x0, y1 - cm, TILE_W * cm, cm))
    if row + 1 < spec["rows"]:
        strips.append((x0, y0, TILE_W * cm, cm))
    for x, y, w, h in strips:
        c.saveState()
        path = c.beginPath()
        path.rect(x, y, w, h)
        c.clipPath(path, stroke=0, fill=0)
        # Restrained screening leaves the actual pattern strokes visible.
        for t in range(0, int(w + h) + 10, 12):
            c.line(x + t, y, x + t - h, y + h)
        c.restoreState()
        if w < h:
            positions = [(x + w / 2, y + v * h) for v in (.25, .75)]
        else:
            positions = [(x + v * w, y + h / 2) for v in (.25, .75)]
        c.setStrokeColor(MUTED)
        for px, py in positions:
            c.line(px - 4, py, px + 4, py)
            c.line(px, py - 4, px, py + 4)
        c.setStrokeColor(FAINT)
    c.setStrokeColor(MUTED)
    c.rect(x0, y0, TILE_W * cm, TILE_H * cm)


def _sheets(c, r, p, spec, number):
    left, top = (PAGE_W - TILE_W * cm) / 2, PAGE_H - 2.03 * cm
    for row in range(spec["rows"]):
        for col in range(spec["cols"]):
            label = f"{chr(65 + row)}{col + 1}"
            _label(c, left, PAGE_H - 27, f"{number:02d}  {p['name']}", 13, True)
            _label(c, left, PAGE_H - 41, p["cutInstruction"], 9, color=MUTED)
            c.setFillColor(INK)
            c.setFont("Helvetica-Bold", 13)
            c.drawRightString(PAGE_W - left, PAGE_H - 27, label)
            c.setFont("Helvetica", 8)
            c.drawRightString(PAGE_W - left, PAGE_H - 41, f"{spec['rows']} rang. × {spec['cols']} col.")
            _registration(c, left, top, row, col, spec)
            c.saveState()
            path = c.beginPath()
            path.rect(left, top - TILE_H * cm, TILE_W * cm, TILE_H * cm)
            c.clipPath(path, stroke=0, fill=0)
            x0 = spec["xmin"] + STRIDE_X * col
            y0 = spec["ymin"] + STRIDE_Y * row
            coord = lambda pt: (left + (pt[0] - x0) * cm, top - (pt[1] - y0) * cm)
            _draw_piece(c, p, coord)
            c.restoreState()
            _label(c, left, 23, f"Taille réelle  /  100 %     ·     Révision {r['revision']}", 8, color=MUTED)
            if any(m["type"] == "pleat" for m in p["marks"]):
                c.setFillColor(CLAY)
                c.setFont("Helvetica-Bold", 8)
                c.drawRightString(PAGE_W - left, 23, "Pli couché · Amener A sur C, B au fond du pli.")
            c.showPage()


def export_pdf(project: dict) -> bytes:
    r = pattern(project)
    file = io.BytesIO()
    c = canvas.Canvas(file, pagesize=A4, pageCompression=1)
    c.setTitle("Atelier de couture · Patron A4 · " + r["revision"])
    c.setAuthor("Atelier de couture")
    c.setViewerPreference("PrintScaling", "None")
    _overview(c, r, project)
    _calibration(c, r)
    tiles = [_tiling(p) for p in r["pieces"]]
    _index(c, r, tiles)
    for i, (p, spec) in enumerate(zip(r["pieces"], tiles), start=1):
        _sheets(c, r, p, spec, i)
    c.save()
    return file.getvalue()
