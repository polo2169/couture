"""Woven dress blocks with a suspended or a structured bodice. All dimensions are sewn cm."""
from math import ceil

from .dresses import DRESS_MODELS, _opening, _skirt_flare
from .garments import _curve, _enabled, _length, _rectangle, _template
from .guide_robe import dress_steps
from .patch_pockets import CLASSIC, panel_design, placement, pocket_piece
from .pattern import PROFILE_MEASURES, _mark, _number


def _back_zip(style):
    # Open from the top of the back to (or just past) the full hip line.
    start = style["backNeckDepth"]
    length = ceil(style["hipY"] - start)
    style.update(zipStartY=start, zipEndY=start + length, zipLength=length)


def _strappy(m, s, profile, allowance, hem, style):
    waist_y, hip_y, arm, length = (style[k] for k in ("waistY", "hipY", "sideTopY", "length"))
    chest, waist, hip, lower = (style[k] / 4 for k in ("finishedChest", "finishedWaist", "finishedHip", "hemCircumference"))
    width = _number(s, "strapWidth", {"femme": 2, "homme": 2.5, "enfant": 1.5}[profile], .8, 5, "La largeur de bretelle")
    strap_length = _number(s, "strapLength", round(.65 * waist_y, 1), 12, 50, "La longueur de bretelle")
    bridge = m["shoulder"] * .19
    x = min(m["shoulder"] * .29, chest * .65)
    fy, by = ((strap_length - bridge) * v for v in (.46, .54))
    if min(fy, by) < 1 or max(fy, by) > arm - 1:
        raise ValueError("Adaptez la longueur des bretelles à la hauteur disponible au-dessus de l’aisselle.")
    neck = x - width / 2
    pieces, panels, linings = [], [], []
    style.update(strapWidth=width, strapLength=strap_length, strapX=x, frontStrapY=fy, backStrapY=by,
                 frontNeckDepth=fy + waist_y * .13, backNeckDepth=by + waist_y * .065)
    _back_zip(style)
    for pid, anchor, mid_depth in (("front", fy, style["frontNeckDepth"]), ("back", by, style["backNeckDepth"])):
        front = pid == "front"
        inner = _curve((0, mid_depth), (neck * .55, mid_depth), (neck * .72, anchor + .4), (neck, anchor))
        outer = _curve((x + width / 2, anchor), (x + width / 2 + .8, anchor + 1),
                       (chest - 2.5, arm), (chest, arm))
        top = [*inner, *outer]
        style[pid + "TopEdge"] = top
        name = "Devant de robe à bretelles" if front else "Dos de robe à bretelles"
        join = [_mark("strap", "Extrémités de bretelle", (neck, anchor), (x + width / 2, anchor))]
        at_waist = _mark("notch", "Taille côté", (waist, waist_y), (waist - .6, waist_y))
        full = [*top, (waist, waist_y), (hip, hip_y), *_skirt_flare(hip, hip_y, lower, length), (0, length)]
        # Fix the narrow neckline allowance irrespective of the side seam allowance.
        margins = {i: 1 for i in range(len(top) - 1)}
        if not front:
            margins[-1] = max(1.5, allowance)
        panels.append(_template(pid, name, full, allowance, join + [at_waist] +
                                ([] if front else _opening(mid_depth, style["zipEndY"], stop=True)),
                                fold=front, pair=not front, edges={**margins, len(full) - 2: hem}))
        panels[-1]["stitchRanges"] = {"side": [len(top)-1, len(full)-2]}
        lining_contour = [*top, (waist, waist_y), (0, waist_y)]
        lining = _template("lining-" + pid, "Doublure de buste " + ("devant" if front else "dos"),
                           lining_contour, allowance, join.copy(), fold=front, pair=not front,
                           edges={**margins, len(lining_contour) - 2: 1.5})
        lining["material"] = "lining"
        lining["cutInstruction"] += " dans la doublure"
        linings.append(lining)
    # Press-and-fold (four thicknesses) allows a narrow strap in woven cotton
    # without pulling a tiny tube through itself. Both raw long edges meet inside.
    strap = _rectangle("strap", "Bretelle à replier", width * 4, strap_length, allowance,
                       [_mark("fold", "Pli central", (width * 2, 0), (width * 2, strap_length))],
                       pair=True, edges={0: 1, 1: 0, 2: 1, 3: 0})
    strap["cutInstruction"] = "2 bretelles dans le tissu"
    pieces.extend([*panels, strap, *linings])
    return panels, pieces


