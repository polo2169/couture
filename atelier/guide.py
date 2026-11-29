"""Notice de montage de la variante calculée par l’atelier."""
from .guide_bas import lower_steps
from .guide_chemise import shirt_steps


def sewing_guide(project, draft):
    garment = draft["garment"]
    names = {"skirt": "Jupe droite", "shirt": "Chemise droite", "trousers": "Pantalon droit"}
    models = {"overshirt": "Chemise à pans arrondis", "band-blouse": "Blouse à col officier",
              "wide-trousers": "Pantalon large"}
    pieces = []
    for number, piece in enumerate(draft["pieces"], start=1):
        cut = piece["cutInstruction"]
        if draft["layout"]["fabricFold"] and not piece["fold"] and not piece["pair"]:
            cut += ", une épaisseur seulement"
        pieces.append({"id": piece["id"], "number": number, "name": piece["name"],
                       "quantity": piece["quantity"], "instruction": cut})
    margin = f"{draft['allowance']:g}".replace(".", ",")
    hem = f"{draft['hem']:g}".replace(".", ",")
    return {
        "model": models.get(project.get("patternId"), names[garment]),
        "preparation": (
            "Laver et repasser le coton. Vérifier le carré imprimé de 10 cm, puis assembler les feuilles. "
            "Placer le droit-fil parallèle à la lisière. Couper au trait extérieur. "
            f"La marge courante de {margin} cm et l’ourlet de {hem} cm sont inclus. "
            "Suivre la ligne de piqûre aux ouvertures. Reporter sur l’envers les numéros, les crans et les repères. "
            "Gauche et droite s’entendent sur le vêtement porté. Bâtir signifie assembler à longs points provisoires. "
            "Surfiler au zigzag ou au surjet empêche un bord de s’effilocher."
        ),
        "pieces": pieces,
        "supplies": draft["supplies"],
        "steps": shirt_steps(project, draft) if garment == "shirt" else lower_steps(project, draft),
    }
