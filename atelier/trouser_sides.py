"""Hand individual templates for cutting trousers from different left and right fabrics."""
from .guide_bas import lower_steps
from .trouser_styles import TROUSER_STYLES, styled_trouser_steps


# With the paper text and cloth right side facing up, the front block extends
# toward the wearer's left. A back block seen from behind extends toward their right.
FRONT_PIECES = {"front", "pocket-facing", "coin-pocket"}
BACK_PIECES = {"back", "back-yoke", "pocket", "back-patch", "rear-welt"}
HANDS = {"left": "gauche", "right": "droite"}


def _handed_piece(piece, side):
    pid, hand = piece["id"], HANDS[side]
    mirror = (side == "right") if pid in FRONT_PIECES else (side == "left")

    def coordinates(points):
        return [[-x, y] for x, y in points] if mirror else points

    marks = [{**mark, "points": coordinates(mark["points"])} for mark in piece["marks"]
             if mark.get("hand") in (None, "milieu", hand)]
    name = {"front": "Devant", "back": "Dos", "coin-pocket": "Poche ticket"}.get(pid, piece["name"])
    return {**piece, "id": f"{pid}:{side}-leg", "sourceId": pid, "sourceMirrored": mirror, "wornSide": side,
            "name": f"{name} · jambe {hand}", "quantity": 1, "pair": False,
            "points": coordinates(piece["points"]), "seam": coordinates(piece["seam"]),
            "grain": coordinates(piece["grain"]), "marks": marks,
            "cutInstruction": "1 fois, texte du gabarit visible sur l’endroit du tissu"}


def separate_legs(project, draft, hem):
    zones = project["settings"].get("fabricZones", {})
    overrides = project["settings"].get("pieceFabrics", {})
    if not isinstance(zones, dict) or not isinstance(overrides, dict):
        return
    if not ({"left-leg", "right-leg"} & zones.keys()) and not any(
        key.endswith((":left-leg", ":right-leg")) for key in (*overrides, *project["settings"].get("shapeEdits", {}))
    ):
        return
    pieces = []
    for piece in draft["pieces"]:
        pid = piece["id"]
        if pid in FRONT_PIECES or pid in BACK_PIECES:
            sides = ("right",) if pid == "coin-pocket" else HANDS
            pieces.extend(_handed_piece(piece, side) for side in sides)
        else:
            pieces.append(piece)
    construction = {**draft, "garment": "trousers", "hem": hem, "fasteningPieces": pieces}
    steps = styled_trouser_steps if project.get("patternId") in TROUSER_STYLES else lower_steps
    draft["legAssemblySteps"] = steps(project, construction)
    draft["pieces"] = pieces
