"""Tiled A4 and A0 printing dossiers. Vector coordinates use the exact centimetre master."""
from __future__ import annotations

import io
import math
from xml.sax.saxutils import escape

from reportlab.lib.colors import HexColor, Color
from reportlab.lib.pagesizes import A4, A0
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph
from reportlab.pdfgen import canvas

from .fabric_zones import cut_instruction, cutting_labels, fabric_for_piece, piece_cuts
from .tailoring import FABRICS
from .guide import sewing_guide
from .pdf_fabric import paint_fabric, piece_textiles
from .motif_match_pdf import draw_matches, motif_caption, paper_matches
from .pattern import pattern

INK = HexColor("#202c33")
MUTED = HexColor("#4b6069")
FAINT = HexColor("#c5d0d5")
PAPER = HexColor("#eef3f5")
CLAY = HexColor("#854c22")
SEAM = HexColor("#215b70")
ALLOWANCE = HexColor("#e2eaec")
LAYER_KEYS = ("allowance", "seam", "marks", "labels")

PAGE_W, PAGE_H = A4
TILE_W, TILE_H, OVERLAP = 19.0, 25.7, 1.0
STRIDE_X, STRIDE_Y = TILE_W - OVERLAP, TILE_H - OVERLAP
PAD = .38


def print_options(settings):
    fmt = settings.get("printFormat", "A4")
    if fmt not in ("A4", "A0", "planche"):
        raise ValueError("Choisissez les feuilles A4, le traceur A0 ou la planche unique.")
    layers = settings.get("printLayers", {})
    if not isinstance(layers, dict) or any(key not in LAYER_KEYS or type(v) is not bool for key, v in layers.items()):
        raise ValueError("Les calques d’impression doivent être activés ou désactivés.")
    return fmt, {key: layers.get(key, True) for key in LAYER_KEYS}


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


def _foot(c, revision, section="Patron sur mesure"):
    c.setStrokeColor(FAINT)
    c.setLineWidth(.6)
    c.line(40, 39, PAGE_W - 40, 39)
    _label(c, 40, 23, f"{section}  /  Révision {revision}", 8, color=MUTED)
    c.drawRightString(PAGE_W - 40, 23, str(c.getPageNumber()))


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
                return to_page((tx + mirror * half * (pt[0] - px), ty + pt[1] - py))
            c.saveState()
            c.setFillColor(HexColor("#F1E3D9"))
            c.setStrokeColor(CLAY)
            c.setLineWidth(.45)
            _path(c, [*reversed(a), *end], placed, close=True, fill=True)
            c.setDash(2, 2)
            _path(c, b, placed)
            c.restoreState()


def _overview(c, r, project):
    layout = r["layout"]
    name = str(project.get("name") or "Patron sur mesure")[:110]
    y = _head(c, "Dossier de coupe", name)
    if any("editSeam" in p for p in r["pieces"]):
        y = _wrapped(c, 40, y, "Les cotes finies ci-dessous sont celles du patron de base. "
                     "Le plan de coupe et le métrage tiennent compte des retouches.", PAGE_W - 80) - 6
    if r["garment"] == "custom":
        dimensions = [("Gabarits dessinés", str(len(r["pieces"]))),
                      ("Marge de couture", f"{r['allowance']:g} cm")]
    else:
        dimensions = [
            ("Longueur finie", f"{r['length']:g} cm"),
            *([("Tour de poitrine fini", f"{r['finishedChest']:g} cm")] if "finishedChest" in r else []),
            ("Tour de taille fini", f"{r['finishedWaist']:g} cm"),
            ("Tour de petites hanches fini" if r.get("sourceDesign") else "Tour de bassin fini", f"{r['finishedHip']:g} cm"),
            *([("Entrejambe finie", f"{r['finishedInseam']:g} cm")] if "finishedInseam" in r else []),
        ]
    dimensions.extend([
        ("Métrage net du placement", f"{layout['lengthCm']:.2f} cm"),
        ("Réserve ajoutée", f"{layout['reserveCm']:g} cm"),
        ("Longueur de tissu à prévoir", f"{layout['purchaseCm']:g} cm"),
    ])
    pleats = r.get("pleats")
    if r.get("patternId") == "gathered-dress":
        dimensions.append(("Tour de jupe avant fronces", f"{r['style']['skirtTopCircumference']:g} cm"))
    if pleats:
        intake = f"{pleats['intakePerPleatCm']:.2f}".rstrip("0").rstrip(".").replace(".", ",")
        dimensions.append(("Plis couchés sur le devant", f"{pleats['count']} plis de {intake} cm de réserve chacun"))
    for left, right in dimensions:
        _label(c, 40, y, left)
        _label(c, 236, y, right, 11, True)
        y -= 18
    y -= 14
    _label(c, 40, y, "Plan de coupe · Tissu principal" if r.get("materialLayouts") else "Plan de coupe", 16, True)
    y -= 18
    if layout.get("fabricLabel"):
        y = _wrapped(c, 40, y, layout["fabricLabel"], PAGE_W - 80)
    _layout_page(c, r, layout, y)


def _role_symbol(role):
    return {"fabric": "T", "lining": "D", "interfacing": "E", "canvas": "C", "specialty": "F"}[role]


