"""Parametric paper and transfer marks of a studio finish, in the host panel's centimetres."""
import math
import re
from copy import deepcopy

from .garments import _length
from .pattern import _distance_sq, _number, _offset, _point

NAMES = {"hem":"Ourlet", "pocket":"Poche plaquée", "button":"Bouton", "buttonhole":"Boutonnière",
         "fly":"Braguette zippée", "collar":"Col droit", "lining":"Doublure"}
ID = re.compile(r"[A-Za-z][A-Za-z0-9-]{0,48}")


def _path(role, points, label):
    return {"role":role, "points":points, "label":label}


def _publish(owner, finish, paths, **attributes):
    entry = {"id":finish["id"], "type":finish["type"], "paths":paths, **attributes}
    owner.setdefault("finishMarks", []).append(entry)
    for path in paths:
        if path["role"] not in ("lining", "surface") and path["label"]:
            owner["marks"].append({"type":"finish", "label":path["label"],
                                   "points":path["points"], "finishId":finish["id"]})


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
    for i in range(count):
        y = i*spacing
        if as_button:
            ring = [at(width*.5*math.cos(j*math.tau/24),y+width*.5*math.sin(j*math.tau/24)) for j in range(24)]
            paths = [_path("outline",ring+[ring[0]],f"Bouton {number}.{i+1}")]
        else:
            paths = [_path("slit",[at(-length/2,y),at(length/2,y)],f"Boutonnière {number}.{i+1}")]
        _fits(paths[0]["points"],owner,NAMES[finish["type"]])
        _publish(owner,finish,paths,center=at(0,y),diameter=width)
    if as_button:
        supplies.append(f"{count*_placements(owner)[0]} bouton(s) de {width:g} cm · {owner['name']}")
        steps.append("Reporter les centres sur l’endroit. Coudre les boutons après avoir marqué leur position à travers les boutonnières en vis-à-vis.")
    else:
        steps.append(f"Stabiliser la patte, broder les ouvertures de {length:g} cm et les fendre entre les arrêts.")


def _pocket(owner, finish, allowance, parts, steps):
    from .patch_pockets import local_outline
    w = _number(finish,"width",12,2,60,"La largeur de poche")
    h = _number(finish,"height",14,2,65,"La hauteur de poche")
    ret = _number(finish,"depth",2,.5,6,"Le rentré de poche")
    shape = finish.get("shape","square")
    if shape not in ("round","square","point"):
        raise ValueError("Choisissez une forme de poche.")
    at = _coordinate_system(finish)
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


def _fly(owner, finish, allowance, parts, steps, supplies):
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
    supplies.append(f"{qty} glissière(s) de {length:g} cm · {owner['name']}")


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


