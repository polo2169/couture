"""Optional printed fabric layer. Pattern and garment coordinates are in centimetres."""
import io
import math
import re

from PIL import Image, ImageDraw
from reportlab.lib.units import cm
from reportlab.lib.utils import ImageReader

FORM = "LisiereFabricRepeat"
PAPER = (255, 255, 255)
CREAM = (246, 240, 228)


def _rgb(value):
    if not isinstance(value, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", value):
        value = "#536676"
    return tuple(int(value[i:i+2], 16) for i in (1, 3, 5))


def _blend(base, colour, alpha):
    return tuple(round(a * (1-alpha) + b * alpha) for a, b in zip(base, colour))


def _printed_tile(kind, colour):
    tile = Image.new("RGB", (128, 128), CREAM)
    brush = ImageDraw.Draw(tile)
    if kind == "gingham":
        band = _blend(CREAM, colour, .64)
        brush.rectangle((0, 0, 63, 127), fill=band)
        brush.rectangle((0, 0, 127, 63), fill=band)
        brush.rectangle((0, 0, 63, 63), fill=_blend(band, colour, .64))
    else:
        brush.rectangle((0, 0, 22, 127), fill=colour)
        brush.rectangle((31, 0, 35, 127), fill=colour)
    # The same fine weave drawn by fabrics.js on its 128-pixel design tile.
    brush = ImageDraw.Draw(tile, "RGBA")
    for i in range(0, 128, 3):
        brush.line((i, 0, i, 127), fill=(41, 35, 29, 18))
        brush.line((0, i, 127, i), fill=(255, 255, 255, 18))
    return tile


def piece_textiles(c, project, pieces, jpeg):
    from .fabric_zones import fabric_for_piece, piece_cuts

    settings = project.get("settings", {})
    if settings.get("printFabric", False) is not True:
        return {}
    prepared, textiles = {}, {}
    for piece in pieces:
        for cut in piece_cuts(piece):
            role = cut["material"]
            spec, colour = fabric_for_piece(project, piece["id"], role)
            target = piece["id"], role
            rgb = _rgb(colour)
            if not spec and not (settings.get("pieceFabrics") or settings.get("materialFabrics")
                                 or (role == "fabric" and settings.get("color"))):
                continue
            if spec.get("kind") not in ("photo", "stripe", "gingham"):
                textiles[target] = {"solid": _blend(PAPER, rgb, .29)}
                continue
            sample_id = spec.get("sampleId") if spec["kind"] == "photo" else None
            key = (spec["kind"], rgb, sample_id, spec.get("widthCm", 8), spec.get("angle", 0))
            if key not in prepared:
                form = FORM if not prepared else f"{FORM}{len(prepared) + 1}"
                photo = jpeg.get(sample_id) if isinstance(jpeg, dict) else jpeg
                prepared[key] = _prepare(c, spec, rgb, photo, form)
            textiles[target] = prepared[key]
    return textiles


def _prepare(c, spec, colour, jpeg, form):
    kind = spec.get("kind")
    repeat = spec.get("widthCm", 8)
    angle = spec.get("angle", 0)
    if not all(type(v) in (float, int) and math.isfinite(v) for v in (repeat, angle)) or not (
        .5 <= repeat <= 80 and -180 <= angle <= 180
    ):
        raise ValueError("Vérifiez l’échelle et le sens du tissu à imprimer.")
    if kind == "photo":
        if not jpeg:
            raise ValueError("La photo du tissu est introuvable pour l’impression du patron.")
        with Image.open(io.BytesIO(jpeg), formats=["JPEG"]) as src:
            tile = src.convert("RGB")
    else:
        tile = _printed_tile(kind, colour)
    # One reusable bitmap covers at least 12 cm. Even a 5 mm check needs only
    # a handful of PDF placements per sheet. Images are embedded once per dossier.
    repeat_count = max(1, math.ceil(12 / repeat))
    side = min(tile.width, max(1, 768 // repeat_count))
    tile = tile.resize((side, side), Image.Resampling.LANCZOS)
    # Lighter than the on-screen specimen, so placement marks stay legible in print.
    tile = Image.blend(Image.new("RGB", tile.size, PAPER), tile, .29)
    image = Image.new("RGB", (side*repeat_count, side*repeat_count))
    for row in range(repeat_count):
        for col in range(repeat_count):
            image.paste(tile, (col*side, row*side))
    encoded = io.BytesIO()
    if kind == "photo":
        image.save(encoded, "JPEG", quality=88, optimize=True)
    else:
        image.save(encoded, "PNG")
    encoded.seek(0)
    c.beginForm(form, 0, 0, 1, 1)
    c.drawImage(ImageReader(encoded), 0, 0, width=1, height=1)
    c.endForm()
    return {"width": repeat * repeat_count, "angle": angle, "form": form, "repeatCount": repeat_count}


def paint_fabric(c, textile, piece, coord, x0, y0, viewport_width, viewport_height):
    if not textile:
        return
    shape = c.beginPath()
    shape.moveTo(*coord(piece["points"][0]))
    for v in piece["points"][1:]:
        shape.lineTo(*coord(v))
    shape.close()
    c.saveState()
    if "solid" in textile:
        c.setFillColorRGB(*(v / 255 for v in textile["solid"]))
        c.drawPath(shape, stroke=0, fill=1)
        c.restoreState()
        return
    c.clipPath(shape, stroke=0, fill=0)
    # Positive angles in the SVG preview turn clockwise (y points down).
    # Use exactly the same fabric origin on every paper tile of the piece.
    angle, width = textile["angle"], textile["width"]
    cosine, sine = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    height = textile.get("height", width)
    tx, ty = textile.get("rollOrigin", (0, 0))
    mirror, bias = textile.get("mirror", 1), textile.get("bias", 0)
    cs, sn = math.cos(math.radians(bias)), math.sin(math.radians(bias))
    corners = []
    for px in (x0, x0+viewport_width):
        for py in (y0, y0+viewport_height):
            x = tx + mirror*(px*cs-py*sn)
            y = ty + px*sn+py*cs
            corners.append(((x*cosine + y*sine)/width, (x*sine - y*cosine)/height))
    us, vs = zip(*corners)
    c.translate(*coord((0, 0)))
    if "rollOrigin" in textile:
        c.rotate(bias)
        c.scale(mirror, 1)
        c.translate(-tx*cm, ty*cm)
    c.rotate(-angle)
    c.scale(width * cm, height * cm)
    for row in range(math.floor(min(vs)), math.ceil(max(vs))):
        c.saveState()
        c.translate(math.floor(min(us)), row)
        for _ in range(math.floor(min(us)), math.ceil(max(us))):
            c.doForm(textile["form"])
            c.translate(1, 0)
        c.restoreState()
    c.restoreState()