def _layout_page(c, r, layout, y, material="fabric"):
    pleats = r.get("pleats")
    mode = "Tissu plié en deux, pli à gauche" if layout["fabricFold"] else "Tissu ouvert à plat"
    legend = " Les bandes teintées indiquent la réserve des plis." if pleats else ""
    canvas = any(p["cutMaterial"] == "canvas" for p in layout["placements"])
    direction = ("Pour les pièces en toile tailleur, poser la flèche DF à 45° de la lisière et couper sans marge. "
                 "Pour les autres pièces, suivre le droit-fil du rouleau." if canvas else
                 "Le droit-fil suit la longueur du rouleau.")
    y = _wrapped(c, 40, y, f"{mode}. Laize utile de {layout['widthCm']:g} cm. {direction}{legend}{motif_caption(layout)}", PAGE_W - 80)
    y -= 9
    work_w, used_h = layout["workingWidthCm"], layout["lengthCm"]
    scale = min((PAGE_W - 80) / work_w, (y - 116) / used_h)
    left = 40
    point = lambda p: (left + p[0] * scale, y - p[1] * scale)
    c.setFillColor(PAPER)
    c.setStrokeColor(MUTED)
    c.rect(left, y - used_h * scale, work_w * scale, used_h * scale, fill=1)
    roles = {p["cutMaterial"] for p in layout["placements"]}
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
        legend_number = f"{piece_no}{_role_symbol(record['cutMaterial'])}" if len(roles) > 1 else str(piece_no)
        c.drawCentredString(x, py, legend_number)
    draw_matches(c, layout, point)
    key = "Les numéros renvoient à la liste des pièces."
    if len(roles) > 1:
        key += " " + " · ".join(f"{_role_symbol(r)} = {FABRICS[r]}" for r in sorted(roles)) + "."
    _wrapped(c, 40, 87, key + " Sur tissu plié, couper seulement l’épaisseur supérieure des éléments indiqués « une épaisseur ».", PAGE_W - 80, 9, 12)
    _foot(c, r["revision"])
    c.showPage()


def _calibration(c, r, fmt, layers, pieces):
    y = _head(c, "Vérifier l’impression", "Imprimer cette page seule en A4 portrait, en taille réelle ou à 100 %. Mesurer le carré avant d’imprimer les gabarits.")
    x, top = 40, y - 15
    c.setLineWidth(.65)
    c.setStrokeColor(INK)
    c.rect(x, top - 10 * cm, 10 * cm, 10 * cm)
    _label(c, x + 20, top - 5 * cm, "10 × 10 cm", 19, True)
    _label(c, x, top - 10 * cm - 21, "Mesurer horizontalement et verticalement sur les lignes.", 10)
    y = top - 10 * cm - 52
    _label(c, 40, y, "Lire le patron", 16, True)
    y -= 18
    _draw_legend(c, y, layers, pieces)
    y -= 95
    _label(c, 40, y, "Assembler les feuilles", 16, True)
    y -= 19
    for txt in [
        f"Gabarits {fmt} en taille réelle. Chaque pièce commence sur une nouvelle feuille. Les codes A1, A2, B1… identifient les feuillets à réunir.",
        "Recouper une marge blanche le long du cadre et superposer les bandes hachurées de 1 cm. Faire coïncider les croix et les lignes du patron.",
        f"Marge courante du projet · {r['allowance']:g} cm. Suivre le contour de coupe de chaque pièce : il tient compte de ses marges particulières, replis et ourlets.",
        *(["Sur le devant, A est l’arête du pli, B son fond et C sa ligne de placement. La flèche indique le sens du pli."] if r.get("pleats") else []),
    ]:
        y = _wrapped(c, 40, y, txt, PAGE_W - 80, 9.5, 12) - 6
    _foot(c, r["revision"])
    c.showPage()


def _paragraph(text, width, size=10.5, bold=False, color=INK):
    style = ParagraphStyle("notice", fontName="Helvetica-Bold" if bold else "Helvetica",
                           fontSize=size, leading=size * 1.34, textColor=color)
    paragraph = Paragraph(escape(_text(text)), style)
    paragraph.wrap(width, PAGE_H)
    return paragraph


def _put(c, paragraph, x, top):
    bottom = top - paragraph.height
    paragraph.drawOn(c, x, bottom)
    return bottom


def _piece_sketch(c, points, x, top, width, height):
    """Fit the actual cut outline in a small box, preserving its proportions."""
    xs, ys = zip(*points)
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    factor = min(width / w, height / h)
    left = x + (width - w * factor) / 2
    upper = top - (height - h * factor) / 2
    x0, y0 = min(xs), min(ys)
    c.setLineWidth(.7)
    c.setStrokeColor(MUTED)
    c.setFillColor(PAPER)
    _path(c, points, lambda p: (left + (p[0] - x0) * factor,
                                upper - (p[1] - y0) * factor), close=True, fill=True)