def _princess_panels(style, allowance):
    """Mirror the sewing curves of adjoining panels horizontally to match their seam lengths."""
    levels = style["bustierLevels"]
    top_y = levels[0]["y"]
    center_top = levels[0]["princessX"]
    inset = 3.
    # Use smooth transitions through each girth so fullness lies at bust level.
    rows = [(top_y, levels[0]["circumference"] / 4, center_top, 0)]
    for a, b in zip(levels, levels[1:]):
        for step in range(1, 7):
            t = step / 6
            soft = t * t * (3 - 2 * t)
            y = a["y"] + t * (b["y"] - a["y"])
            circ = a["circumference"] + soft * (b["circumference"] - a["circumference"])
            split = a["princessX"] + soft * (b["princessX"] - a["princessX"])
            projection = a["frontExtra"] + soft * (b["frontExtra"] - a["frontExtra"])
            rows.append((y, circ / 4, split, projection))
    quarter = levels[0]["circumference"] / 4
    def width_at_side(w, c):
        return inset + center_top + w - 2 * c
    # Between upper edge and bust, the side starts below the princess seam.
    upper_side = style["sideTopY"]
    side_outer = [(width_at_side(quarter, center_top), upper_side),
                  *((width_at_side(w, c), y) for y, w, c, _ in rows if y > upper_side + .001)]
    panels = []
    for pid, mid_y in (("front", style["frontNeckDepth"]), ("back", style["backNeckDepth"])):
        front = pid == "front"
        loc = "devant" if front else "dos"
        # Allocate a little more bust girth to each front quarter, half on
        # either side of the princess seam. The side stitching stays identical.
        sign = 1 if front else -1
        center_seam = [(c + sign * extra / 2, y) for y, _, c, extra in rows]
        side_inner = [(inset + center_top - x, y) for x, y in center_seam]
        style[pid + "BoneLength"] = round(_length(center_seam) - 2, 1)
        upper_center = _curve((0, mid_y), (center_top * .48, mid_y), (center_top * .76, top_y), center_seam[0])
        upper_outer = _curve(side_inner[0], (inset + 1.5, top_y), (side_outer[0][0] - 1.7, upper_side), side_outer[0])
        style[pid + "TopEdge"] = upper_center + [(x + center_top - inset, y) for x, y in upper_outer[1:]]
        central = [*upper_center, *center_seam[1:], (0, style["waistY"])]
        flank = [*upper_outer, *side_outer[1:], *reversed(side_inner[1:])]
        for side, shape, seam, upper in ((False, central, center_seam, upper_center),
                                         (True, flank, side_inner, upper_outer)):
            part_id = ("side-" if side else "") + pid
            marks = []
            for label, depth in (("Poitrine", style["bustY"]), ("Sous-poitrine", style["underbustY"])):
                x, y = min(seam, key=lambda pt: abs(pt[1] - depth))
                marks.append(_mark("notch", label + " · raccord de découpe", (x, y), (x + (.6 if side else -.6), y)))
            margins = {i: 1 for i in range(len(upper)-1)}
            if not front and not side:
                margins[-1] = max(1.5, allowance)
                marks.extend(_opening(mid_y, style["waistY"], stop=False))
            pair = side or not front
            panel = _template(part_id, ("Petit côté " if side else "Milieu ") + loc + " du bustier",
                              shape, allowance, marks, fold=not pair, pair=pair, edges=margins)
            count = 2 if pair else 1
            panel["materialCuts"] = [{"material": material, "quantity": count, "pair": pair} for material in ("fabric", "lining")]
            panel["quantity"] = count * 2
            panel["cutInstruction"] = ("2 en miroir" if pair else "1 au pli") + " en tissu et autant en doublure"
            panels.append(panel)
    style["sideBoneLength"] = round(_length(side_outer) - 2, 1)
    return panels


