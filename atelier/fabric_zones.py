"""The visible cloth panels shared by the flat pattern and the mannequin."""
import hashlib
import json
import re
from math import ceil
from pathlib import Path

_catalog = json.loads(Path(__file__).with_suffix(".json").read_text(encoding="utf-8"))
ZONES = {key: item["label"] for key, item in _catalog.items()}
_piece_zones = {pid: key for key, group in _catalog.items() for pid in group["pieces"]}


def zone_for_piece(project, piece_id):
    garment = project.get("garment", "skirt")
    if garment == "trousers":
        base, _, leg = piece_id.partition(":")
        if leg in ("left-leg", "right-leg"):
            if _piece_zones.get(base) == "pockets" and "pockets" in project.get("settings", {}).get("fabricZones", {}):
                return "pockets"
            return leg
    if garment == "dress":
        if project.get("patternId") == "strapless-dress" and piece_id in ("front", "side-front", "back", "side-back"):
            return "bodice"
        if piece_id in ("front", "back"):
            return "bodice" if project.get("patternId") == "gathered-dress" else piece_id
    if garment == "skirt" and piece_id in ("front", "back", "front-upper", "front-lower", "back-upper", "back-lower"):
        return piece_id.split("-")[0]
    if garment == "shirt":
        if piece_id in ("front", "back", "back-yoke"):
            return "front" if piece_id == "front" else "back"
        if piece_id in ("button-stand", "buttonholes"):
            place = (project.get("settings", {}).get("buttonConfig") or {}).get("position", "front")
            return place if place in ("front", "back") else None
    return _piece_zones.get(piece_id)


LAYER_COLOURS = {"lining": "#b9a9a0", "interfacing": "#e3ddd1", "canvas": "#c5b28e", "specialty": "#756e67"}
COLOURS = {"#a65f48": "terracotta", "#84856a": "sauge", "#bfae8c": "lin naturel",
           "#536676": "bleu ardoise", "#3b3837": "charbon"}