def _guide_pages(c, project, r, tiles, fmt="A4"):
    guide = sewing_guide(project, r)
    width = PAGE_W - 80
    margin = 40
    piece_width = (width - 20) / 2
    pieces = {p["id"]: p for p in guide["pieces"]}
    model = guide["model"]
    name = str(project.get("name") or "").strip()
    subtitle = f"{model}  ·  {name}" if name and name != model else model

    def finish_page():
        _foot(c, r["revision"], "Notice de couture")
        c.showPage()

    def header():
        _label(c, margin, PAGE_H - 40, "LISIÈRE  /  ATELIER DE COUTURE", 9, True, MUTED)
        _label(c, margin, PAGE_H - 76, "Notice de couture", 24, True)
        return _put(c, _paragraph(subtitle, width, 12, color=MUTED), margin, PAGE_H - 86) - 18

    def section(y, title):
        _label(c, margin, y - 15, title, 15, True)
        return y - 25

    y = header()
    if guide.get("credit"):
        y = _put(c, _paragraph(guide["credit"], width, 9.5, color=MUTED), margin, y) - 6
    y = section(y, "Préparer le tissu")
    y = _put(c, _paragraph(guide["preparation"], width), margin, y) - 11
    layout = r["layout"]
    listed_cloths = {"Tissu principal · " + layout["fabricLabel"]} if layout.get("fabricLabel") else set()
    listed_cloths.update(item["name"] for item in r.get("materialLayouts", []) if item["layout"].get("fabricLabel"))
    supplies = "  ·  ".join(item for item in guide["supplies"] if item not in listed_cloths)
    y = section(y, "Tissu et fournitures")
    fabric = f"Laize utile {layout['widthCm']:g} cm · longueur à prévoir {layout['purchaseCm']:g} cm"
    if r.get("materialLayouts"):
        fabric = f"{layout.get('fabricLabel', 'Tissu principal')} · {fabric}"
    y = _put(c, _paragraph(fabric.replace(".", ","), width, 10, True), margin, y) - 5
    for item in r.get("materialLayouts", []):
        other = item["layout"]
        line = f"{item['name']} · {other['purchaseCm']:g} cm sur {other['widthCm']:g} cm de laize"
        line = _paragraph(line.replace(".", ","), width, 10)
        if y - line.height < 60:
            finish_page()
            y = section(header(), "Tissu et fournitures (suite)")
        y = _put(c, line, margin, y) - 3
    if supplies:
        supply_text = _paragraph(supplies, width, 10)
        if y - supply_text.height < 53:
            finish_page()
            y = section(header(), "Tissu et fournitures (suite)")
        y = _put(c, supply_text, margin, y) - 10

    def piece_heading(y):
        y = section(y, "Pièces à couper")
        return _put(c, _paragraph(f"Les numéros correspondent aux gabarits du patron {fmt}. "
                                  "Les croquis servent à reconnaître les pièces.", width, 9.5,
                                  color=MUTED), margin, y) - 8

    if y < 145:
        finish_page()
        y = header()
    y = piece_heading(y)
    for i in range(0, len(guide["pieces"]), 2):
        cards = []
        for index in range(i, min(i + 2, len(guide["pieces"]))):
            piece = guide["pieces"][index]
            tile = tiles[index]
            title = _paragraph(f"{piece['number']:02d}   {piece['name']}", piece_width - 49, 10, True)
            how = _paragraph(piece["instruction"], piece_width - 49, 9.5)
            grid_label = (f"{tile['copies']} gabarits {fmt} repérés par matière" if tile["copies"] > 1
                          else f"Gabarit {fmt} · {tile['rows']} rang. × {tile['cols']} col.")
            grid = _paragraph(grid_label, piece_width - 49,
                              8, color=MUTED)
            cards.append((r["pieces"][index]["points"], title, how, grid))
        row_height = max(46, max(title.height + how.height + grid.height + 11
                                 for _, title, how, grid in cards)) + 10
        if y - row_height < 53:
            finish_page()
            y = piece_heading(header())
        for col, (points, title, how, grid) in enumerate(cards):
            x = margin + col * (piece_width + 20)
            _piece_sketch(c, points, x, y - 5, 37, min(40, row_height - 18))
            bottom = _put(c, title, x + 46, y - 3)
            bottom = _put(c, how, x + 46, bottom - 2)
            _put(c, grid, x + 46, bottom - 3)
            c.setLineWidth(.45)
            c.setStrokeColor(FAINT)
            c.line(x, y - row_height + 3, x + piece_width, y - row_height + 3)
        y -= row_height

    y -= 9
    section_label = "Ordre de montage"
    step_width = width - 35
    for number, step in enumerate(guide["steps"], 1):
        title = _paragraph(step["title"], step_width, 12, True)
        refs = None
        if step["pieces"]:
            references = "  ·  ".join(f"{pieces[k]['number']:02d} {pieces[k]['name']}" for k in step["pieces"])
            prefix = "Pièce" if len(step["pieces"]) == 1 else "Pièces"
            refs = _paragraph(f"{prefix}  {references}", step_width, 9, color=MUTED)
        body = _paragraph(step["text"], step_width)
        height = title.height + (refs.height + 2 if refs else 0) + body.height + 15
        if y - height - (25 if number == 1 else 0) < 52:
            finish_page()
            y = section(header(), section_label)
        elif number == 1:
            y = section(y, section_label)
        _label(c, margin, y - 12, f"{number:02d}", 13, True, CLAY)
        y = _put(c, title, margin + 35, y)
        if refs:
            y = _put(c, refs, margin + 35, y - 2)
        y = _put(c, body, margin + 35, y - 3) - 12
    finish_page()


