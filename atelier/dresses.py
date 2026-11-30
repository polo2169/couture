"""Sleeveless woven dresses. Coordinates follow the stitching lines in centimetres."""
from math import ceil, radians, tan

from .garments import _curve, _enabled, _length, _template
from .guide_robe import dress_steps
from .patch_pockets import CLASSIC, panel_design, placement, pocket_piece
from .pattern import PROFILE_MEASURES, _mark, _number


DRESS_MODELS = {"a-line-dress": "Robe trapèze", "gathered-dress": "Robe à taille froncée",
                "strappy-dress": "Robe à bretelles", "strapless-dress": "Robe bustier"}


def _balance(width, center_flat, y, toward):
    # Keep 2 cm flat at the side seam, and 2 cm beside the back zip.
    x = center_flat + (width - center_flat - 2) / 2
    return _mark("notch", "Raccord des fronces", (x, y), (x, y + toward * .7))


def _skirt_flare(hip_x, hip_y, hem_x, bottom):
    span = bottom - hip_y
    return _curve((hip_x, hip_y), (hip_x + (hem_x - hip_x) / 3, hip_y + span / 3),
                  (hem_x, bottom - span * .22), (hem_x, bottom))[1:]


def _opening(start_y, end_y, *, stop):
    marks = [_mark("zip", "Glissière invisible · milieu dos", (0, start_y), (0, end_y))]
    if stop:
        marks.append(_mark("notch", "Arrêt de glissière", (0, end_y), (.8, end_y)))
    return marks


def _gathered_skirt(pid, width, hip, hem_width, hip_depth, length, allowance, hem, zip_end):
    front = pid == "skirt-front"
    flat = 0 if front else 2
    seam = [(0, 0), (width, 0), (hip, hip_depth), *_skirt_flare(hip, hip_depth, hem_width, length), (0, length)]
    marks = [
        _mark("gather", "Froncer entre les repères", (flat, 0), (flat, .7), (width - 2, .7), (width - 2, 0)),
        _balance(width, flat, 0, 1),
        _mark("notch", "Bassin", (hip, hip_depth), (hip - .7, hip_depth)),
    ]
    edges = {len(seam) - 2: hem}
    if not front:
        marks.extend(_opening(0, zip_end, stop=True))
        edges[-1] = max(1.5, allowance)
    piece = _template(pid, "Jupe froncée devant" if front else "Jupe froncée dos",
                      seam, allowance, marks, fold=front, pair=not front, edges=edges)
    piece["stitchRanges"] = {"side": [1, len(seam)-2]}
    return piece


