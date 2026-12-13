"""Parametric paper and transfer marks of a studio finish, in the host panel's centimetres."""
import math
import re
from copy import deepcopy

from .garments import _length
from .pattern import _distance_sq, _number, _offset, _point
from .collar_contour import STATIONS, contour_offsets, displacement, paper_controls

NAMES = {"hem":"Ourlet", "cuff":"Poignet", "pocket":"Poche plaquée", "button":"Bouton", "buttonhole":"Boutonnière", "zipper":"Fermeture éclair",
         "fly":"Braguette zippée", "collar":"Col droit", "lining":"Doublure", "topstitch":"Surpiqûre"}
ID = re.compile(r"[A-Za-z][A-Za-z0-9-]{0,48}")


def _path(role, points, label):
    return {"role":role, "points":points, "label":label}


def _publish(owner, finish, paths, **attributes):
    entry = {"id":finish["id"], "type":finish["type"], "paths":paths, **attributes}
    owner.setdefault("finishMarks", []).append(entry)
    for path in paths:
        role = path["role"]
        label = path["label"]
        if finish["type"] == "pocket" and role == "stitch" and not label:
            label = "Piqûre des côtés et du fond"
        if role not in ("lining", "surface") and label:
            if finish["type"] == "button" and role == "outline":
                role = "button"
            elif role == "slit":
                role = "buttonhole"
            elif role == "outline":
                role = "placement"
            mark = {"type":"finish", "printRole":role, "finishType":finish["type"], "label":label,
                    "points":path["points"], "finishId":finish["id"]}
            if role == "button":
                mark["center"] = attributes["center"]
                mark["diameter"] = attributes["diameter"]
            owner["marks"].append(mark)


def _coordinate_system(finish):
    from .custom_pattern import _coordinate
    center = _coordinate(finish.get("position"))
    angle = math.radians(_number(finish, "angle", 0, -360, 360, "L’orientation", unit="°"))
    sign = finish.get("direction", 1)
    if type(sign) not in (int,float) or sign not in (-1, 1):
        raise ValueError("Le sens de la finition est invalide.")
    co, sn = math.cos(angle), math.sin(angle)
    return lambda x,y: _point(center[0]+x*co-y*sign*sn, center[1]+x*sn+y*sign*co)


def _fits(points, owner, name):
    from .custom_pattern import _line_in_piece
    if any(not _line_in_piece(a,b,owner["seam"]) for a,b in zip(points,points[1:]) if a!=b):
        raise ValueError(f"« {name} » dépasse de « {owner['name']} ». Déplacez ou réduisez la finition.")


def _layer_count(owner):
    cuts = owner.get("materialCuts", [])
    if not cuts:
        return owner["quantity"], owner["pair"]
    layer = next((c for c in cuts if c["material"]=="fabric"), cuts[0])
    return layer["quantity"], layer["pair"]


def _placements(owner):
    count, pair = _layer_count(owner)
    return (2*count, True) if owner["fold"] else (count, pair)


def _cut_part(owner, finish, suffix, title, outline, allowance, top_return=0):
    from .custom_pattern import _cut, _grain, _validate_outline
    cut = _cut(outline, allowance, title)
    if top_return:
        cut = _offset(outline, [allowance+top_return]+[allowance]*(len(outline)-1))
        _validate_outline(cut, title)
    quantity, pair = _placements(owner)
    return {"id":owner["id"]+":"+finish["id"]+"-"+suffix,
            "name":title+" · "+owner["name"], "seam":outline, "points":cut,
            "quantity":quantity, "pair":pair, "fold":False, "grain":_grain(outline),
            "material":"fabric", "marks":[], "finishSource":owner["id"], "finishId":finish["id"],
            "cutInstruction":str(quantity)+(" en miroir" if pair else " sur une seule épaisseur")}


def _edge_chain(owner, finish):
    indices = finish.get("edges", [finish.get("edge")])
    count = len(owner["edgePaths"])
    if (not isinstance(indices,list) or not indices or len(indices)>count
            or any(type(i) is not int or not 0<=i<count for i in indices)
            or any(b != (a+1)%count for a,b in zip(indices, indices[1:]))):
        raise ValueError("Choisissez une suite continue de bords sur le contour.")
    if owner.get("fold") and count-1 in indices:
        raise ValueError("Choisissez un bord à assembler ou à rentrer. Le milieu au pli reste sur la pliure du tissu.")
    path = [pt for i in indices for pt in owner["edgePaths"][i][:-1]]
    return indices, [*path, owner["edgePaths"][indices[-1]][-1]]


def _parallel(path, offset):
    """Connect offset segments at their joins, preserving both end stations."""
    normals = []
    for a,b in zip(path,path[1:]):
        length = math.dist(a,b)
        normals.append([-(b[1]-a[1])/length,(b[0]-a[0])/length])
    result = []
    for i, p in enumerate(path):
        closed = path[-1]==path[0]
        a = normals[(i-1)%len(normals)] if closed else normals[max(0,i-1)]
        b = normals[i%len(normals)] if closed else normals[min(i,len(normals)-1)]
        factor = offset/max(.25,1+a[0]*b[0]+a[1]*b[1])
        result.append(_point(*(p[k]+(a[k]+b[k])*factor for k in (0,1))))
    return result


def _stitch_settings(finish, default_rows=1):
    rows = finish.get("rows", default_rows)
    if type(rows) is not int or rows not in (0, 1, 2):
        raise ValueError("Choisissez zéro, un ou deux rangs de piqûre.")
    pitch = _number(finish, "stitchLength", .3, .1, 1, "La longueur de point")
    settings = dict(rows=rows, stitchLength=pitch)
    if "threadColor" in finish:
        color = finish["threadColor"]
        if not isinstance(color, str) or not re.fullmatch(r"#[a-fA-F0-9]{6}", color):
            raise ValueError("Choisissez une couleur de fil valide.")
        settings["threadColor"] = color.lower()
    return settings


def _stitch_note(settings):
    if not settings["rows"]:
        return ""
    count = "un rang" if settings["rows"] == 1 else "deux rangs"
    return f" Surpiquer {count} au point de {settings['stitchLength']*10:g} mm."


def _hem(owner, finish, edge, sign, instructions):
    depth = _number(finish, "depth", 3, .3, 12, "La profondeur d’ourlet")
    style = finish.get("style", "single")
    if style not in ("single", "double", "turnup"):
        raise ValueError("Choisissez un ourlet simple, un double rentré ou un revers.")
    stitch = _stitch_settings(finish)
    first = 0
    paths = [_path("fold", edge, f"Pli d’ourlet {depth:g} cm")]
    if style == "double":
        first = _number(finish, "turnUnder", min(1, depth / 2), .15, depth, "Le premier rentré")
        paths.append(_path("fold", _parallel(edge, -sign*depth), f"Premier rentré {first:g} cm"))
        instructions.append(f"Rentrer le bord de {first:g} cm puis de {depth:g} cm sur l’envers. Presser les deux plis.")
    elif style == "turnup":
        instructions.append(f"Finir le bord, retourner un revers de {depth:g} cm sur l’endroit et presser.")
    else:
        instructions.append(f"Surfiler le bord, rentrer {depth:g} cm vers l’envers suivant la ligne de pli et presser.")
    if stitch["rows"]:
        instructions.append(_stitch_note(stitch).strip())
    else:
        instructions.append("Maintenir le repli à points invisibles.")
    for i in range(stitch["rows"]):
        offset = depth*.85 - i*min(.4, depth*.35)
        paths.append(_path("stitch", _parallel(edge, sign*offset), "Piqûre de l’ourlet" if not i else "Seconde piqûre"))
    _publish(owner, finish, paths, depth=depth, style=style, turnUnder=first,
             returnEdge=_parallel(edge, sign*depth), **stitch)
    return depth, first


