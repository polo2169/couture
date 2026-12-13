"""Expand the cut pieces of a working drawing into independent sewing panels."""
from copy import deepcopy
import re
from uuid import uuid4

from .custom_pattern import custom_pattern
from .fabric_zones import cut_instruction
from .tailoring import FABRICS


def _mirror(points, axis=0):
    return [[2*axis-x, y] for x, y in points]


def _mirror_curve(control, reverse=False, axis=0):
    if isinstance(control[0], list):
        return _mirror(control[::-1] if reverse else control, axis)
    return _mirror([control], axis)[0]


def _mirror_line(line, axis=0):
    if isinstance(line, dict):
        x, y = line["center"]
        return {**line, "center": [2*axis-x, y], **({"angle":-line["angle"]} if line.get("angle") else {})}
    return _mirror(line, axis)


def _mirror_sketch_guide(guide, axis=0):
    out = {**guide, "vertices": _mirror(guide["vertices"], axis)}
    if "curves" in guide:
        out["curves"] = {edge: _mirror_curve(control, axis=axis) for edge, control in guide["curves"].items()}
    return out


def _mirror_finish(finish, axis=0):
    out = deepcopy(finish)
    if "position" in out:
        out["position"] = _mirror([out["position"]], axis)[0]
        out["angle"] = (180-out.get("angle",0)+180)%360-180
        out["direction"] = -out.get("direction",1)
    # The reflected panel can be linked to its own opposite facing in the studio.
    out.pop("target", None)
    out.pop("closed", None)
    return out


def _whole(points):
    axis = points[0][0]
    offsets = [x-axis for x, _ in points[1:-1]]
    if abs(points[-1][0]-axis) > 1e-5 or not (min(offsets)>1e-5 or max(offsets)<-1e-5):
        raise ValueError("Le bord de pli doit être un segment droit unique entre les extrémités du demi-patron.")
    return points + _mirror(points[-2:0:-1], axis)


def _marked(marks, hand, mirror, axis=0):
    kept = []
    for mark in marks:
        if mark.get("hand") not in (None, "milieu", hand):
            continue
        out = deepcopy(mark)
        if mirror:
            out["points"] = _mirror(out["points"], axis)
            for guide in out.get("guides", []):
                guide["points"] = _mirror(guide["points"], axis)
        kept.append(out)
    return kept


def _instructions(paper):
    if paper.get("materialCuts"):
        return " · ".join(FABRICS[cut["material"]] + " " + cut_instruction(paper,cut)
                          for cut in paper["materialCuts"])
    role = FABRICS[paper.get("material","fabric")]
    return f"{role} · {paper['quantity']} sur une seule épaisseur, gabarit visible sur l’endroit du tissu"


def _unfold_constraints(rules, vertices, mirrored_lines):
    """Keep local references on each half, dropping the removed fold edge."""
    whole_count = 2*vertices-2
    result = []
    for rule in rules if isinstance(rules, list) else []:
        refs = rule.get("refs") if isinstance(rule, dict) else None
        if not isinstance(refs, list) or not refs:
            continue
        mirror = []
        for ref in refs:
            if not isinstance(ref, dict) or type(ref.get("index")) is not int:
                break
            kind, i = ref.get("kind"), ref["index"]
            if kind == "edge" and 0 <= i < vertices-1:
                index = whole_count-1-i
            elif kind == "vertex" and 0 <= i < vertices:
                index = (-i) % whole_count
            elif kind in ("internal", "internalVertex") and i in mirrored_lines:
                index = mirrored_lines[i]
            else:
                break
            mirror.append({**ref, "index": index})
        else:
            result.append(rule)
            if mirror != refs:
                result.append({**rule, "refs": mirror})
    return result