def draft_dress(project, m, s, profile, allowance, hem):
    model = project.get("patternId", "a-line-dress")
    if model in ("strappy-dress", "strapless-dress"):
        from .dress_bodices import draft_open_dress
        return draft_open_dress(model, m, s, profile, allowance, hem)
    gathered = model == "gathered-dress"
    child = profile == "enfant"
    scale = m["height"] / PROFILE_MEASURES[profile]["height"]
    base_waist = {"femme": 39.5, "homme": 47, "enfant": 32}[profile]
    waist_y = m.get("hpsToWaistBack", base_waist * scale)
    hip_y = waist_y + m["hipDepth"]
    lengths = {"femme": 102, "homme": 110, "enfant": 73} if gathered else {"femme": 96, "homme": 103, "enfant": 68}
    length = _number(s, "length", lengths[profile], ceil(hip_y + hem + 2), 170, "La longueur de robe")
    ease = _number(s, "ease", (6 if child else 8) if gathered else (8 if child else 10), 4, 40, "L’aisance de poitrine")
    hip_ease = _number(s, "hipEase", 6 if child else 8, 2, 40, "L’aisance au bassin")
    flare = _number(s, "flare", 10 if gathered else 22, 0, 80, "L’évasement du bas")
    ratio = _number(s, "gatherRatio", 1.65, 1.2, 2.5, "Le coefficient de fronces", unit="") if gathered else 1
    chest = m["chest"] + ease
    neck = m["neck"] * .205
    front_neck = neck * (1.24 if gathered else 1.07)
    back_neck = neck * .37
    shoulder = m["shoulder"] / 2 - min(1.8, .038 * m["shoulder"])
    drop = (shoulder - neck) * tan(radians(m.get("shoulderSlope", 13)))
    natural_underarm = {"femme": 17, "homme": 21, "enfant": 14}[profile] * scale
    arm_y = waist_y - m.get("waistToArmpit", natural_underarm) + 1
    if not neck + 2 < shoulder < chest / 4 or not max(drop, front_neck) + 3 < arm_y < waist_y - 3:
        raise ValueError("Vérifiez l’encolure, la carrure et les hauteurs de taille et d’aisselle de la robe.")
    if gathered:
        waist = max(m["waist"] + ease * .72, chest * .84)
        skirt_top = waist * ratio
        hip = max(m["hip"], skirt_top) + hip_ease
    else:
        hip = max(m["hip"] + hip_ease, m["waist"] + ease * .72, chest + flare * (hip_y - arm_y) / (length - arm_y))
        waist = max(m["waist"] + ease * .72, chest + (hip - chest) * (waist_y - arm_y) / (hip_y - arm_y))
        skirt_top = waist
    hem_width = hip + flare
    zip_length = ceil(hip_y - back_neck)
    zip_end = back_neck + zip_length
    panels, neck_lengths, arm_lengths = [], [], []
    for pid, depth in (("front", front_neck), ("back", back_neck)):
        front = pid == "front"
        neckline = _curve((0, depth), (neck * .52, depth), (neck * .86, depth * .56), (neck, 0))
        arm = _curve((shoulder, drop), (shoulder - (.8 if front else .3), arm_y * .56),
                     (shoulder - (1.8 if front else .55), arm_y - 1.3), (chest / 4, arm_y))
        neck_lengths.append(_length(neckline))
        arm_lengths.append(_length(arm))
        side = [(waist / 4, waist_y)]
        marks = [_mark("notch", "Taille côté", (waist / 4, waist_y), (waist / 4 - .7, waist_y))]
        # Purchased 4 cm bias is sewn at its first fold, 1 cm from the cut edge.
        edges = {i: 1 for i in range(len(neckline) - 1)}
        edges.update({i: 1 for i in range(len(neckline), len(neckline) + len(arm) - 1)})
        if gathered:
            marks.append(_balance(waist / 4, 0 if front else 2, waist_y, -1))
            side.append((0, waist_y))
            name = "Corsage devant" if front else "Corsage dos"
        else:
            side.extend([(hip / 4, hip_y), *_skirt_flare(hip / 4, hip_y, hem_width / 4, length), (0, length)])
            marks.append(_mark("notch", "Bassin", (hip / 4, hip_y), (hip / 4 - .7, hip_y)))
            edges[len(neckline) + len(arm) + len(side) - 2] = hem
            name = "Devant de robe trapèze" if front else "Dos de robe trapèze"
        if not front:
            edges[-1] = max(allowance, 1.5)
            marks.extend(_opening(back_neck, waist_y if gathered else zip_end, stop=not gathered))
        panels.append(_template(pid, name, [*neckline, *arm, *side], allowance, marks, fold=front, pair=not front, edges=edges))
        total = len(panels[-1]["seam"])
        panels[-1]["stitchRanges"] = {"side": [len(neckline) + len(arm) - 1, total - 2]}
    if gathered:
        panels.extend(_gathered_skirt(pid, skirt_top / 4, hip / 4, hem_width / 4, m["hipDepth"],
                                      length - waist_y, allowance, hem, zip_end - waist_y)
                      for pid in ("skirt-front", "skirt-back"))
    pieces = panels.copy()
    patch = None
    if _enabled(s, "pocket"):
        panel = panels[2] if gathered else panels[0]
        # Keep the mouth clear of the waist join; allow extra room above the hem.
        origin = 0 if gathered else waist_y
        top = 2 if gathered else arm_y + 1
        bottom = (length - waist_y if gathered else length) - hem - 1
        w = min(15, m["hip"] * .126)
        h = w * 1.12
        y = min(origin + m["hipDepth"] * .48, bottom - h)
        x = (skirt_top if gathered else waist) * .145
        patch = panel_design(s, panel, "Poches de robe", x - w / 2, y, w, h, CLASSIC, top, bottom)
        panel["marks"].append(placement(patch))
        pieces.append(pocket_piece(patch, allowance))
    neck_binding = 2 * sum(neck_lengths)
    arm_binding = sum(arm_lengths)
    bias_length = ceil(neck_binding + 2 * arm_binding + 15)
    style = dict(neckWidth=neck, frontNeckDepth=front_neck, backNeckDepth=back_neck, shoulderX=shoulder,
                 shoulderDrop=drop, waistY=waist_y, hipY=hip_y, armholeDepth=arm_y, gatherRatio=ratio,
                 skirtTopCircumference=skirt_top, zipStartY=back_neck, zipEndY=zip_end, zipLength=zip_length,
                 biasLength=bias_length, armholeBindingLength=arm_binding, neckBindingLength=neck_binding)
    supplies = ["Tissu chaîne et trame, coton souple peu extensible",
                f"Biais de 4 cm de large déplié, prévoir {bias_length} cm",
                f"Glissière invisible milieu dos de {zip_length} cm utiles, ou plus longue à raccourcir",
                "Fil assorti"]
    dress = dict(patternId=model, garmentName=DRESS_MODELS[model], pieces=pieces, panels=panels, style=style,
                 finishedChest=chest, finishedWaist=waist, finishedHip=hip, hemCircumference=hem_width,
                 waistY=waist_y, hipY=hip_y, armholeDepth=arm_y, bodyLength=length, length=length, hem=hem,
                 waistbandHeight=0, slitHeight=0, fasteners=dict(buttons=None, zip=dict(position="back", visible=False, length=zip_length)),
                 supplies=supplies, **({"patchPocket": patch} if patch else {}))
    dress["instructions"] = [step["text"] for step in dress_steps(dress)]
    return dress