def _cuff(owner, finish, edge, sign, allowance, parts, instructions, supplies):
    height = _number(finish, "height", 5, 1, 15, "La hauteur du poignet")
    style = finish.get("style", "band")
    if style not in ("band", "rib", "buttoned"):
        raise ValueError("Choisissez un poignet droit, boutonné ou en bord-côte.")
    ratio = _number(finish, "ratio", .9, .6, 1, "Le rapport du bord-côte", unit="") if style == "rib" else 1
    stitch = _stitch_settings(finish)
    run = _length(edge)
    overlap = 0
    button = None
    if style == "buttoned":
        overlap = _number(finish, "overlap", 3, 1.5, 6, "La croisure du poignet")
        diameter = _number(finish, "diameter", 1.2, .5, 3, "Le diamètre du bouton de manche")
        if overlap > run/2 or diameter+.7 > overlap or diameter+.6 > height:
            raise ValueError("Prévoyez une croisure et un poignet assez larges pour la boutonnière.")
        button = _button_hardware(finish, diameter, "#eee8dd")
        button.update(diameter=diameter)
    length = round(run * ratio + overlap, 5)
    if length < 2:
        raise ValueError("Le montage du poignet doit mesurer au moins 2 cm.")
    title = {"band":"Poignet droit", "rib":"Bord-côte", "buttoned":"Poignet boutonné"}[style]
    outline = [[0,0], [length,0], [length,2*height], [0,2*height]]
    band = _cut_part(owner, finish, "cuff", title, outline, allowance)
    band["cuffPaper"] = {"length":length, "height":height}
    band["marks"].append({"type":"fold", "points":[[0,height],[length,height]], "label":"Pli du poignet"})
    for i in range(1,4):
        x = (length-overlap)*i/4
        band["marks"].append({"type":"notch", "points":[[x,0],[x,.4]], "label":f"Montage {i}/4"})
    if button:
        center = [overlap/2, height/2]
        ring = [_point(center[0]+diameter*.5*math.cos(i*math.tau/32),
                       center[1]+diameter*.5*math.sin(i*math.tau/32)) for i in range(33)]
        slot = [_point(length-overlap/2+side*(diameter+.3)/2, height/2) for side in (-1,1)]
        band["marks"].extend([
            {"type":"notch", "points":[[run,0],[run,.4]], "label":"Fin du montage"},
            {"type":"finish", "printRole":"button", "center":center, "diameter":diameter,
             "label":"Bouton de manche", "points":ring},
            {"type":"finish", "printRole":"buttonhole", "label":"Boutonnière de manche", "points":slot},
        ])
        supplies.append(f"{band['quantity']} bouton(s) de manche de {diameter:g} cm · {owner['name']}")
    offsets = [min(height*.2, .25) + i*min(.4, height*.3) for i in range(stitch["rows"])]
    tracks = []
    for i, offset in enumerate(offsets):
        track = [[0,offset],[length,offset]]
        if button:
            # Return the topstitching around the two finished ends. Keep
            # both rows clear of the slit even with a narrow overlap.
            margin = min(offset, (overlap-diameter-.3)*.4*(i+1)/len(offsets))
            y = min(offset, height*.36*(i+1)/len(offsets))
            track = [[margin,y],[length-margin,y],[length-margin,height-y],
                     [margin,height-y],[margin,y]]
        tracks.append(track)
        band["marks"].append({"type":"finish", "printRole":"stitch", "points":track,
                              "label":"Surpiqûre du poignet"})
    parts.append(band)
    paths = [_path("mount", edge, f"Montage du poignet · {run:.1f} cm")]
    inside = _parallel(edge,sign*min(2, height))
    for i, (a,b) in enumerate(zip(_stations_on_path(edge,4)[1:-1], _stations_on_path(inside,4)[1:-1]), 1):
        paths.append(_path("notch", [a,_point(*(x+.25*(y-x) for x,y in zip(a,b)))], f"Montage {i}/4"))
    _publish(owner, finish, paths, height=height, style=style, ratio=ratio, inside=inside,
             cutId=band["id"], stitchOffsets=offsets, overlap=overlap, button=button,
             cuffStitches=tracks if button else None, slit=slot if button else None, **stitch)
    if button:
        instructions.append(f"Marquer la croisure de {overlap:g} cm au-delà du cran de montage. Plier envers contre envers "
                            f"à {height:g} cm, finir les petits côtés séparément, retourner et monter la bande sur {run:g} cm. "
                            f"Broder la boutonnière de {diameter+.3:g} cm sur la patte et coudre le bouton en vis-à-vis."
                            +_stitch_note(stitch))
        return title
    ease = " Étirer le bord-côte entre les crans." if ratio < 1 else ""
    instructions.append(f"Fermer les petits côtés de la bande de {length:g} cm. Plier envers contre envers à {height:g} cm. "
                        f"Faire coïncider les quarts et assembler les deux épaisseurs au bas de manche.{ease}"+_stitch_note(stitch))
    return title


def _topstitch(owner, finish, sign, instructions):
    from .custom_pattern import _boundary_spans
    _, edge = _edge_chain(owner, finish)
    offset = _number(finish, "offset", .3, .1, 3, "La distance au bord")
    spacing = _number(finish, "spacing", .3, .1, 1, "La longueur de point")
    rows = finish.get("rows", 1)
    color = finish.get("color", "#a76b38")
    if type(rows) is not int or rows not in (1, 2):
        raise ValueError("Choisissez une surpiqûre simple ou double.")
    if not isinstance(color, str) or not re.fullmatch(r"#[a-fA-F0-9]{6}", color):
        raise ValueError("Choisissez une couleur de fil valide.")
    paths = []
    for row in range(rows):
        line = _parallel(edge, sign * (offset + row * .4))
        runs = []
        for a,b in zip(line,line[1:]):
            for lo,hi,inside in _boundary_spans(a,b,owner["seam"]):
                if not inside:
                    continue
                start,end = [_point(*(x + t*(y-x) for x,y in zip(a,b))) for t in (lo,hi)]
                if start == end:
                    continue
                if runs and runs[-1][-1] == start:
                    runs[-1].append(end)
                else:
                    runs.append([start,end])
        if not runs:
            raise ValueError("Le rang de surpiqûre sort de la pièce. Réduisez la distance au bord.")
        paths.extend(_path("stitch", run, f"Surpiqûre · rang {row+1}") for run in runs)
    _publish(owner,finish,paths,color=color,spacing=spacing,rows=rows,offset=offset)
    instructions.append(f"Surpiquer sur l’endroit à {offset:g} cm du bord, au point de {spacing*10:g} mm."
                        + (" Réaliser le second rang à 4 mm du premier." if rows==2 else ""))


def _hem_cut(owner, hems, native_tailoring=False):
    """Extend the corresponding edges of the existing cutline, retaining tailored allowance elsewhere."""
    from .custom_pattern import _signed_area, _validate_outline
    cut = [p for i,p in enumerate(owner["points"]) if p!=owner["points"][i-1]]
    segments = [(a,b,hems.get(i,0)) for i,path in enumerate(owner["edgePaths"])
                for a,b in zip(path,path[1:])]
    sign = 1 if _signed_area(cut)>0 else -1
    amounts = []
    for a,b in zip(cut, cut[1:]+cut[:1]):
        mid = [(a[k]+b[k])/2 for k in (0,1)]
        dx,dy = b[0]-a[0], b[1]-a[1]
        run = math.hypot(dx,dy)
        def cost(seg):
            u,v,_ = seg
            length = math.dist(u,v)
            # Distinct sides can be equidistant at a corner. Prefer a parallel segment.
            cosine = abs((dx*(v[0]-u[0])+dy*(v[1]-u[1]))/(run*length)) if run else 0
            return _distance_sq(mid,u,v) + 4*(1-min(1,cosine))**2
        amounts.append(sign*min(segments,key=cost)[2])
    selected = ", ".join(str(i+1) for i in sorted(hems))
    if not any(amounts):
        raise ValueError(f"Le bord {selected} de « {owner['name']} » est plus court que ce tronçon de coupe. Prolongez la sélection sur le bord voisin.")
    intersections = _offset(cut, amounts)
    result = []
    for i,(p,miter) in enumerate(zip(cut,intersections)):
        before,after = cut[i-1],cut[(i+1)%len(cut)]
        l,r = math.dist(before,p),math.dist(p,after)
        prev,following = [(p[k]-before[k])/l for k in (0,1)],[(after[k]-p[k])/r for k in (0,1)]
        # A change in allowance on a smooth curve is a short return at the
        # edge station. Intersecting nearly parallel lines creates long spikes.
        if not amounts[i] and not amounts[i-1]:
            candidates = [p]
        elif amounts[i]!=amounts[i-1] and prev[0]*following[0]+prev[1]*following[1]>.8:
            candidates = [_point(p[0]+v[1]*a,p[1]-v[0]*a) for v,a in ((prev,amounts[i-1]),(following,amounts[i]))]
        else:
            candidates = [miter]
        for q in candidates:
            if not result or q!=result[-1]:
                result.append(q)
    original = {(tuple(a),tuple(b)) for a,b in zip(cut,cut[1:]+cut[:1])} if native_tailoring else None
    try:
        _validate_outline(result,owner["name"]+" avec ourlet",original)
        if _signed_area(result)*sign <= 0:
            raise ValueError("Contour retourné")
    except ValueError as exc:
        raise ValueError(f"Le rentré au bord {selected} de « {owner['name']} » recoupe le patron. Réduisez sa profondeur ou ajustez les extrémités de l’ourlet.") from exc
    return result