def fabric_for_piece(project, piece_id, material="fabric"):
    settings = project.get("settings", {})
    pieces = settings.get("pieceFabrics", {})
    spec = pieces.get(f"{material}/{piece_id}") or pieces.get(f"{material}/{piece_id.partition(':')[0]}")
    if material == "fabric":
        zone = zone_for_piece(project, piece_id)
        spec = spec or settings.get("fabricZones", {}).get(zone) or settings.get("fabric") or {}
        colour = settings.get("color", "#536676")
    else:
        spec = spec or settings.get("materialFabrics", {}).get(material) or {}
        colour = LAYER_COLOURS[material]
    colour = spec.get("color") or colour
    if not isinstance(colour, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", colour):
        colour = LAYER_COLOURS.get(material, "#536676")
    return spec, colour


def _bolt(project, spec, color):
    """Cuts from the same cloth share one length of fabric, even with a rotated print."""
    kind = spec.get("kind")
    if not kind:
        model = project.get("patternId")
        if model == "five-pocket-jeans":
            kind = "denim"
        elif model == "chinos":
            kind = "twill"
        elif model == "dress-trousers" or project.get("garment") in ("jacket", "waistcoat"):
            kind = "wool"
        else:
            kind = "canvas"
    if kind == "photo":
        return kind, spec.get("sampleId")
    colour = color.lower() if isinstance(color, str) else "#536676"
    return kind, colour, float(spec.get("widthCm", 8)) if kind in ("stripe", "gingham") else None


def _layout_id(bolt, roles, material_bolts, zones):
    for role in roles:
        if role != "fabric" and material_bolts[role] == bolt:
            return role
    if zones:
        return "cloth-" + zones[0]
    digest = hashlib.sha256(json.dumps(bolt).encode()).hexdigest()[:16]
    return "bolt-" + digest


def cloth_layouts(project, layers, width, folded, reserve):
    """Place physical cuts on their bolt, keeping the role of each layer on shared templates."""
    from .motif_matches import apply_matches, refresh_guides, validate_matches
    from .fabrics import KINDS
    from .pattern import _adjust_placement, _place
    from .tailoring import FABRICS

    settings = project.get("settings", {})
    records = validate_matches(settings)
    zones = settings.get("fabricZones", {})
    by_piece, by_material = settings.get("pieceFabrics", {}), settings.get("materialFabrics", {})
    if not all(isinstance(mapping, dict) for mapping in (zones, by_piece, by_material)):
        raise ValueError("Les tissus des pièces sont illisibles.")
    moves = settings.get("materialPlacements", {})
    fixed_keys = FABRICS.keys() | {"cloth-" + zone for zone in ZONES}
    if not isinstance(moves, dict) or any(
        (key not in fixed_keys and not re.fullmatch(r"bolt-[0-9a-f]{16}", key))
        or not isinstance(v, dict) or not isinstance(v.get("moves"), dict) for key, v in moves.items()
    ):
        raise ValueError("Le placement par matière est illisible.")

    groups, material_bolts = {}, {}
    custom = bool(by_piece or by_material)
    active_roles = [role for role in layers if layers[role]]
    if not active_roles:
        empty = _place([], width, folded)
        _adjust_placement(empty, None)
        empty.update(reserveCm=reserve, purchaseCm=0)
        return empty, []
    primary_role = "fabric" if "fabric" in active_roles else active_roles[0]
    for role in (primary_role, *(key for key in active_roles if key != primary_role)):
        pieces = layers[role]
        default_spec, colour = fabric_for_piece(project, "", role)
        material_bolts[role] = (_bolt(project, default_spec, colour) if default_spec or role == "fabric"
                                else ("unassigned", role))
        for piece in pieces:
            pid = piece["id"]
            spec, colour = fabric_for_piece(project, pid, role)
            bolt = _bolt(project, spec, colour) if spec or role == "fabric" else ("unassigned", role)
            if bolt not in groups:
                label = FABRICS[role] if bolt[0] == "unassigned" else (
                    spec.get("name") if bolt[0] == "photo" else KINDS[bolt[0]])
                if custom and bolt[0] not in ("unassigned", "photo"):
                    label += " · " + COLOURS.get(colour.lower(), colour.upper())
                groups[bolt] = {"cuts": [], "zones": [], "roles": [], "name": label, "inherited": False, "spec": spec}
            group = groups[bolt]
            group["cuts"].append({**piece, "cutMaterial": role})
            if role not in group["roles"]:
                group["roles"].append(role)
            zone = zone_for_piece(project, pid) if role == "fabric" else None
            piece_override = f"{role}/{pid}" in by_piece or f"{role}/{pid.partition(':')[0]}" in by_piece
            if zone in zones and not piece_override:
                if zone not in group["zones"]:
                    group["zones"].append(zone)
            else:
                group["inherited"] = True

    first = material_bolts[primary_role]
    if first not in groups or primary_role not in groups[first]["roles"]:
        first = next(key for key, group in groups.items() if primary_role in group["roles"])
    layouts = []
    for bolt in (first, *(key for key in groups if key != first)):
        group = groups[bolt]
        main = not layouts
        roles = group["roles"]
        key = "fabric" if main else _layout_id(bolt, roles, material_bolts, group["zones"])
        ids = set()
        for cut in group["cuts"]:
            # Same paper outline in both lining and shell on one bolt needs distinct movable instances.
            if cut["id"] in ids:
                cut["placementId"] = cut["cutMaterial"] + "/" + cut["id"]
            ids.add(cut["id"])
        layout = _place(group["cuts"], width, folded)
        apply_matches(layout, bolt, group["spec"], records, group["cuts"], project.get("garment"))
        _adjust_placement(layout, settings.get("placement") if main else moves.get(key))
        if layout["manual"]:
            refresh_guides(layout)
        extra = reserve if main else 0
        layout.update(reserveCm=extra, purchaseCm=ceil(layout["lengthCm"] + extra - 1e-8))
        label = group["name"]
        if group["zones"] and not group["inherited"] and not custom:
            label += " · " + ", ".join(ZONES[z].lower() for z in group["zones"])
        if custom and bolt[0] != "unassigned":
            layout["swatchLabel"] = label
        if custom and bolt[0] != "unassigned" and roles != ["fabric"]:
            label = " / ".join(FABRICS[r] for r in roles) + " · " + label
        if primary_role != "fabric" or ((zones or custom) and bolt[0] != "unassigned"):
            layout["fabricLabel"] = label
        layouts.append({"material": key, "name": label, "layout": layout})
    return layouts[0]["layout"], layouts[1:]


def cutting_labels(draft):
    """A shared template can have a distinct purchase label for each actual material cut."""
    labels = {}
    for plan in [draft["layout"], *(row["layout"] for row in draft.get("materialLayouts", []))]:
        if label := plan.get("fabricLabel"):
            for cut in plan["placements"]:
                labels[cut["pieceId"], cut["cutMaterial"]] = plan.get("swatchLabel", label)
    return labels

def piece_cuts(piece):
    return piece.get("materialCuts") or [{"material": piece.get("material", "fabric"),
                                        "quantity": piece["quantity"], "pair": piece["pair"]}]


def cut_instruction(piece, cut):
    count = cut["quantity"]
    how = " au pli" if piece["fold"] else " en miroir" if cut["pair"] else " sur une seule épaisseur"
    bias = f", à {cut['bias']:g}° de la lisière" if cut.get("bias") else ""
    margin = ", sur la ligne de piqûre sans marge" if cut.get("net") else ""
    return f"{count}{how}{bias}{margin}"