def _bustier(m, profile, allowance, hem, style):
    chest, waist, hip, lower = (style[k] for k in ("finishedChest", "finishedWaist", "finishedHip", "hemCircumference"))
    waist_y, side_y = style["waistY"], style["sideTopY"]
    child = profile == "enfant"
    ease = chest - m["chest"]
    upper = m.get("upperBust", m["chest"] * (.98 if child else .945)) + ease * .4
    under = m.get("underBust", m["chest"] * (.95 if child else .86)) + ease * .6
    bust_y = m.get("hpsToBust", side_y + (waist_y - side_y) * .30)
    if not side_y + .35 < bust_y < waist_y - 4 or max(upper, under) > chest * 1.12 or min(upper, under) < chest * .66:
        raise ValueError("Vérifiez les tours de poitrine et la hauteur épaule-poitrine du bustier.")
    under_y = bust_y + (waist_y - bust_y) * .53
    princess_y = side_y - .152 * waist_y
    princess_x = upper * .105
    bulge = max(.3, (chest - min(upper, under)) * .105)
    front_extra = min(3, max(0, (m["chest"] - (upper - ease * .4)) * .32))
    style.update(frontNeckDepth=princess_y + waist_y * .055, backNeckDepth=side_y - .012 * waist_y,
                 bustY=bust_y, underbustY=under_y, princessTopY=princess_y, princessX=princess_x,
                 topCircumference=upper, underbustCircumference=under,
                 bustierLevels=[dict(y=y, circumference=c, princessX=x, frontExtra=shift) for y, c, x, shift in
                                ((princess_y, upper, princess_x, 0), (bust_y, chest, princess_x + bulge, front_extra),
                                 (under_y, under, princess_x - .2 * bulge, 0), (waist_y, waist, princess_x - .45 * bulge, 0))])
    _back_zip(style)
    panels = _princess_panels(style, allowance)
    skirt_length = style["length"] - waist_y
    for pid in ("skirt-front", "skirt-back"):
        front = pid == "skirt-front"
        depth = style["hipY"] - waist_y
        seam = [(0, 0), (waist/4, 0), (hip/4, depth), *_skirt_flare(hip/4, depth, lower/4, skirt_length), (0, skirt_length)]
        center_at_waist = style["bustierLevels"][-1]["princessX"]
        marks = [_mark("notch", "Raccord découpe bustier", (center_at_waist, 0), (center_at_waist, .65)),
                 _mark("notch", "Bassin", (hip/4, depth), (hip/4 - .7, depth))]
        margins = {len(seam)-2: hem}
        if not front:
            margins[-1] = max(1.5, allowance)
            marks.extend(_opening(0, style["zipEndY"] - waist_y, stop=True))
        panels.append(_template(pid, "Jupe évasée " + ("devant" if front else "dos"), seam, allowance,
                                marks, fold=front, pair=not front, edges=margins))
        panels[-1]["stitchRanges"] = {"side": [1, len(seam)-2]}
    return panels, panels.copy()