def _lining(base, finish, cuts=None):
    layer = deepcopy(base)
    layer.update(id=base["id"]+":"+finish["id"]+"-lining", name="Doublure · "+base["name"],
                 finishSource=base["id"], finishId=finish["id"], material="lining")
    layer.pop("materialCuts", None)
    layer["quantity"],layer["pair"] = _layer_count(base)
    if cuts:
        layer["materialCuts"] = cuts
        layer.update(quantity=cuts[0]["quantity"],pair=cuts[0]["pair"])
    layer["marks"] = [m for m in layer["marks"] if m["type"] in ("dart","notch","pleat")]
    layer.pop("finishMarks",None)
    layer["cutInstruction"] = f"{layer['quantity']} en doublure"+(" au pli" if layer["fold"] else " en miroir" if layer["pair"] else "")
    return layer


def _button_hardware(finish, width, default_color="#655346"):
    color, holes = finish.get("color",default_color), finish.get("holes",4)
    if not isinstance(color,str) or not re.fullmatch(r"#[a-fA-F0-9]{6}",color):
        raise ValueError("Choisissez une couleur de bouton valide.")
    if type(holes) is not int or holes not in (2,4):
        raise ValueError("Choisissez un bouton à deux ou quatre trous.")
    material = finish.get("buttonMaterial", "resin")
    sewing = finish.get("sewing", "parallel")
    if material not in ("resin", "pearl", "metal", "horn"):
        raise ValueError("Choisissez une matière de bouton.")
    if sewing not in ("parallel", "cross"):
        raise ValueError("Choisissez un passage de fil parallèle ou en croix.")
    thickness = _number(finish, "thickness", min(.55, max(.08, width*.14)), .06, min(1, width*.6), "L’épaisseur du bouton")
    thread = finish.get("threadColor", "#e4ddca")
    if not isinstance(thread, str) or not re.fullmatch(r"#[a-fA-F0-9]{6}", thread):
        raise ValueError("Choisissez une couleur de fil valide.")
    return {"color":color.lower(), "holes":holes, "buttonMaterial":material, "thickness":thickness,
                "threadColor":thread.lower(), "sewing":sewing if holes==4 else "parallel"}


def _button(owner, finish, number, steps, supplies):
    as_button = finish["type"]=="button"
    at = _coordinate_system(finish)
    width = _number(finish,"diameter",1.5,.3,6,"Le diamètre du bouton")
    length = _number(finish,"length",width+.3,.3,10,"La longueur de boutonnière")
    count = finish.get("count",1)
    if type(count) is not int or not 1<=count<=16:
        raise ValueError("Prévoyez entre 1 et 16 boutons ou boutonnières.")
    spacing = _number(finish,"spacing",5,.5,40,"L’espacement")
    if count>1 and spacing < (width if as_button else .3):
        raise ValueError("L’espacement doit séparer les boutons d’une même rangée.")
    hardware = {}
    if as_button:
        hardware = _button_hardware(finish, width)
        material, holes = hardware["buttonMaterial"], hardware["holes"]
    vertical = finish.get("slitDirection", "horizontal")
    if vertical not in ("horizontal", "vertical"):
        raise ValueError("Choisissez le sens de la boutonnière.")
    if not as_button and vertical=="vertical" and count>1 and spacing < length+.1:
        raise ValueError("Les boutonnières se chevauchent. Augmentez l’entraxe.")
    for i in range(count):
        y = i*spacing
        if as_button:
            ring = [at(width*.5*math.cos(j*math.tau/24),y+width*.5*math.sin(j*math.tau/24)) for j in range(24)]
            paths = [_path("outline",ring+[ring[0]],f"Bouton {number}.{i+1}")]
            for dx in (-.135,.135):
                for dy in ((0,) if holes==2 else (-.135,.135)):
                    eyelet = [at(width*(dx+.052*math.cos(j*math.tau/12)),y+width*(dy+.052*math.sin(j*math.tau/12))) for j in range(12)]
                    paths.append(_path("perforation",eyelet+[eyelet[0]],""))
            hardware["axis"] = at(width*.25,y)
        else:
            slit = [at(0,y-length/2),at(0,y+length/2)] if vertical=="vertical" else [at(-length/2,y),at(length/2,y)]
            paths = [_path("slit",slit,f"Boutonnière {number}.{i+1}")]
        _fits(paths[0]["points"],owner,NAMES[finish["type"]])
        _publish(owner,finish,paths,center=at(0,y),diameter=width,**hardware)
    if as_button:
        kind = {"resin":"résine", "pearl":"nacre", "metal":"métal", "horn":"corne"}[material]
        supplies.append(f"{count*_placements(owner)[0]} bouton(s) de {width:g} cm à {holes} trous · {kind} · {owner['name']}")
        steps.append("Reporter les centres sur l’endroit. Coudre les boutons après avoir marqué leur position à travers les boutonnières en vis-à-vis.")
    else:
        steps.append(f"Stabiliser la patte, broder les ouvertures de {length:g} cm et les fendre entre les arrêts.")


def _pocket(owner, finish, allowance, parts, steps):
    from .patch_pockets import local_outline
    w = _number(finish,"width",12,2,60,"La largeur de poche")
    h = _number(finish,"height",14,2,65,"La hauteur de poche")
    ret = _number(finish,"depth",2,.5,6,"Le rentré de poche")
    shape = finish.get("shape","square")
    if shape not in ("round","square","point","shield"):
        raise ValueError("Choisissez une forme de poche.")
    at = _coordinate_system(finish)
    if shape == "shield":
        side = h - min(w * .23, h * .25)
        outline = [[0,0],[w,0],[w,side],[w/2,h],[0,side]]
    else:
        outline = local_outline(shape,w,h,[])
    imprint = [at(x-w/2,y-h/2) for x,y in outline]
    _fits(imprint+[imprint[0]],owner,"Poche")
    paths = [_path("outline",imprint+[imprint[0]],"Placement de poche"),
             _path("opening",imprint[:2],"Entrée libre"),
             _path("stitch",imprint[1:]+imprint[:1],"")]
    part = _cut_part(owner,finish,"pocket","Poche plaquée",outline,allowance,ret)
    _publish(owner,finish,paths,cutId=part["id"],depth=ret)
    part["marks"].extend([
        {"type":"fold","label":f"Rentré de poche {ret:g} cm","points":outline[:2]},
        {"type":"finish","label":"Côtés et fond à plaquer","points":outline[1:]+outline[:1]},
    ])
    parts.append(part)
    steps.append(f"Replier le haut de la poche de {ret:g} cm. Rentrer les côtés et le fond, poser sur le repère et surpiquer ces trois côtés en laissant l’entrée libre.")