def apply_finishes(raw, owner, allowance):
    """Return additional cut templates and the assembly steps belonging to this panel."""
    from .custom_pattern import _signed_area
    finishes = raw.get("finishes",[])
    if not isinstance(finishes,list) or len(finishes)>24:
        raise ValueError("Une pièce peut recevoir jusqu’à 24 finitions.")
    if not finishes:
        return [],[],[]
    base = deepcopy(owner)
    parts, steps, supplies, ids, hems = [],[],[],set(),{}
    lined = bool(owner.get("nativeLiningId")) or any(c.get("material")=="lining" for c in owner.get("materialCuts",[])) or owner.get("material")=="lining"
    ordinary_outer = owner.get("material","fabric")=="fabric" and (not owner.get("materialCuts") or
                       any(c["material"]=="fabric" for c in owner["materialCuts"]))
    sign = 1 if _signed_area([p for path in owner["edgePaths"] for p in path[:-1]])>0 else -1
    for ix,f in enumerate(finishes,1):
        if not isinstance(f,dict) or not isinstance(f.get("id"),str) or not ID.fullmatch(f["id"]) or f["id"] in ids:
            raise ValueError("L’identifiant de la finition est invalide ou dupliqué.")
        ids.add(f["id"])
        typ = f.get("type")
        if not isinstance(typ,str) or typ not in NAMES:
            raise ValueError("Cette finition de studio est inconnue.")
        instructions = []
        first = len(parts)
        if typ in ("hem","collar"):
            edges,edge = _edge_chain(owner,f)
            if typ=="hem":
                depth = _number(f,"depth",3,.3,12,"La profondeur d’ourlet")
                if any(i in hems for i in edges):
                    raise ValueError("Un ourlet existe déjà sur ce bord.")
                hems.update({i:depth for i in edges})
                _publish(owner,f,[_path("fold",edge,f"Pli d’ourlet {depth:g} cm"),
                                  _path("stitch",_parallel(edge,sign*depth*.85),"Piqûre de l’ourlet")],
                         depth=depth,returnEdge=_parallel(edge,sign*depth))
                instructions.append(f"Surfiler le bord, rentrer {depth:g} cm vers l’envers suivant la ligne de pli, presser et piquer.")
            else:
                h = _number(f,"height",3,1,12,"La hauteur de col")
                angle = _number(f,"foldAngle",155,0,180,"L’angle de rabattement",unit="°")
                run = round(_length(edge),5)
                outline = [[0,0],[run,0],[run,2*h],[0,2*h]]
                part = _cut_part(owner,f,"collar","Col droit",outline,allowance)
                part["marks"] = [{"type":"fold","points":[[0,h],[run,h]],"label":"Cassure du col"}]
                parts.append(part)
                _publish(owner,f,[_path("neckline",edge,"Montage du col droit")],cutId=part["id"],
                         height=h,foldAngle=angle,inside=_parallel(edge,sign*min(1,h)))
                instructions.append(f"Assembler le premier long bord du col à l’encolure sur {run:g} cm. Marquer la cassure à {h:g} cm et rabattre le tombant vers l’endroit. L’angle de rabattement à l’essayage est de {angle:g}°.")
        elif typ=="pocket":
            _pocket(owner,f,allowance,parts,instructions)
        elif typ=="fly":
            _fly(owner,f,allowance,parts,instructions,supplies)
        elif typ in ("button","buttonhole"):
            _button(owner,f,ix,instructions,supplies)
        else:
            if lined or not ordinary_outer:
                raise ValueError("Cette pièce est déjà doublée ou coupée dans une matière intérieure.")
            lined = True
            parts.append(_lining(base,f))
            _publish(owner,f,[_path("outline",base["seam"]+[base["seam"][0]],"")])
            instructions.append("Couper la doublure dans sa matière, en respectant le droit-fil et le sens des paires. Assembler séparément, laisser une ouverture de retournement, puis réunir à l’extérieur aux bords choisis. Le rentré de l’ourlet extérieur reste sur l’extérieur.")
        steps.append({"title":NAMES[typ]+" · "+owner["name"], "pieces":[owner["id"],*[p["id"] for p in parts[first:]]],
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


def finish_links(raw_pieces, pieces):
    links = []
    paired_rows = set()
    for source in raw_pieces:
        owner = pieces.get(source["id"])
        if not owner:
            continue
        for finish in source.get("finishes", []):
            target = finish.get("target")
            if target is None:
                continue
            typ = finish["type"]
            if not isinstance(target,dict) or not isinstance(target.get("pieceId"),str) or typ not in ("button","fly"):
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
            mate = {"id":source["id"]+":"+finish["id"], "type":"buttonhole" if typ=="button" else "fly"}
            state = {"closed":closed}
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
                    length = marks[0]["diameter"]+.3
                    targets = []
                    for i,_ in enumerate(points):
                        y = i*spacing
                        slit = [at(-length/2,y),at(length/2,y)]
                        _fits(slit,host,"Boutonnière en regard")
                        targets.append(at(0,y))
                        _publish(host,mate,[_path("slit",slit,f"Boutonnière en regard {i+1}")],center=targets[-1])
            else:
                state["zipPosition"] = _number(finish,"zipPosition",1 if closed else 0,0,1,"La position du curseur",unit="")
                length = finish.get("length",14)
                here,at = _coordinate_system(finish),_coordinate_system(target)
                intervals = max(2,math.ceil(length/1.5))
                points = [here(0,length*i/intervals) for i in range(intervals+1)]
                targets = [at(0,length*i/intervals) for i in range(intervals+1)]
                _fits(targets,host,"Second ruban de glissière")
                half = finish.get("width",3)/2
                _publish(host,mate,[_path("zipper",targets,"Second ruban de glissière")],
                         layer={"cutId":source["id"]+":"+finish["id"]+"-shield","name":"Sous-patte repliée",
                                "outline":[at(-half,0),at(half,0),at(half,length+1),at(-half,length+1)]})
            links.append({"id":finish["id"],"type":typ,"pieceId":owner["id"],"targetId":host["id"],
                          "points":points,"targetPoints":targets,**state})
    return links