def _tiling(piece, fmt="A4"):
    page = A0 if fmt == "A0" else A4
    tile_w, tile_h = (82.1, 114.9) if fmt == "A0" else (TILE_W, TILE_H)
    xs, ys = zip(*piece["points"])
    w, h = max(xs) - min(xs) + 2 * PAD, max(ys) - min(ys) + 2 * PAD
    cols = max(1, math.ceil((w - OVERLAP) / (tile_w-OVERLAP)))
    rows = max(1, math.ceil((h - OVERLAP) / (tile_h-OVERLAP)))
    return {"xmin": min(xs) - PAD, "ymin": min(ys) - PAD, "cols": cols, "rows": rows,
            "page": page, "tileWidth": tile_w, "tileHeight": tile_h}


def _draw_pleat(c, mark, coord, labels=True):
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
        if labels:
            _label(c, x + 3, y - 9, guide["code"], 8, True, CLAY)

    # An oblique panel division puts the three starts at different heights.
    # Place the transverse arrow in the shared vertical extent of this piece.
    top = max(g["points"][0][1] for g in guides)
    bottom = min(g["points"][-1][1] for g in guides)
    if bottom > top + .8:
        depth = top + min(1.4, (bottom - top) / 2)
        def at_depth(points):
            for a, b in zip(points, points[1:]):
                if min(a[1], b[1]) <= depth <= max(a[1], b[1]) and b[1] != a[1]:
                    t = (depth - a[1]) / (b[1] - a[1])
                    return coord((a[0] + (b[0] - a[0]) * t, depth))
            return coord(points[0])
        start, end = (at_depth(g["points"]) for g in (guides[0], guides[-1]))
        x, y = end
        c.setDash()
        c.setLineWidth(.85)
        c.line(*start, x, y)
        c.line(x - 5, y + 3, x, y)
        c.line(x - 5, y - 3, x, y)
    c.restoreState()


# Widths and dash lengths are printer's points. The mark geometry stays in cm.
STROKES = {
    "cut": (INK, 1.15, ()), "seam": (SEAM, .8, (5, 3)),
    "fold": (CLAY, .8, (8, 2, 1, 2)), "stitch": (SEAM, .8, (1.4, 2)),
    "zipper": (CLAY, 1.05, (6, 1.8)), "dart": (CLAY, .8, (4, 1.6)),
    "button": (CLAY, .75, ()), "buttonhole": (CLAY, .95, ()),
    "opening": (CLAY, 1.05, ()), "placement": (CLAY, .6, (3, 1.5, 1, 1.5)),
}


def _line_style(c, kind):
    color, width, dash = STROKES.get(kind, (CLAY, .7, ()))
    c.setStrokeColor(color)
    c.setLineWidth(width)
    c.setDash(dash)


def _mark_kind(mark):
    kind = mark.get("printRole", mark["type"])
    return {"hem": "fold", "zip": "zipper", "placket": "stitch"}.get(kind, kind)


def _cross(c, x, y):
    c.line(x-2.6, y, x+2.6, y)
    c.line(x, y-2.6, x, y+2.6)


def _bar_ends(c, a, b):
    length = math.dist(a, b)
    if length:
        dx, dy = 2.4*(b[1]-a[1])/length, 2.4*(a[0]-b[0])/length
        for x,y in (a,b):
            c.line(x-dx, y-dy, x+dx, y+dy)