def _front_halves(edge, inside):
    remaining = _length(edge)/2
    for i, (a,b) in enumerate(zip(edge,edge[1:])):
        segment = math.dist(a,b)
        if remaining <= segment+1e-8:
            t = min(1, remaining/segment)
            mid = _point(*(v+(w-v)*t for v,w in zip(a,b)))
            def split(path):
                if mid == a:
                    return path[:i+1], path[i:]
                if mid == b:
                    return path[:i+2], path[i+1:]
                q = _point(*(v+(w-v)*t for v,w in zip(path[i],path[i+1])))
                return path[:i+1]+[q], [q]+path[i+1:]
            first, second = split(edge)
            inner_a, inner_b = split(inside)
            return (second,inner_b),(first,inner_a)
        remaining -= segment
    raise ValueError("L’encolure doit relier les deux épaules.")


def _split_neckline(owner, finish, front_edges, front_path, front_inside, back, back_edges, back_path, back_inside, pieces, seams, ids):
    """Walk freely from one front opening to the other, via the shoulder seams."""
    from .custom_pattern import _signed_area
    ref = finish["otherFront"]
    if not isinstance(ref,dict) or not isinstance(ref.get("pieceId"),str) or ref["pieceId"] not in ids or ref["pieceId"] in (owner["id"],back["id"]):
        raise ValueError("Choisissez un second pan devant distinct du premier pan et du dos.")
    other = pieces.get(ref["pieceId"])
    if not other:
        return []
    other_edges, other_path = _edge_chain(other,ref)
    if other.get("fold") or other_path[0]==other_path[-1]:
        raise ValueError("Le second pan doit porter une encolure ouverte, de la patte à l’épaule.")
    for key in ("first","reverse"):
        if key in ref and type(ref[key]) is not bool:
            raise ValueError("Le sens de montage du second pan est invalide.")
    inside = _parallel(other_path,1 if _signed_area([p for path in other["edgePaths"] for p in path[:-1]])>0 else -1)
    linked_mark = {**finish,"id":owner["id"]+":"+finish["id"]}
    fronts = [(owner,finish,front_edges,front_path,front_inside),(other,linked_mark,other_edges,other_path,inside)]
    if ref.get("first"):
        fronts.reverse()

    def neighbours(panel,edges):
        n = len(panel["edgePaths"])
        return [(edges[0]-1)%n,(edges[-1]+1)%n]
    back_sides = neighbours(back,back_edges)
    result = []
    back_starts = set()
    for index,(piece,mark,edges,path,interior) in enumerate(fronts):
        sides = neighbours(piece,edges)
        shoulders = set()
        for seam in seams:
            a,b = seam["a"],seam["b"]
            if a["pieceId"]==back["id"]:
                a,b = b,a
            if a["pieceId"]==piece["id"] and b["pieceId"]==back["id"] and a["edge"] in sides and b["edge"] in back_sides:
                shoulders.add(sides.index(a["edge"]))
                back_starts.add(back_sides.index(b["edge"])^index)
        if len(shoulders)>1:
            raise ValueError("Un demi-devant doit rejoindre une seule épaule du dos.")
        shoulder = next(iter(shoulders), 0 if path[0][1]<path[-1][1] else 1)
        reverse = shoulder==index
        if piece is other and "reverse" in ref:
            reverse = ref["reverse"]
        result.append((piece,mark,path[::-1] if reverse else path,interior[::-1] if reverse else interior))
    if len(back_starts)>1:
        raise ValueError("Les deux pans devant doivent rejoindre deux épaules différentes du dos.")
    reverse = finish["backNeck"].get("reverse")
    if reverse is None:
        reverse = bool(next(iter(back_starts),0))
    result.insert(1,(back,linked_mark,back_path[::-1] if reverse else back_path,back_inside[::-1] if reverse else back_inside))
    return result


def _neckline_segments(owner, finish, front_edges, front_path, front_inside, pieces, seams, ids):
    from .custom_pattern import _signed_area
    ref = finish["backNeck"]
    if not isinstance(ref,dict) or not isinstance(ref.get("pieceId"),str) or ref["pieceId"]==owner["id"]:
        raise ValueError("Choisissez une pièce de dos différente pour le col complet.")
    if ref["pieceId"] not in ids:
        raise ValueError("La pièce de dos de ce col est introuvable.")
    back = pieces.get(ref["pieceId"])
    if not back:
        return []
    back_edges, back_path = _edge_chain(back,ref)
    if owner.get("fold") or back.get("fold") or front_path[0]==front_path[-1] or back_path[0]==back_path[-1]:
        raise ValueError("Le col complet se monte sur un devant et un dos entiers, d’une épaule à l’autre.")
    reverse = ref.get("reverse")
    if reverse is not None and type(reverse) is not bool:
        raise ValueError("Le sens de l’encolure dos est invalide.")
    back_sign = 1 if _signed_area([p for path in back["edgePaths"] for p in path[:-1]])>0 else -1
    if "otherFront" in finish:
        return _split_neckline(owner,finish,front_edges,front_path,front_inside,back,back_edges,back_path,
                               _parallel(back_path,back_sign),pieces,seams,ids)
    if reverse is None:
        front_side = {(front_edges[0]-1)%len(owner["edgePaths"]):0,(front_edges[-1]+1)%len(owner["edgePaths"]):1}
        back_side = {(back_edges[0]-1)%len(back["edgePaths"]):0,(back_edges[-1]+1)%len(back["edgePaths"]):1}
        directions = set()
        for seam in seams:
            a,b = seam["a"],seam["b"]
            if a["pieceId"]==back["id"]:
                a,b = b,a
            if (a["pieceId"]==owner["id"] and b["pieceId"]==back["id"]
                    and a["edge"] in front_side and b["edge"] in back_side):
                directions.add(front_side[a["edge"]]==back_side[b["edge"]])
        if len(directions)>1:
            raise ValueError("Les coutures d’épaule donnent deux sens différents. Précisez le sens du montage dos.")
        reverse = next(iter(directions), _signed_area([p for path in owner["edgePaths"] for p in path[:-1]])*back_sign<0)
    back_inside = _parallel(back_path,back_sign)
    if reverse:
        back_path,back_inside = back_path[::-1],back_inside[::-1]
    leading,trailing = _front_halves(front_path,front_inside)
    return [(owner,finish,*leading), (back,{**finish,"id":owner["id"]+":"+finish["id"]},back_path,back_inside),
            (owner,finish,*trailing)]