def draft_open_dress(model, m, s, profile, allowance, hem):
    strapped = model == "strappy-dress"
    child = profile == "enfant"
    scale = m["height"] / PROFILE_MEASURES[profile]["height"]
    waist_y = m.get("hpsToWaistBack", {"femme": 39.5, "homme": 47, "enfant": 32}[profile] * scale)
    hip_y = waist_y + m["hipDepth"]
    lengths = {"femme": 98, "homme": 105, "enfant": 70} if strapped else {"femme": 100, "homme": 108, "enfant": 71}
    length = _number(s, "length", lengths[profile], ceil(hip_y + hem + 2), 170, "La longueur de robe")
    ease = _number(s, "ease", (6 if child else 8) if strapped else (4 if child else 3),
                   4 if strapped else 2, 40 if strapped else 8, "L’aisance de poitrine")
    hip_ease = _number(s, "hipEase", 6 if child else 8, 2, 40, "L’aisance au bassin")
    flare = _number(s, "flare", 24 if strapped else 34, 0, 80, "L’évasement du bas")
    chest = m["chest"] + ease
    arm = waist_y - m.get("waistToArmpit", {"femme": 17, "homme": 21, "enfant": 14}[profile] * scale) + 1
    if not 8 < arm < waist_y - 4:
        raise ValueError("Vérifiez la hauteur de taille et la hauteur sous l’aisselle de la robe.")
    waist = max(m["waist"] + ease * .7, chest * .90) if strapped else m["waist"] + ease * .7
    hip = max(m["hip"] + hip_ease, waist + 4)
    style = dict(waistY=waist_y, hipY=hip_y, sideTopY=arm, armholeDepth=arm, length=length,
                 finishedChest=chest, finishedWaist=waist, finishedHip=hip, hemCircumference=hip + flare,
                 gatherRatio=1, skirtTopCircumference=waist)
    if strapped:
        panels, pieces = _strappy(m, s, profile, allowance, hem, style)
    else:
        panels, pieces = _bustier(m, profile, allowance, hem, style)
    zip_length = style["zipLength"]
    patch = None
    if _enabled(s, "pocket"):
        target = next(p for p in panels if p["id"] == ("front" if strapped else "skirt-front"))
        top = arm + 1 if strapped else 2
        bottom = (length if strapped else length - waist_y) - hem - 1
        w = min(15, m["hip"] * .126)
        height = min(w * 1.12, bottom - top - 1)
        y = min((waist_y if strapped else 0) + m["hipDepth"] * .5, bottom - height)
        patch = panel_design(s, target, "Poches de robe", waist * .15 - w/2, y, w, height, CLASSIC, top, bottom)
        target["marks"].append(placement(patch))
        pieces.append(pocket_piece(patch, allowance))
    supplies = ["Tissu chaîne et trame peu extensible", "Doublure de coton souple" if strapped else "Doublure stable en cotonnade serrée",
                f"Glissière invisible milieu dos de {zip_length} cm utiles, ou plus longue à raccourcir", "Fil assorti"]
    if not strapped:
        # The stitch lines already exclude allowances; leave 1 cm spare at each end of each bone.
        stock = ceil(2 * (style["frontBoneLength"] + style["backBoneLength"] + style["sideBoneLength"]) + 6)
        style["waistStayLength"] = ceil(m["waist"] + 5)
        supplies.extend([f"Baleines souples de 6 mm, prévoir {stock} cm, et six coulisses en sergé assorties",
                         f"Gros-grain de taille de 2 cm de large, prévoir {style['waistStayLength']} cm et une agrafe"])
    dress = {k: style[k] for k in ("finishedChest", "finishedWaist", "finishedHip", "hemCircumference", "waistY", "hipY", "armholeDepth")}
    dress.update(patternId=model, garmentName=DRESS_MODELS[model], pieces=pieces, panels=panels, style=style,
                 bodyLength=length, length=length, hem=hem, waistbandHeight=0, slitHeight=0,
                 fasteners={"buttons": None, "zip": {"position": "back", "visible": False, "length": zip_length}},
                 supplies=supplies)
    if patch:
        dress["patchPocket"] = patch
    dress["instructions"] = [step["text"] for step in dress_steps(dress)]
    return dress