def _draw_legend(c, top, layers, pieces):
    kinds = {_mark_kind(m) for p in pieces for m in p["marks"]} if layers["marks"] else set()
    entries = [("cut", "Tracé de découpe")]
    if layers["seam"]:
        entries.append(("seam", "Tracé de couture"))
    if layers["allowance"]:
        entries.append(("allowance", "Marge comprise"))
    entries.extend((kind, title) for kind, title in (
        ("dart", "Pince et pointe"), ("fold", "Pli / ourlet"), ("stitch", "Ligne de piqûre"),
        ("zipper", "Pose de fermeture"), ("button", "Centre du bouton"), ("buttonhole", "Boutonnière"),
        ("placement", "Placement"), ("notch", "Cran de montage"),
    ) if kind in kinds)
    for i, (kind, title) in enumerate(entries):
        x, y = 40 + (i % 3)*(PAGE_W-80)/3, top - (i//3)*18
        c.saveState()
        _line_style(c, kind)
        if kind == "allowance":
            c.setFillColor(ALLOWANCE)
            c.rect(x, y-2, 25, 6, stroke=0, fill=1)
        elif kind == "dart":
            c.line(x, y-3, x+22, y+2)
            c.line(x+22, y+2, x, y+7)
            c.setDash()
            c.circle(x+22, y+2, 1.7)
        elif kind == "button":
            c.circle(x+12, y+2, 5)
            _cross(c, x+12, y+2)
        elif kind == "notch":
            c.line(x+12, y-3, x+12, y+7)
        else:
            c.line(x, y+2, x+25, y+2)
            if kind == "buttonhole":
                _bar_ends(c, (x, y+2), (x+25, y+2))
        _label(c, x+32, y, title, 8.5)
        c.restoreState()


def _cm(value):
    return f"{value:.2f}".rstrip("0").rstrip(".").replace(".", ",") + " cm"


def printed_mark_label(mark):
    label = mark["label"]
    points, kind = mark["points"], _mark_kind(mark)
    if kind == "dart" and len(points) == 3:
        a, tip, b = points
        mid = [(x+y)/2 for x,y in zip(a,b)]
        return f"{label} · prise {_cm(math.dist(a,b))} · longueur {_cm(math.dist(mid,tip))}"
    if kind == "zipper" and mark.get("finishType") == "zipper":
        return f"{label} · {_cm(sum(math.dist(a,b) for a,b in zip(points,points[1:])))}"
    if kind == "button" and mark.get("diameter") is not None:
        return f"{label} · Ø {_cm(mark['diameter'])}"
    if kind == "buttonhole" and mark.get("finishType") == "buttonhole":
        return f"{label} · {_cm(math.dist(points[0],points[-1]))}"
    return label


def _draw_piece(c, p, coord, layers):
    c.setLineJoin(1)
    if layers["allowance"]:
        band = c.beginPath()
        for boundary in (p["points"], p["seam"]):
            band.moveTo(*coord(boundary[0]))
            for point in boundary[1:]:
                band.lineTo(*coord(point))
            band.close()
        c.setFillColor(ALLOWANCE)
        c.drawPath(band, stroke=0, fill=1, fillMode=0)
    _line_style(c, "cut")
    _path(c, p["points"], coord, close=True)
    if layers["seam"]:
        _line_style(c, "seam")
        _path(c, p["seam"], coord, close=True)
    c.setDash()
    labels = layers["labels"]
    label_boxes = []
    left_edge, right_edge = [op(coord(pt)[0] for pt in p["points"]) for op in (min, max)]
    low, high = [op(coord(pt)[1] for pt in p["points"]) for op in (min, max)]
    for mark in p["marks"] if layers["marks"] else []:
        kind = _mark_kind(mark)
        _line_style(c, kind)
        if mark["type"] == "motif-match":
            x, y = coord(mark["points"][0])
            c.circle(x, y, 2.5)
            c.line(x-4, y, x+4, y)
            c.line(x, y-4, x, y+4)
            right_side = mark["points"][0][0] > (max(p[0] for p in p["points"])+min(p[0] for p in p["points"]))/2
            for index, label in enumerate(mark["label"].split(" / ") if labels else ()):
                offset = -5-c.stringWidth(_text(label), "Helvetica-Bold", 7.5) if right_side else 5
                _label(c, x+offset, y-10*(index+1), label, 7.5, True, CLAY)
            continue
        if mark["type"] == "pleat":
            _draw_pleat(c, mark, coord, labels)
            continue
        pts = [coord(pt) for pt in mark["points"]]
        if len(pts) == 1:
            if kind != "button":
                c.circle(*pts[0], 1.8)
        else:
            _path(c, mark["points"], coord)
        c.setDash()
        if kind == "button":
            _cross(c, *coord(mark.get("center", mark["points"][0])))
        elif kind == "buttonhole" and len(pts) >= 2:
            _bar_ends(c, pts[0], pts[-1])
        elif kind == "dart":
            if len(pts) == 3:
                c.circle(*pts[1], 1.7)
            elif pts[0] == pts[-1]:
                c.circle(*pts[0], 1.7)
                c.circle(*max(pts, key=lambda pt: math.dist(pt, pts[0])), 1.7)
        if not labels or not mark.get("label"):
            continue
        x, y = pts[-1] if mark.get("labelInside") else pts[0]
        caption = printed_mark_label(mark)
        width = c.stringWidth(_text(caption), "Helvetica", 7)
        if kind in ("button", "buttonhole"):
            xs = [pt[0] for pt in pts]
            left, right = min(xs), max(xs)
        else:
            if mark.get("finishType") == "zipper" and len(pts) >= 2:
                # A zip often starts on a neckline or on the hem. Annotate along
                # its tape, clear of the intersection of several pattern lines.
                start, end = pts[0], pts[1]
                dist = math.dist(start, end)
                if dist:
                    t = min(1., 18/dist)
                    x, y = [v+t*(w-v) for v,w in zip(start,end)]
            clearance = .72*cm if mark.get("finishType") == "zipper" and kind == "zipper" else 0
            left, right = x-clearance, x+clearance
        label_x = right+4 if right+width+4 <= right_edge else left-width-4
        label_x = min(max(left_edge, label_x), max(left_edge,right_edge-width))
        if mark.get("labelInside"):
            label_y = y-8 if y<pts[0][1]-1 else y+3
        else:
            label_y = y+3
        label_y = max(low+1, min(high-7, label_y))
        # Search above and below the anchor. Coordinates refer to the full master,
        # so a label keeps exactly the same position in both A4 overlap bands.
        for step in range(1, 25):
            if all(label_x+width+2 <= a or b+2 <= label_x or abs(baseline-label_y) >= 9
                   for a,b,baseline in label_boxes):
                break
            shift = 9*((step+1)//2)*(1 if step%2==0 else -1)
            label_y = max(low+1, min(high-7, y+3+shift))
        label_boxes.append((label_x, label_x+width, label_y))
        _label(c, label_x, label_y, caption, 7, color=CLAY)
    (x, y), (xe, ye) = [coord(point) for point in p["grain"]]
    c.setStrokeColor(INK)
    c.setLineWidth(.55)
    c.line(x, y, xe, ye)
    dx, dy = xe-x, ye-y
    run = math.hypot(dx, dy)
    if run:
        ux, uy = dx/run, dy/run
        for direction in (-1, 1):
            c.line(x, y, x + 5*ux - direction*2.3*uy, y + 5*uy + direction*2.3*ux)
    # Keep identification on the paper after trimming off the tiled page headers.
    if labels and run > 30:
        _grain_label(c, p, coord, (x, y), (xe, ye), run)
    else:
        _label(c, (x+xe)/2 + 4, (y+ye)/2, "DF", 7, color=MUTED)
    if p["fold"]:
        xa, ya = coord(p["seam"][0])
        xb, yb = coord(p["seam"][-1])
        c.saveState()
        fold_right = max(pt[0] for pt in p["seam"]) <= p["seam"][0][0] + 1e-5
        c.translate(xa + (-3 if fold_right else 9), (ya + yb) / 2)
        c.rotate(90)
        _label(c, 0, 0, "MILIEU AU PLI", 8, True)
        c.restoreState()


def _grain_label(c, p, coord, a, b, run):
    from .pattern import _inside
    ux, uy = (b[0]-a[0])/run, (b[1]-a[1])/run
    if ux < -.001 or (abs(ux) <= .001 and uy < 0):
        ux, uy = -ux, -uy
    mid = [(x+y)/2 for x,y in zip(a,b)]
    polygon = [coord(pt) for pt in p["seam"]]
    for title in ("DF · " + p["name"], "DF"):
        width = c.stringWidth(_text(title), "Helvetica-Bold", 7)
        if width + 5 > run:
            continue
        for offset in (3, -9):
            def point(u,v):
                return mid[0]+u*ux-v*uy, mid[1]+u*uy+v*ux
            if all(_inside(point(u,v),polygon) for u in (-width/2,width/2) for v in (offset-1,offset+7)):
                c.saveState()
                c.translate(*point(-width/2,offset))
                c.rotate(math.degrees(math.atan2(uy,ux)))
                _label(c, 0, 0, title, 7, True, MUTED)
                c.restoreState()
                return
    _label(c, mid[0]+3, mid[1], "DF", 7, color=MUTED)


def _registration(c, left, top, row, col, spec):
    c.setStrokeColor(FAINT)
    c.setLineWidth(.5)
    tile_w, tile_h = spec["tileWidth"], spec["tileHeight"]
    x0, x1 = left, left + tile_w * cm
    y0, y1 = top - tile_h * cm, top
    strips = []
    if col:
        strips.append((x0, y0, cm, tile_h * cm))
    if col + 1 < spec["cols"]:
        strips.append((x1 - cm, y0, cm, tile_h * cm))
    if row:
        strips.append((x0, y1 - cm, tile_w * cm, cm))
    if row + 1 < spec["rows"]:
        strips.append((x0, y0, tile_w * cm, cm))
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
    c.rect(x0, y0, tile_w * cm, tile_h * cm)


def _paper_copies(project, piece):
    """Print a template per layer when one printed paper face cannot show the chosen fabrics."""
    settings = project.get("settings", {})
    cuts = piece_cuts(piece)
    if len(cuts) > 1 and settings.get("printFabric") and (settings.get("materialFabrics") or settings.get("pieceFabrics")):
        swatches = [fabric_for_piece(project, piece["id"], cut["material"]) for cut in cuts]
        if any(spec for spec, _ in swatches) and any(s != swatches[0] for s in swatches):
            return [[cut] for cut in cuts]
    # Some tailoring layers are cut net. Both cutting masters must reach paper,
    # including jobs printed without a fabric background.
    if len({bool(cut.get("net")) for cut in cuts}) > 1:
        return [[cut] for cut in cuts]
    return [cuts]


def _sheets(c, r, p, spec, number, layers, allowance_note, textile=None, cloth_label=None, roles=None):
    marks, textile = paper_matches(r, p, roles or [cut["material"] for cut in piece_cuts(p)], textile)
    if marks:
        p = {**p, "marks": [*p["marks"], *marks]}
    page_w, page_h = spec["page"]
    tile_w, tile_h = spec["tileWidth"], spec["tileHeight"]
    left, top = (page_w - tile_w * cm) / 2, page_h - 2.03 * cm
    c.setPageSize(spec["page"])
    for row in range(spec["rows"]):
        for col in range(spec["cols"]):
            label = f"{chr(65 + row)}{col + 1}"
            _label(c, left, page_h - 27, f"{number:02d}  {p['name']}", 13, True)
            _label(c, left, page_h - 41, p["cutInstruction"], 9, color=MUTED)
            detail = allowance_note + ("   ·   "+cloth_label if cloth_label else "")
            _label(c, left, page_h - 52, detail, 8, True, MUTED)
            c.setFillColor(INK)
            c.setFont("Helvetica-Bold", 13)
            c.drawRightString(page_w - left, page_h - 27, label)
            c.setFont("Helvetica", 8)
            c.drawRightString(page_w - left, page_h - 41, f"{spec['rows']} rang. × {spec['cols']} col.")
            path = c.beginPath()
            path.rect(left, top - tile_h * cm, tile_w * cm, tile_h * cm)
            x0 = spec["xmin"] + (tile_w-OVERLAP) * col
            y0 = spec["ymin"] + (tile_h-OVERLAP) * row
            coord = lambda pt: (left + (pt[0] - x0) * cm, top - (pt[1] - y0) * cm)
            if textile:
                c.saveState()
                c.clipPath(path, stroke=0, fill=0)
                paint_fabric(c, textile, p, coord, x0, y0, tile_w, tile_h)
                c.restoreState()
            _registration(c, left, top, row, col, spec)
            c.saveState()
            c.clipPath(path, stroke=0, fill=0)
            _draw_piece(c, p, coord, layers)
            c.restoreState()
            _label(c, left, 23, f"Taille réelle  /  100 %     ·     Révision {r['revision']}", 8, color=MUTED)
            if spec["page"] == A0:
                x = (page_w-10*cm)/2
                c.setStrokeColor(INK)
                c.setLineWidth(.65)
                c.line(x, 20, x+10*cm, 20)
                for tick in range(11):
                    c.line(x+tick*cm, 20, x+tick*cm, 25 if tick in (0,10) else 22)
                _label(c, x+10*cm+7, 18, "Contrôle · 10 cm", 8)
            if layers["marks"] and layers["labels"] and any(m["type"] == "pleat" for m in p["marks"]):
                c.setFillColor(CLAY)
                c.setFont("Helvetica-Bold", 8)
                c.drawRightString(page_w - left, 23, "Pli couché · Amener A sur C, B au fond du pli.")
            c.showPage()


def _master_sheet(c, masters, project, draft, layers):
    """Lay out each distinct cutting template once at its physical size."""
    gutter = 1.2 * cm
    blocks = []
    for number, p, note, cloth_label, textile, roles in masters:
        xs, ys = zip(*p["points"])
        width, height = max(xs) - min(xs), max(ys) - min(ys)
        cell_width = max(11 * cm, (width + 2 * PAD) * cm)
        title = _paragraph(f"{number:02d}   {p['name']}", cell_width, 13, True)
        detail = "   ·   ".join(filter(None, (p["cutInstruction"], note, cloth_label)))
        instructions = _paragraph(detail, cell_width, 8.5, color=MUTED)
        heading = title.height + instructions.height + 10
        blocks.append(dict(piece=p, xmin=min(xs), ymin=min(ys), width=width, height=height,
                           cellWidth=cell_width, cellHeight=heading + (height + 2 * PAD) * cm,
                           title=title, instructions=instructions, heading=heading, textile=textile, roles=roles))

    # Keep narrow parts (collars, plackets) upright and do not alter the grain
    # or rotate any text. Similar heights share a row to avoid wasted paper.
    area = sum((block["cellWidth"] + gutter) * (block["cellHeight"] + gutter) for block in blocks)
    target_width = max(19 * cm, math.sqrt(area), max(block["cellWidth"] for block in blocks))
    shelves = []
    used_width = used_height = 0
    for block in sorted(blocks, key=lambda b: -b["cellHeight"]):
        shelf = next((s for s in shelves if s["nextX"] + block["cellWidth"] <= target_width), None)
        if shelf is None:
            shelf = {"top": used_height + (gutter if shelves else 0), "nextX": 0}
            used_height = shelf["top"] + block["cellHeight"]
            shelves.append(shelf)
        block["x"], block["y"] = shelf["nextX"], shelf["top"]
        end = block["x"] + block["cellWidth"]
        used_width = max(used_width, end)
        shelf["nextX"] = end + gutter
    page_width = max(19 * cm, used_width) + 2 * gutter
    project_name = _paragraph(str(project.get("name") or "Patron sur mesure"), page_width - 2 * gutter, 14, True)
    header = gutter + project_name.height + 32
    page_height = header + used_height + 2.5 * cm
    if max(page_width, page_height) > 14400:
        raise ValueError("Cette planche dépasse 5,08 m. Choisissez les feuilles A4 ou A0 pour imprimer ces gabarits à taille réelle.")
    c.setPageSize((page_width, page_height))
    _label(c, gutter, page_height - gutter, "LISIÈRE  /  PLANCHE DE PATRONAGE", 9, True, MUTED)
    baseline = _put(c, project_name, gutter, page_height - gutter - 7)
    noun = "gabarit" if len(blocks) == 1 else "gabarits"
    _label(c, gutter, baseline - 12, f"{len(blocks)} {noun}   ·   Taille réelle  /  100 %", 9)

    for block in blocks:
        p = block["piece"]
        left, top = gutter + block["x"], page_height - header - block["y"]
        baseline = _put(c, block["title"], left, top)
        _put(c, block["instructions"], left, baseline - 3)
        pattern_top = top - block["heading"] - PAD * cm
        def coord(pt):
            return (left + (pt[0] - block["xmin"] + PAD) * cm,
                    pattern_top - (pt[1] - block["ymin"]) * cm)
        marks, textile = paper_matches(draft, p, block["roles"], block["textile"])
        if marks:
            p = {**p, "marks": [*p["marks"], *marks]}
        c.saveState()
        if textile:
            paint_fabric(c, textile, p, coord, block["xmin"], block["ymin"], block["width"], block["height"])
        _draw_piece(c, p, coord, layers)
        c.restoreState()
    c.setStrokeColor(INK)
    c.setLineWidth(.7)
    c.line(gutter, gutter, gutter + 10 * cm, gutter)
    for tick in range(11):
        c.line(gutter + tick * cm, gutter, gutter + tick * cm, gutter + (6 if tick in (0, 10) else 3))
    _label(c, gutter + 10 * cm + 8, gutter - 2, "Contrôle · 10 cm", 9, True)
    c.showPage()


def _export(project: dict, with_pattern: bool, jpeg=None, piece_ids=None) -> bytes:
    fmt, layers = print_options(project.get("settings", {}))
    r = pattern(project)
    if r["garment"] == "custom":
        from .custom_pattern import require_finished_drawing
        require_finished_drawing(r)
    file = io.BytesIO()
    c = canvas.Canvas(file, pagesize=A4, pageCompression=1)
    title = f"Patron {fmt}" if with_pattern else "Notice de couture"
    c.setTitle(f"Atelier de couture · {title} · {r['revision']}")
    c.setAuthor("Atelier de couture")
    c.setViewerPreference("PrintScaling", "None")
    selected = None if piece_ids is None else set(piece_ids)
    if selected is not None and (not selected or selected - {p["id"] for p in r["pieces"]}):
        raise ValueError("Choisissez au moins une pièce présente dans le patron actuel.")
    printed = [p for p in r["pieces"] if selected is None or p["id"] in selected]
    single = with_pattern and fmt == "planche"
    if selected is not None and not single:
        _calibration(c, r, fmt, layers, printed)
    elif with_pattern and not single:
        _overview(c, r, project)
        _calibration(c, r, fmt, layers, printed)
        for item in r.get("materialLayouts", []):
            other = item["layout"]
            y = _head(c, "Plan de coupe", item["name"])
            _label(c, 40, y, f"Longueur à prévoir · {other['purchaseCm']:g} cm", 12, True)
            _layout_page(c, r, other, y - 22, item["material"])
    copies = [_paper_copies(project, p) for p in r["pieces"]]
    if selected is None and not single:
        guide_format = "A4" if fmt == "planche" else fmt
        tiles = [{**_tiling(p, guide_format), "copies": len(groups)} for p, groups in zip(r["pieces"], copies)]
        _guide_pages(c, project, r, tiles, guide_format)
    if with_pattern:
        textiles = piece_textiles(c, project, printed, jpeg)
        labels = cutting_labels(r)
        sources = {p["id"]:p for p in project.get("settings", {}).get("customPieces", [])}
        masters = []
        for i, (piece, copies_for_piece) in enumerate(zip(r["pieces"], copies), start=1):
            if selected is not None and piece["id"] not in selected:
                continue
            for cuts in copies_for_piece:
                cut = cuts[0]
                role = cut["material"]
                p = piece
                if len(copies_for_piece) > 1:
                    p = {**piece, "name": piece["name"] + " · " + FABRICS[role],
                         "cutInstruction": cut_instruction(piece, cut)}
                if cut.get("net"):
                    p = {**p, "points": piece["seam"]}
                cloths = []
                for layer in cuts:
                    material = layer["material"]
                    label = labels.get((piece["id"], material))
                    if label:
                        cloths.append(FABRICS[material] + " · " + label if len(cuts) > 1 else label)
                label = " / ".join(cloths)
                if c.stringWidth(_text(label), "Helvetica-Bold", 8) > PAGE_W - 85:
                    label = "Tissus par matière et quantités indiqués dans la notice, pièce " + str(i)
                source = sources.get(piece.get("finishSource", piece["id"]), {})
                if cut.get("net") or p["points"] == p["seam"]:
                    margin = "Coupe à vif · sans marge"
                elif (source.get("paper") and not piece.get("finishSource")) or r.get("sourceDesign"):
                    margin = "Marges propres au gabarit"
                else:
                    margin = "Marge courante " + _cm(source.get("allowance", r["allowance"]))
                textile = textiles.get((piece["id"], role))
                roles = [layer["material"] for layer in cuts]
                if single:
                    masters.append((i, p, margin, " / ".join(cloths), textile, roles))
                else:
                    _sheets(c, r, p, _tiling(p, fmt), i, layers, margin, textile, label, roles)
        if single:
            _master_sheet(c, masters, project, r, layers)
    c.save()
    return file.getvalue()


def export_pdf(project: dict, jpeg=None, *, piece_ids=None) -> bytes:
    return _export(project, with_pattern=True, jpeg=jpeg, piece_ids=piece_ids)


def export_guide_pdf(project: dict) -> bytes:
    return _export(project, with_pattern=False)