def _collar_parts(owner, finish, allowance, sections, parts, steps):
    from .custom_pattern import _validate_outline
    shape = finish.get("shape", "straight")
    if shape not in ("straight", "point", "round", "spread", "mandarin"):
        raise ValueError("Choisissez une forme de col.")
    height = _number(finish, "height", 3, 1, 12, "La hauteur du pied de col")
    angle = _number(finish, "foldAngle", 155, 0, 180, "L’angle de rabattement", unit="°")
    complete = "backNeck" in finish
    runs = [_length(path) for _,_,path,_ in sections]
    run = sum(runs)
    divisions = [0]
    for length in runs:
        divisions.append(divisions[-1]+length/run)
    divisions[-1] = 1
    middle_back = (divisions[1]+divisions[2])/2 if complete else .5
    split = "otherFront" in finish
    def section_info(i,path):
        if not complete:
            return {}
        shoulders = [path[0],path[-1]] if i==1 or split else [sections[0][2][-1],sections[2][2][0]]
        return dict(collarSection=i,collarStart=divisions[i]*run,shoulders=shoulders,splitFront=split and i!=1)
    stitch = _stitch_settings(finish, 0)
    mount = dict(height=height, foldAngle=angle, shape=shape, **stitch)
    def edge_stitches(part, inner, outer):
        for row in range(stitch["rows"]):
            offset = .25+row*.4
            points = []
            for a,b in zip(inner,outer):
                fraction = min(.65, offset/max(.01, math.dist(a,b)))
                points.append(_point(*(v+(u-v)*fraction for u,v in zip(a,b))))
            part["marks"].append({"type":"finish", "printRole":"stitch", "points":points, "label":f"Surpiqûre du col · rang {row+1}"})
    edits = contour_offsets(finish)
    if shape == "straight":
        run = round(run,5)
        def leaf_point(t):
            advance, lift = displacement(edits, "leaf", t)
            if height+lift < .05:
                raise ValueError("Le tombant doit rester au-delà de la cassure du col.")
            return _point(run*t+advance, 2*height+lift)
        ticks = [i/32 for i in range(33)] if "leaf" in edits else [0, 1]
        outline = [[0,0], [run,0], *[leaf_point(t) for t in reversed(ticks)]]
        _validate_outline(outline, "Col droit")
        collar = _cut_part(owner, finish, "collar", "Col droit", outline, allowance)
        collar["collarPaper"] = paper_controls("leaf", lambda t: {"point":leaf_point(t),"normal":[0,1]}, ticks)
        collar["marks"] = [{"type":"fold", "points":[[0,height],[run,height]], "label":"Cassure du col"}]
        edge_stitches(collar, [[run*t,height] for t in ticks], [leaf_point(t) for t in ticks])
        if complete:
            for t,label in [(divisions[1],"Épaule 1"),(middle_back,"Milieu dos"),(divisions[2],"Épaule 2")]:
                collar["marks"].append({"type":"notch","points":[_point(t*run,0),_point(t*run,.4)],"label":label})
        parts.append(collar)
        for i,(piece,mark,edge,inside) in enumerate(sections):
            start,stop = divisions[i:i+2]
            local = section_info(i,edge)
            if "leaf" in edits:
                stations = [start,*[t for t in ticks if start<t<stop],stop]
                local["collarProfile"] = [[(t-start)/(stop-start),leaf_point(t)[1]-height,leaf_point(t)[0]-run*t,height] for t in stations]
            _publish(piece,mark,[_path("neckline",edge,"Montage du col droit")],cutId=collar["id"],inside=inside,**local,**mount)
        steps.append(f"Assembler le premier long bord du col à l’encolure sur {run:g} cm. Marquer la cassure à {height:g} cm et rabattre le tombant vers l’endroit. L’angle de rabattement à l’essayage est de {angle:g}°.")
        if split:
            steps.append("Aligner chaque extrémité du col sur le bord de l’ouverture devant et faire correspondre les crans d’épaule et de milieu dos.")
        if stitch["rows"]:
            steps.append(_stitch_note(stitch).strip())
        return "Col droit"

    mandarin = shape == "mandarin"
    fall = 0 if mandarin else _number(finish, "fallHeight", 5, 1, 16, "La hauteur du tombant")
    # Draft the stand along an arc. Its upper line also cuts the leaf,
    # so these two sewing lengths agree even around a rounded end.
    half_angle = min(.24, run / (height + fall) * .06)
    radius = run / (2 * half_angle)
    join_length = run * (1 + height / radius)
    corner = min(height*.48 if mandarin else fall*.93, join_length * .24)
    if shape in ("round","mandarin"):
        end = corner / join_length
        tips = [end*(1-math.cos(math.pi*i/16)) for i in range(8)]
    else:
        spread = _number(finish, "spread", .68 if shape=="spread" else .32, 0, .95, "L’écartement des pointes", unit="")
        end = min(fall * 1.4 / join_length, .32)
        tips = [end*i/4 for i in range(4)]
    ticks = [*tips, *(end + (1-2*end)*i/16 for i in range(17)), *(1-t for t in reversed(tips))]
    # Keep authored stations even when the neckline changes. Merge near
    # duplicates to avoid sub-millimetre mitres on the cut line.
    ticks = sorted((*STATIONS, *(t for t in ticks if all(abs(t-u)*run > .025 for u in STATIONS))))
    if complete:
        # A shoulder can lie almost on a sampling station. Keep exactly
        # the notch and avoid a tiny segment in the cutting allowance.
        notches = [divisions[1],middle_back,divisions[2]]
        ticks = sorted((*notches, *(t for t in ticks if all(abs(t-v)*run>.025 for v in notches))))
    radius = run / sum(2*math.sin(half_angle*(b-a)) for a,b in zip(ticks,ticks[1:]))
    def station(t):
        direction = (2*t-1) * half_angle
        nx, ny = math.sin(direction), math.cos(direction)
        left = min(t, 1-t) * join_length
        width = height + displacement(edits, "stand", t)[1]
        if shape in ("round", "mandarin"):
            depth = fall
            if left < corner:
                inset = corner - math.sqrt(max(0, corner**2 - (corner-left)**2))
                if mandarin:
                    width -= inset
                else:
                    depth -= inset
            advance = 0
        else:
            tip = max(0, 1 - min(t, 1-t) / end)**2
            depth = fall - min(fall*.24, join_length*.06)*(1-tip)
            advance = min(fall*spread, join_length*.16) * tip * (-1 if t < .5 else 1)
            if complete:
                advance = -advance
        extra, lift = (0,0) if mandarin else displacement(edits, "leaf", t)
        advance += extra
        depth += lift
        if width < .1 or (not mandarin and depth < .025):
            raise ValueError("Le pied et le tombant du col doivent conserver une largeur positive.")
        x, y = radius * (nx + math.sin(half_angle)), radius * (ny - math.cos(half_angle))
        return ([t,depth,advance,width], _point(x,y), _point(x+width*nx,y+width*ny),
                _point(x+(width+depth)*nx+advance*ny, y+(width+depth)*ny-advance*nx), [nx,ny])

    title = {"round":"Col arrondi", "spread":"Col italien", "point":"Col chemise en pointe", "mandarin":"Col mao"}[shape]
    profile, neck, join, outer, _ = [list(row) for row in zip(*(station(t) for t in ticks))]
    _validate_outline(neck + join[::-1], "Pied de col")
    stand = _cut_part(owner, finish, "stand", title if mandarin else "Pied de col", neck + join[::-1], allowance)
    patterns = [("stand", stand, 2)]
    if mandarin:
        edge_stitches(stand, neck, join)
    else:
        _validate_outline(join + outer[::-1], title)
        collar = _cut_part(owner, finish, "collar", title, join + outer[::-1], allowance)
        patterns.append(("leaf", collar, 3))
        edge_stitches(collar, join, outer)
    for role, part, index in patterns:
        def control(t):
            sample = station(t)
            return {"point":sample[index], "normal":sample[4]}
        part["collarPaper"] = paper_controls(role,control,ticks)
        part["quantity"] *= 2
        part["cutInstruction"] = f"{part['quantity']} en tissu, pour le dessus et le dessous"
        if not mandarin:
            part["marks"].insert(0, {"type":"finish", "label":"Assemblage pied et tombant", "points":join})
    middle = min(range(len(ticks)),key=lambda i:abs(ticks[i]-middle_back))
    for role,part,_ in patterns:
        direction = -1 if role=="stand" else 1
        x, y = join[middle]
        part["marks"].append({"type":"notch", "label":"Milieu dos" if complete else "Milieu du montage", "points":[[x,y],_point(x,y+direction*.4)]})
        if complete:
            for number,location in enumerate(divisions[1:-1],1):
                x,y = join[ticks.index(location)]
                part["marks"].append({"type":"notch","label":f"Épaule {number}","points":[[x,y],_point(x,y+direction*.4)]})
    if complete:
        for i,label in ((ticks.index(divisions[1]),"Épaule 1"),(middle,"Milieu dos"),(ticks.index(divisions[2]),"Épaule 2")):
            x,y = neck[i]
            stand["marks"].append({"type":"notch","label":label+" · encolure","points":[[x,y],_point(x,y+.4)]})
    parts.extend(part for _,part,_ in patterns)
    for i,(piece,mark,path,inside) in enumerate(sections):
        start,stop = divisions[i:i+2]
        section = [[(t-start)/(stop-start),d,a,w] for t,d,a,w in profile if start<=t<=stop]
        montage = [_path("neckline",path,"Montage du pied de col")]
        if complete:
            if i==0:
                montage.append(_path("notch",[path[0],inside[0]],"Extrémité devant" if split else "Milieu devant"))
            if i==2 and split:
                montage.append(_path("notch",[path[-1],inside[-1]],"Extrémité devant"))
            if i==1:
                mid = _front_halves(path,inside)[0]
                montage.append(_path("notch",[mid[0][0],mid[1][0]],"Milieu dos"))
        cuts = dict(cutId=stand["id"], standOnly=True) if mandarin else dict(cutId=collar["id"], standCutId=stand["id"])
        _publish(piece,mark,montage,collarProfile=section,inside=inside,**cuts,**section_info(i,path),**mount)
    if complete:
        start = "Placer une extrémité du col sur le bord de chacun des deux pans devant." if split else "Faire partir les deux extrémités du col du milieu devant."
        steps.append(start+" Aligner les crans d’épaule et de milieu dos avant de fermer le pied.")
    if mandarin:
        steps.append(f"Piquer les deux épaisseurs du col mao le long du haut et des bouts arrondis. Retourner, presser et monter sur les {run:g} cm d’encolure."+_stitch_note(stitch))
        return title
    stand_text = "pieds de col retouchés" if "stand" in edits else f"pieds de {height:g} cm"
    steps.append(f"Piquer les deux épaisseurs du tombant sur le bord extérieur, dégarnir et retourner. "
                 f"Placer le tombant entre les deux {stand_text} en faisant coïncider les crans. "
                 f"Assembler le pied sur les {run:g} cm d’encolure, puis rabattre le col à {angle:g}°."+_stitch_note(stitch))
    return title


