"""The visible cloth panels shared by the flat pattern and the mannequin."""
import json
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


def fabric_for_piece(project, piece_id):
    settings = project.get("settings", {})
    zone = zone_for_piece(project, piece_id)
    override = settings.get("fabricZones", {}).get(zone) if zone else None
    spec = override or settings.get("fabric") or {}
    return spec, spec.get("color") or settings.get("color", "#536676")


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
    return kind, colour, spec.get("widthCm", 8) if kind in ("stripe", "gingham") else None


def shell_layouts(project, pieces, width, folded, reserve):
    from .fabrics import KINDS
    from .pattern import _adjust_placement, _place
    from .tailoring import FABRICS

    settings = project.get("settings", {})
    zones = settings.get("fabricZones", {})
    material_moves = settings.get("materialPlacements", {})
    materials = FABRICS.keys() | {"cloth-" + zone for zone in ZONES}
    if not isinstance(material_moves, dict) or any(
        key not in materials or not isinstance(v, dict) or not isinstance(v.get("moves"), dict)
        for key, v in material_moves.items()
    ):
        raise ValueError("Le placement par matière est illisible.")
    if not isinstance(zones, dict):
        raise ValueError("Les tissus des pièces sont illisibles.")
    if not zones:
        plan = _place(pieces, width, folded)
        _adjust_placement(plan, settings.get("placement"))
        plan.update(reserveCm=reserve, purchaseCm=ceil(plan["lengthCm"] + reserve - 1e-8))
        return plan, []
    default_spec, color = fabric_for_piece(project, "")
    principal = _bolt(project, default_spec, color)
    groups = {}
    for piece in pieces:
        zone = zone_for_piece(project, piece["id"])
        spec, color = fabric_for_piece(project, piece["id"])
        bolt = _bolt(project, spec, color)
        if bolt not in groups:
            label = spec.get("name") if bolt[0] == "photo" else KINDS[bolt[0]]
            groups[bolt] = {"pieces": [], "zones": [], "name": label, "inherited": False}
        group = groups[bolt]
        group["pieces"].append(piece)
        if zone in zones and zone not in group["zones"]:
            group["zones"].append(zone)
        if zone not in zones:
            group["inherited"] = True
    # When every panel was assigned, the first actual cloth takes the primary
    # placement slot. A bolt that is absent from the garment costs no yardage.
    first = principal if principal in groups else next(iter(groups))
    ordered = [first, *(key for key in groups if key != first)]
    layouts = []
    for key in ordered:
        group = groups[key]
        main = key == first
        material = "fabric" if main else "cloth-" + group["zones"][0]
        plan = _place(group["pieces"], width, folded)
        manual = settings.get("placement") if main else material_moves.get(material)
        _adjust_placement(plan, manual)
        extra = reserve if main else 0
        plan.update(reserveCm=extra, purchaseCm=ceil(plan["lengthCm"] + extra - 1e-8))
        label = group["name"]
        if group["zones"] and not group["inherited"]:
            label += " · " + ", ".join(ZONES[z].lower() for z in group["zones"])
        if zones:
            plan["fabricLabel"] = label
        layouts.append({"material": material, "name": label, "layout": plan})
    return layouts[0]["layout"], layouts[1:]
