"""Carry physical cut positions into the reduced plan and the full-size paper templates."""

from math import cos, radians, sin

from reportlab.lib.colors import HexColor

from .fabric_zones import piece_cuts


def motif_caption(layout):
    motif = layout.get("motif")
    if not motif or not motif["pairs"]:
        return ""
    text = (
        f" Motif de {motif['repeatX']:g} × {motif['repeatY']:g} cm. "
        "Placer les deux repères de même numéro sur le même détail du motif."
    )
    if motif["warnings"]:
        text += " Raccords suspendus : " + ", ".join(w.split()[0] for w in motif["warnings"]) + "."
    return text


def draw_matches(canvas, layout, point):
    canvas.saveState()
    for guide in (layout.get("motif") or {}).get("guides", []):
        for end in ("reference", "target"):
            x, y = point(guide[end])
            canvas.setFillColor(HexColor("#ffffff"))
            canvas.setStrokeColor(HexColor("#713723"))
            canvas.setLineWidth(0.9)
            canvas.circle(x, y, 2.4, stroke=1, fill=1)
            canvas.line(x - 3.8, y, x + 3.8, y)
            canvas.line(x, y - 3.8, x, y + 3.8)
            canvas.setFont("Helvetica-Bold", 6.8)
            canvas.setFillColor(HexColor("#713723"))
            canvas.drawString(x + 3.9, y + 2.8, f"R{guide['number']}")
    canvas.restoreState()


def paper_matches(draft, piece, roles, textile):
    marks, background = [], textile
    # T + mirror * rotate(bias) maps a point on this template to the physical roll.
    for layout in [draft["layout"], *(m["layout"] for m in draft.get("materialLayouts", []))]:
        motif = layout.get("motif")
        if not motif or not motif["configured"]:
            continue
        for copy in layout["placements"]:
            role = copy["cutMaterial"]
            if copy["pieceId"] != piece["id"] or role not in roles:
                continue
            cut = next(cut for cut in piece_cuts(piece) if cut["material"] == role)
            source = piece["seam"] if cut.get("net") else piece["points"]
            px, py = source[0]
            bias = cut.get("bias", 0)
            cs, sn = cos(radians(bias)), sin(radians(bias))
            mirror = -1 if copy["mirrored"] else 1
            tx = copy["points"][0][0] - mirror * (cs * px - sn * py)
            ty = copy["points"][0][1] - (sn * px + cs * py)
            for guide in motif["guides"]:
                for end in ("reference", "target"):
                    if guide[end + "Id"] != copy["id"]:
                        continue
                    x, y = guide[end]
                    vx, vy = (x - tx) * mirror, y - ty
                    x, y = vx * cs + vy * sn, -vx * sn + vy * cs
                    if piece["fold"] and not layout["fabricFold"]:
                        x = px + (abs(x-px) if max(p[0] for p in source) > px+1e-5 else -abs(x-px))
                    count = copy["id"].rsplit(":", 1)[-1]
                    marks.append(
                        {
                            "type": "motif-match",
                            "points": [[x, y]],
                            "label": f"R{guide['number']} · ex. {count}",
                        }
                    )
            if textile and "form" in textile and background is textile:
                count = textile["repeatCount"]
                background = {
                    **textile,
                    "width": motif["repeatX"] * count,
                    "height": motif["repeatY"] * count,
                    "angle": motif["angle"],
                    "rollOrigin": [tx, ty],
                    "mirror": mirror,
                    "bias": bias,
                }
    grouped = []
    for mark in marks:
        x, y = mark["points"][0]
        shared = next(
            (
                other
                for other in grouped
                if abs(other["points"][0][0] - x) < 0.001 and abs(other["points"][0][1] - y) < 0.001
            ),
            None,
        )
        if shared:
            shared["label"] += " / " + mark["label"]
        else:
            grouped.append(mark)
    return grouped, background