ZIP_STYLES = {"metal":"métallique", "molded":"injectée", "coil":"spiralée", "invisible":"invisible"}


def _zip_options(finish):
    style = finish.get("zipStyle", "metal")
    pull = finish.get("zipPull", "classic")
    if not isinstance(style, str) or style not in ZIP_STYLES or pull not in ("classic", "ring", "slim"):
        raise ValueError("Choisissez une chaîne et une tirette de fermeture valides.")
    sew_below = finish.get("sewBelow", False)
    if type(sew_below) is not bool or sew_below and finish["type"]!="zipper":
        raise ValueError("La couture sous le zip doit être activée ou désactivée.")
    separable = finish.get("separable", finish["type"]=="zipper" and style!="invisible" and not sew_below)
    if type(separable) is not bool or separable and (finish["type"]=="fly" or style=="invisible" or sew_below):
        raise ValueError("Cette fermeture exige un arrêt fixe en bas.")
    width = _number(finish,"chainWidth",.5,.3,1,"La largeur de chaîne")
    tape = _number(finish,"tapeWidth",1,.7,2.5,"La largeur du demi-ruban")
    if tape < width/2 + .3:
        raise ValueError("Élargissez le demi-ruban pour laisser au moins 3 mm à côté des dents.")
    options = dict(zipStyle=style, zipPull=pull, chainWidth=width, tapeWidth=tape, separable=separable, sewBelow=sew_below,
                   **_stitch_settings(finish, 0 if style=="invisible" else 1))
    for key, default in (("tapeColor","#414956"), ("teethColor","#c6b392"), ("sliderColor","#c6b392")):
        value = finish.get(key,default)
        if not isinstance(value,str) or not re.fullmatch(r"#[a-fA-F0-9]{6}",value):
            raise ValueError("Choisissez une couleur de fermeture valide.")
        options[key] = value.lower()
    return options


def _zip_description(options):
    kind = ZIP_STYLES[options["zipStyle"]]
    base = "séparable" if options["separable"] else "à arrêt fixe"
    return f"{kind} {base} · chaîne {options['chainWidth']*10:g} mm · demi-ruban {options['tapeWidth']*10:g} mm"


def _zip_section(path, limits):
    """Clip in sewing order by arc length, keeping vertices inside the selected interval."""
    if (not isinstance(limits, list) or len(limits) != 2 or
            any(type(v) not in (float, int) or not 0 <= v <= 1 for v in limits) or limits[0] >= limits[1]):
        raise ValueError("Indiquez le haut puis la base du ruban sur le bord.")
    length = _length(path)
    start, end = (v * length for v in limits)
    if end - start < .5 - 1e-6:
        raise ValueError("Prévoyez au moins 5 mm entre les deux extrémités du zip.")
    section = []
    at = 0
    for a, b in zip(path, path[1:]):
        span = math.dist(a, b)
        if span and at + span > start and at < end:
            for distance in (max(start, at), min(end, at+span)):
                t = (distance-at)/span
                point = _point(*(x+(y-x)*t for x,y in zip(a,b)))
                if not section or point != section[-1]:
                    section.append(point)
        at += span
    return section


def _zipper_tape(owner, ref, mark, label, options):
    from .custom_pattern import _signed_area
    _, path = _edge_chain(owner, ref)
    if path[0] == path[-1]:
        raise ValueError("Choisissez une chaîne ouverte de bords pour le ruban de fermeture.")
    sign = 1 if _signed_area([p for edge in owner["edgePaths"] for p in edge[:-1]]) > 0 else -1
    # Opposite center-front edges normally have opposite contour directions.
    reverse = ref.get("reverse", (path[-1][1], path[-1][0]) < (path[0][1], path[0][0]))
    if type(reverse) is not bool:
        raise ValueError("Le sens de montage du ruban est invalide.")
    if reverse:
        path = path[::-1]
        sign *= -1
    full_path = path
    if "zipRange" in ref:
        path = _zip_section(path, ref["zipRange"])
    inside = _parallel(path, sign * options["tapeWidth"])
    paths = [_path("zipper", path, label)]
    room = options["tapeWidth"] - options["chainWidth"]/2
    for i in range(options["rows"]):
        offset = options["tapeWidth"] - min(.3, room*.35)*(1+i)
        paths.append(_path("stitch", _parallel(path,sign*offset), "Piqûre du ruban" if not i else "Seconde piqûre"))
    for k, name in ((0,"Haut du zip"),(-1,"Base du zip")):
        paths.append(_path("notch",[path[k],inside[k]],name))
    if options["sewBelow"]:
        end = ref.get("zipRange", [0, 1])[1]
        if (1-end)*_length(full_path) < .5 - 1e-6:
            raise ValueError("Laissez au moins 5 mm sous le zip pour prolonger la couture.")
        paths.append(_path("stitch", _zip_section(full_path, [end, 1]), "Couture sous le zip"))
    _publish(owner, mark, paths, tapeEdge=inside, **options)
    return path


def _stations_on_path(path, intervals):
    path = [p for i,p in enumerate(path) if not i or p != path[i-1]]
    if len(path)==1:
        return path * (intervals+1)
    lengths = [math.dist(a, b) for a, b in zip(path, path[1:])]
    total = sum(lengths)
    points, segment, start = [path[0]], 0, 0
    for i in range(1, intervals):
        distance = total*i/intervals
        while segment < len(lengths)-1 and distance >= start+lengths[segment]:
            start += lengths[segment]
            segment += 1
        t = (distance-start)/lengths[segment]
        points.append(_point(*(a+(b-a)*t for a,b in zip(path[segment], path[segment+1]))))
    return [*points, path[-1]]