def _unfold(raw, hand, other):
    paper = raw["paper"]
    n, m = len(raw["vertices"]), len(paper["vertices"])
    if str(n-1) in raw.get("curves", {}) or any(nc["edge"] == n-1 for nc in raw.get("notches", [])):
        raise ValueError("Retirez la courbe ou le cran du bord de pli avant de déplier cette pièce.")
    times = raw.get("paperPositions")
    if times and (times[0] != 0 or times[-1] != m-1):
        raise ValueError("L’origine des extrémités du pli ne peut plus être déterminée.")
    if max(n,m)*2-2 > 512:
        raise ValueError("Le dépliage dépasserait les 512 sommets d’une pièce de référence.")
    if len(paper["points"])*2-2 > 2048:
        raise ValueError("Le dépliage dépasserait les 2 048 points de la ligne de coupe.")
    axis = raw["vertices"][0][0]
    raw["vertices"] = _whole(raw["vertices"])
    if times:
        raw["paperPositions"] = times + [2*(m-1)-t for t in reversed(times[1:-1])]
    raw["curves"] = {**raw.get("curves",{}), **{str(2*n-3-int(i)):_mirror_curve(xy, reverse=True, axis=axis)
                     for i,xy in raw.get("curves",{}).items()}}
    if raw.get("notches"):
        raw["notches"] += [{**nc, "edge":2*n-3-nc["edge"], "fraction":1-nc["fraction"]} for nc in raw["notches"]]
    mirrored_lines = {}
    for i, line in enumerate(list(raw.get("internalLines", []))):
        reflected = _mirror_line(line, axis)
        if reflected == line:
            mirrored_lines[i] = i
        else:
            mirrored_lines[i] = len(raw["internalLines"])
            raw["internalLines"].append(reflected)
    if "sketchConstraints" in raw:
        raw["sketchConstraints"] = _unfold_constraints(raw["sketchConstraints"], n, mirrored_lines)
    if raw.get("sketchGuides"):
        reflected = [_mirror_sketch_guide(guide, axis) for guide in raw["sketchGuides"]]
        raw["sketchGuides"].extend(guide for guide in reflected if guide not in raw["sketchGuides"])
    duplicate_finishes = {}
    for finish in list(raw.get("finishes", [])):
        if finish["type"]=="lining":
            continue
        mirror = _mirror_finish(finish, axis)
        mirror["id"] = "f-"+uuid4().hex
        duplicate_finishes[finish["id"]] = mirror["id"]
        if finish["type"] in ("collar","hem","cuff"):
            edges = finish.get("edges", [finish.get("edge")])
            mirror["edges"] = [2*n-3-i for i in reversed(edges)]
            mirror.pop("edge", None)
        raw["finishes"].append(mirror)
    raw["name"] = raw["name"][:54]+" · déplié"
    paper["fold"] = False
    fold = [paper["vertices"][0], paper["vertices"][-1]]
    for key in ("points","vertices"):
        paper[key] = _whole(paper[key])
    marks = _marked(paper["marks"],hand,False)
    for reflected in _marked(paper["marks"],other,True,fold[0][0]):
        if reflected not in marks:
            marks.append(reflected)
    marks.append({"type":"construction","label":"Milieu du patron déplié","points":fold})
    if len(marks) > 160:
        raise ValueError("Le dépliage dépasserait les 160 repères d’une pièce de référence.")
    paper.update(quantity=raw.get("quantity",1),marks=marks)
    paper["cutInstruction"] = _instructions(paper)
    return duplicate_finishes


def _hand_panel(raw, hand, mirror):
    out = deepcopy(raw)
    paper = out["paper"]
    out["name"] = raw["name"][:53]+" · "+hand
    out["quantity"] = raw["quantity"]//2
    paper.update(pair=False,quantity=out["quantity"], marks=_marked(paper["marks"],hand,mirror))
    for cut in paper.get("materialCuts", []):
        if not cut["pair"] or cut["quantity"]%2:
            raise ValueError("Les couches de ce gabarit ne se répartissent pas toutes en paires.")
        cut["pair"] = False
        cut["quantity"] //= 2
        if mirror and cut.get("bias"):
            cut["bias"] *= -1
    if mirror:
        out["id"] = "piece-"+uuid4().hex
        out.pop("sheetOrigin",None)
        out["vertices"] = _mirror(out["vertices"])
        out["curves"] = {i:_mirror_curve(xy) for i,xy in out.get("curves",{}).items()}
        if out.get("finishes"):
            out["finishes"] = [_mirror_finish(f) for f in out["finishes"]]
        if out.get("internalLines"):
            out["internalLines"] = [_mirror_line(line) for line in out["internalLines"]]
        if out.get("sketchGuides"):
            out["sketchGuides"] = [_mirror_sketch_guide(guide) for guide in out["sketchGuides"]]
        for key in ("vertices","points","grain"):
            paper[key] = _mirror(paper[key])
    paper["cutInstruction"] = _instructions(paper)
    return out