def _fly(owner, finish, allowance, parts, steps, supplies):
    options = _zip_options(finish)
    length = _number(finish,"length",14,4,36,"La longueur de glissière")
    width = _number(finish,"width",3,1.5,8,"La largeur du parement")
    at = _coordinate_system(finish)
    zip_line = [at(0,0),at(0,length)]
    tape_offset = min(.5,width/4)
    stitch_width = width-tape_offset-.2
    stitch_path = [[stitch_width,0],[stitch_width,length-2],[stitch_width*.8,length-1],[stitch_width*.5,length-.35],[0,length]]
    fly_curve = [at(x,y) for x,y in stitch_path]
    _fits(zip_line,owner,"Glissière")
    _fits(fly_curve,owner,"Surpiqûre de braguette")
    end = length+1
    facing = [[0,0],[width,0],[width,end-1],[width*.65,end],[0,end]]
    shield = [[0,0],[2*width,0],[2*width,end],[0,end]]
    fly_facing = _cut_part(owner,finish,"facing","Parement de braguette",facing,allowance)
    under = _cut_part(owner,finish,"shield","Sous-patte de braguette",shield,allowance)
    _publish(owner,finish,[_path("zipper",zip_line,"Pose du ruban de glissière"),
                           _path("stitch",fly_curve,"Surpiqûre de braguette")],
             tapeEdge=[at(options["tapeWidth"],0),at(options["tapeWidth"],length)], **options,
             layer={"cutId":fly_facing["id"], "name":"Parement de braguette",
                    "outline":[at(x-tape_offset,y) for x,y in facing]})
    under["marks"] = [{"type":"fold","points":[[width,0],[width,end]],"label":"Pli de sous-patte"}]
    for part,x,label in ((fly_facing, tape_offset, "Pose du premier ruban"), (under, width/2, "Pose du second ruban")):
        part["marks"].append({"type":"finish","points":[[x,0],[x,length]],"label":label,"finishId":finish["id"]})
    fly_facing["marks"].append({"type":"finish","points":[_point(x+tape_offset,y) for x,y in stitch_path],
                                "label":"Surpiqûre du parement","finishId":finish["id"]})
    # One fly uses an asymmetric facing and a shield for a pair of trouser fronts.
    qty, pair = _layer_count(owner)
    qty = max(1,qty//2) if pair else qty
    for part in (fly_facing,under):
        part.update(quantity=qty,pair=False,cutInstruction=f"{qty} sur une seule épaisseur")
        parts.append(part)
    steps.append("Plier la sous-patte en deux. Monter un ruban de la glissière sur le parement, puis coudre le second ruban sur l’autre devant avec la sous-patte. Surpiquer suivant la courbe et arrêter à la base.")
    supplies.append(f"{qty} glissière(s) de {length:g} cm · {_zip_description(options)} · {owner['name']}")


def connect_native_linings(raws, pieces):
    by_id = {p["id"]:p for p in raws}
    # Early catalogue drawings retained the FreeSewing identifiers alone.
    for raw in raws:
        liner = pieces.get(raw["id"])
        if not liner:
            continue
        roles = [c["material"] for c in liner.get("materialCuts",[])] or [liner.get("material","fabric")]
        if set(roles)!={"lining"}:
            continue
        source = raw.get("nativeLiningFor")
        if source is None and raw.get("paper") and raw["id"] in ("frontLining","pocketLining"):
            legacy = raw["id"][:-len("Lining")]
            if by_id.get(legacy,{}).get("paper",{}).get("materialCuts"):
                source = legacy
        if isinstance(source,str) and source!=raw["id"] and source in pieces:
            shell = pieces[source]
            outer_roles = [c["material"] for c in shell.get("materialCuts",[])] or [shell.get("material","fabric")]
            if "fabric" in outer_roles:
                shell["nativeLiningId"] = raw["id"]
                liner["liningFor"] = source


def apply_finishes(raw, owner, allowance, pieces, seams, ids):
    """Return additional cut templates and the assembly steps belonging to this panel."""
    from .custom_pattern import _signed_area
    finishes = raw.get("finishes",[])
    if not isinstance(finishes,list) or len(finishes)>24:
        raise ValueError("Une pièce peut recevoir jusqu’à 24 finitions.")
    if not finishes:
        return [],[],[]
    base = deepcopy(owner)
    parts, steps, supplies, finish_ids, hems = [],[],[],set(),{}
    finished_edges = set()
    lined = bool(owner.get("nativeLiningId")) or any(c.get("material")=="lining" for c in owner.get("materialCuts",[])) or owner.get("material")=="lining"
    ordinary_outer = owner.get("material","fabric")=="fabric" and (not owner.get("materialCuts") or
                       any(c["material"]=="fabric" for c in owner["materialCuts"]))
    sign = 1 if _signed_area([p for path in owner["edgePaths"] for p in path[:-1]])>0 else -1
    for ix,f in enumerate(finishes,1):
        if not isinstance(f,dict) or not isinstance(f.get("id"),str) or not ID.fullmatch(f["id"]) or f["id"] in finish_ids:
            raise ValueError("L’identifiant de la finition est invalide ou dupliqué.")
        finish_ids.add(f["id"])
        typ = f.get("type")
        if not isinstance(typ,str) or typ not in NAMES:
            raise ValueError("Cette finition de studio est inconnue.")
        if "name" in f and (not isinstance(f["name"],str) or len(f["name"])>64):
            raise ValueError("Le nom de la finition est limité à 64 caractères.")
        instructions = []
        title = NAMES[typ]
        first = len(parts)
        if typ in ("hem","collar","cuff"):
            edges,edge = _edge_chain(owner,f)
            if typ in ("hem","cuff"):
                if finished_edges.intersection(edges):
                    raise ValueError("Un ourlet ou un poignet existe déjà sur ce bord.")
                finished_edges.update(edges)
            if typ=="hem":
                depth, turn_under = _hem(owner, f, edge, sign, instructions)
                # The two turns use the entire allowance on a double hem.
                extra = depth+turn_under-allowance if turn_under else depth
                if extra:
                    hems.update({i:extra for i in edges})
            elif typ=="cuff":
                title = _cuff(owner, f, edge, sign, allowance, parts, instructions, supplies)
            else:
                inside = _parallel(edge,sign)
                if "otherFront" in f and "backNeck" not in f:
                    raise ValueError("Choisissez le dos reliant les deux pans devant du col.")
                sections = [(owner,f,edge,inside)]
                if "backNeck" in f:
                    sections = _neckline_segments(owner,f,edges,edge,inside,pieces,seams,ids)
                    if not sections:
                        continue
                title = _collar_parts(owner, f, allowance, sections, parts, instructions)
        elif typ=="topstitch":
            _topstitch(owner,f,sign,instructions)
        elif typ=="pocket":
            _pocket(owner,f,allowance,parts,instructions)
        elif typ=="fly":
            _fly(owner,f,allowance,parts,instructions,supplies)
        elif typ=="zipper":
            if not isinstance(f.get("target"), dict):
                raise ValueError("Choisissez la pièce et le bord qui recevront le second ruban.")
            options = _zip_options(f)
            path = _zipper_tape(owner, f, f, "Pose du premier ruban", options)
            length = round(_length(path), 2)
            quantity, _ = _layer_count(owner)
            supplies.append(f"{quantity} fermeture(s) éclair de {length:g} cm · {_zip_description(options)} · {owner['name']}")
            face = "sur l’envers, spirale contre le pli" if options["zipStyle"]=="invisible" else "le long de chaque bord"
            instructions.append(f"Poser les rubans {face}. Aligner les repères du haut et de la base du zip "
                                f"de {length:g} cm avant de piquer." + _stitch_note(options))
            if options["sewBelow"]:
                instructions.append("Fermer la couture depuis la base du zip jusqu’au bout des bords choisis.")
        elif typ in ("button","buttonhole"):
            _button(owner,f,ix,instructions,supplies)
        else:
            if lined or not ordinary_outer:
                raise ValueError("Cette pièce est déjà doublée ou coupée dans une matière intérieure.")
            lined = True
            parts.append(_lining(base,f))
            _publish(owner,f,[_path("outline",base["seam"]+[base["seam"][0]],"")])
            instructions.append("Couper la doublure dans sa matière, en respectant le droit-fil et le sens des paires. Assembler séparément, laisser une ouverture de retournement, puis réunir à l’extérieur aux bords choisis. Le rentré de l’ourlet extérieur reste sur l’extérieur.")
        supports = [owner["id"]]
        if typ=="collar":
            supports.extend(f[key]["pieceId"] for key in ("backNeck","otherFront") if key in f)
        steps.append({"title":(f.get("name","").strip() or title)+" · "+owner["name"], "pieces":[*supports,*[p["id"] for p in parts[first:]]],
                      "text":" ".join(instructions)})
    if hems:
        # Keep a native multi-material inner layer on its original paper when only the shell gains a hem.
        inner = [c for c in owner.get("materialCuts",[]) if c["material"]!="fabric"]
        if inner and ordinary_outer:
            groups = {}
            for cut in inner:
                groups.setdefault(cut["material"],[]).append(cut)
            from .tailoring import FABRICS
            for role,cuts in groups.items():
                layer = _lining(base,{"id":"native-"+role},cuts)
                layer.update(name=FABRICS[role]+" · "+owner["name"],material=role,
                             cutInstruction=f"{cuts[0]['quantity']} en {FABRICS[role].lower()}")
                parts.append(layer)
            owner["materialCuts"] = [c for c in owner["materialCuts"] if c["material"]=="fabric"]
            owner["quantity"], owner["pair"] = _layer_count(owner)
            owner["cutInstruction"] = f"{owner['quantity']} en tissu extérieur"+(" au pli" if owner["fold"] else " en miroir" if owner["pair"] else "")
        owner["points"] = _hem_cut(owner,hems,bool(raw.get("paper",{}).get("materialCuts")))
    return parts,steps,supplies


def finish_links(raw_pieces, pieces, seams=()):
    links = []
    paired_rows = set()
    occupied = {(s[side]["pieceId"], s[side]["edge"]) for s in seams for side in ("a", "b")}
    for source in raw_pieces:
        owner = pieces.get(source["id"])
        if not owner:
            continue
        for finish in source.get("finishes", []):
            target = finish.get("target")
            if target is None:
                continue
            typ = finish["type"]
            if not isinstance(target,dict) or not isinstance(target.get("pieceId"),str) or typ not in ("button","fly","zipper"):
                raise ValueError("Choisissez une pièce en regard pour cette fermeture.")
            host = pieces.get(target["pieceId"])
            if host is None and any(p["id"]==target["pieceId"] and not p.get("closed",True) for p in raw_pieces):
                continue
            if host is None or host is owner:
                raise ValueError("La fermeture doit relier deux pièces fermées différentes.")
            closed = finish.get("closed",True)
            if type(closed) is not bool:
                raise ValueError("La fermeture doit être ouverte ou fermée.")
            marks = [m for m in owner["finishMarks"] if m["id"]==finish["id"]]
            mate = {"id":source["id"]+":"+finish["id"], "type":"buttonhole" if typ=="button" else typ}
            state = {"closed":closed}
            if typ in ("fly", "zipper"):
                options = _zip_options(finish)
                state["separable"] = options["separable"]
                state["zipPosition"] = _number(finish,"zipPosition",1 if closed else 0,0,1,"La position du curseur",unit="")
            if typ=="button":
                points = [m["center"] for m in marks]
                states = finish.get("buttonStates",[closed]*len(points))
                if not isinstance(states,list) or len(states)!=len(points) or any(type(v) is not bool for v in states):
                    raise ValueError("Indiquez pour chaque bouton si sa boutonnière est attachée.")
                state["buttonStates"] = states
                if "holeId" in target:
                    hole_id = target["holeId"]
                    holes = [m for m in host.get("finishMarks",[]) if m["type"]=="buttonhole" and m["id"]==hole_id]
                    if not isinstance(hole_id,str) or not ID.fullmatch(hole_id) or len(holes)!=len(points):
                        raise ValueError("Choisissez une rangée en regard comptant une boutonnière par bouton.")
                    key = (host["id"],hole_id)
                    if key in paired_rows:
                        raise ValueError("Cette rangée de boutonnières est déjà associée à des boutons.")
                    paired_rows.add(key)
                    targets = [m["center"] for m in holes]
                else:
                    at = _coordinate_system(target)
                    spacing = finish.get("spacing",5)
                    length = _number(finish,"holeLength",marks[0]["diameter"]+.3,.3,10,"La longueur de boutonnière")
                    vertical = finish.get("slitDirection") == "vertical"
                    if vertical and len(points)>1 and spacing<length+.1:
                        raise ValueError("Les boutonnières se chevauchent. Augmentez l’entraxe.")
                    targets = []
                    for i,_ in enumerate(points):
                        y = i*spacing
                        slit = [at(0,y-length/2),at(0,y+length/2)] if vertical else [at(-length/2,y),at(length/2,y)]
                        _fits(slit,host,"Boutonnière en regard")
                        targets.append(at(0,y))
                        _publish(host,mate,[_path("slit",slit,f"Boutonnière en regard {i+1}")],center=targets[-1])
            elif typ=="zipper":
                first = marks[0]["paths"][0]["points"]
                second = _zipper_tape(host, target, mate, "Pose du second ruban", options)
                length, other_length = _length(first), _length(second)
                if abs(length-other_length) > max(.5, .03*min(length, other_length)):
                    raise ValueError(f"Les bords de la fermeture mesurent {length:.1f} et {other_length:.1f} cm. Choisissez deux longueurs correspondantes.")
                for panel, ref in ((owner, finish), (host, target)):
                    for edge in ref.get("edges", [ref.get("edge")]):
                        key = (panel["id"], edge)
                        if key in occupied:
                            raise ValueError(f"Le bord {edge+1} de « {panel['name']} » est déjà cousu ou zippé.")
                        occupied.add(key)
                intervals = min(192, max(2, math.ceil(length/1.5)))
                points = _stations_on_path(first, intervals)
                targets = _stations_on_path(second, intervals)
                # Reference the inside of each ribbon. This determines how
                # the two lips separate on arbitrary (also reversed) cuts.
                state["tapePoints"] = _stations_on_path(marks[0]["tapeEdge"], intervals)
                state["targetTapePoints"] = _stations_on_path(host["finishMarks"][-1]["tapeEdge"], intervals)
                state["chainWidth"] = options["chainWidth"]
                if options["sewBelow"]:
                    below = marks[0]["paths"][-1]["points"]
                    mate_below = host["finishMarks"][-1]["paths"][-1]["points"]
                    run = _length(below)
                    if abs(run-_length(mate_below)) > max(.5, .03*min(run,_length(mate_below))):
                        raise ValueError("Les deux coutures sous le zip doivent avoir la même longueur.")
                    count = min(192, max(1, math.ceil(run/1.5)))
                    # The bottom stop already joins the first pair of points.
                    state["sewnPoints"] = _stations_on_path(below, count)[1:]
                    state["targetSewnPoints"] = _stations_on_path(mate_below, count)[1:]
            else:
                length = finish.get("length",14)
                here,at = _coordinate_system(finish),_coordinate_system(target)
                intervals = max(2,math.ceil(length/1.5))
                points = [here(0,length*i/intervals) for i in range(intervals+1)]
                targets = [at(0,length*i/intervals) for i in range(intervals+1)]
                _fits(targets,host,"Second ruban de glissière")
                half = finish.get("width",3)/2
                _publish(host,mate,[_path("zipper",targets,"Second ruban de glissière")],
                         tapeEdge=[at(-options["tapeWidth"],length*i/intervals) for i in range(intervals+1)], **options,
                         layer={"cutId":source["id"]+":"+finish["id"]+"-shield","name":"Sous-patte repliée",
                                "outline":[at(-half,0),at(half,0),at(half,length+1),at(-half,length+1)]})
            if typ in ("zipper","fly"):
                # Both halves must have the same tooth count even when one
                # sewing line is a little longer than the other.
                pitch = options["chainWidth"] * (.56 if options["zipStyle"] in ("coil","invisible") else .88)
                count = max(1,min(1200,round(length/pitch)))
                marks[0]["toothCount"] = host["finishMarks"][-1]["toothCount"] = count
            links.append({"id":finish["id"],"type":typ,"pieceId":owner["id"],"targetId":host["id"],
                          "points":points,"targetPoints":targets,**state})
    return links