def develop_piece(project, pid, hand=None):
    if project.get("garment") != "custom":
        raise ValueError("Ouvrez une copie du patron dans le studio avant de développer une pièce.")
    custom_pattern(project)
    result = deepcopy(project)
    s = result["settings"]
    pieces = s["customPieces"]
    raw = next((p for p in pieces if p["id"]==pid), None)
    if not raw or not raw.get("closed",True) or not (raw.get("paper",{}).get("fold") or raw.get("paper",{}).get("pair")):
        raise ValueError("Choisissez une pièce de référence au pli ou en paire.")
    if any(end["pieceId"]==pid for join in s.get("customSeams",[]) for end in (join["a"],join["b"])):
        raise ValueError("Détachez les coutures de cette pièce avant de la développer.")
    paper = raw["paper"]
    if any(m.get("hand") is None and re.search(r"\b(gauche|droite)\b",m["label"],re.I) for m in paper["marks"]):
        raise ValueError("Un repère latéralisé de ce gabarit ne précise pas son côté de report.")
    if hand not in ("gauche","droite") and (hand is not None or paper["pair"]
            or any(m.get("hand") in ("gauche","droite") for m in paper["marks"])):
        raise ValueError("Indiquez le côté porté que représente le gabarit d’origine.")
    other = "droite" if hand == "gauche" else "gauche"
    if paper["fold"]:
        repeated = _unfold(raw,hand,other)
        fabrics = s.get("pieceFabrics", {})
        for key, spec in list(fabrics.items()):
            prefix, sep, suffix = key.rpartition("-")
            role, _, cut_prefix = prefix.partition("/")
            owner, _, fid = cut_prefix.partition(":")
            if sep and owner==pid and fid in repeated:
                fabrics[f"{role}/{pid}:{repeated[fid]}-{suffix}"] = deepcopy(spec)
    else:
        if len(pieces) >= 24:
            raise ValueError("La paire développée dépasserait les 24 pièces du dessin.")
        left, right = _hand_panel(raw,hand,False), _hand_panel(raw,other,True)
        index = pieces.index(raw)
        pieces[index:index+1] = [left,right]
        fabrics = s.get("pieceFabrics", {})
        for key, spec in list(fabrics.items()):
            role, _, name = key.partition("/")
            if name == pid or name.startswith(pid+":"):
                fabrics[role+"/"+right["id"]+name[len(pid):]] = deepcopy(spec)
        mounts = s.setdefault("customMounts",{})
        base = dict(mounts.get(pid,{}))
        face = base.get("face","front")
        zone = base.get("zone","torso")
        if zone in ("leftArm","rightArm","leftLeg","rightLeg"):
            limb = "Arm" if zone.endswith("Arm") else "Leg"
            base["zone"] = ("left" if hand == "gauche" else "right") + limb
        x = base.get("x",0)
        if abs(x)<.1 and face in ("front","back") and zone=="torso":
            xs = [p[0] for p in raw["vertices"]]
            x = min(150, (max(xs)-min(xs))*.5) * (1 if (hand=="gauche") == (face=="front") else -1)
        mounts[pid] = {**base,"x":x}
        opposite = {"left":"right","right":"left","leftArm":"rightArm","rightArm":"leftArm",
                    "leftLeg":"rightLeg","rightLeg":"leftLeg"}
        mounts[right["id"]] = {**base,"x":-x,"face":opposite.get(face,face)}
        if "rotation" in base:
            mounts[right["id"]]["rotation"] = -base["rotation"]
        if "zone" in base:
            mounts[right["id"]]["zone"] = opposite.get(base["zone"],base["zone"])
    custom_pattern(result)
    return result
