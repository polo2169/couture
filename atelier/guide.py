"""Notice de montage de la variante calculée par l’atelier."""
from .guide_bas import lower_steps
from .guide_chemise import shirt_steps


def sewing_guide(project, draft):
    garment = draft["garment"]
    names = {"skirt": "Jupe droite", "shirt": "Chemise droite", "trousers": "Pantalon droit",
             "waistcoat": "Gilet de costume", "jacket": "Veste de costume"}
    models = {"overshirt": "Chemise à pans arrondis", "band-blouse": "Blouse à col officier",
              "wide-trousers": "Pantalon large", "five-pocket-jeans": "Jean cinq poches",
              "dress-trousers": "Pantalon de costume", "chinos": "Chino"}
    pieces = []
    for number, piece in enumerate(draft["pieces"], start=1):
        cut = piece["cutInstruction"]
        if not piece.get("materialCuts") and draft["layout"]["fabricFold"] and not piece["fold"] and not piece["pair"]:
            cut += ", une épaisseur seulement"
        pieces.append({"id": piece["id"], "number": number, "name": piece["name"],
                       "quantity": piece["quantity"], "instruction": cut})
    margin = f"{draft['allowance']:g}".replace(".", ",")
    hem = f"{draft['hem']:g}".replace(".", ",")
    if garment in ("waistcoat", "jacket"):
        steps = draft["tailoringSteps"]
    elif garment == "shirt":
        steps = shirt_steps(project, draft)
    elif project.get("patternId") in ("five-pocket-jeans", "dress-trousers", "chinos"):
        from .trouser_styles import styled_trouser_steps
        steps = styled_trouser_steps(project, draft)
    else:
        steps = lower_steps(project, draft)
    prep = "Laver et repasser le coton."
    if garment in ("waistcoat", "jacket") or project.get("patternId") in ("five-pocket-jeans", "dress-trousers", "chinos"):
        prep = "Préparer chaque matière selon ses consignes d’entretien et faire un essai de repassage sur une chute."
    finishing = (f"La marge courante de {margin} cm est incluse. Suivre les valeurs d’ourlet tracées sur chaque pièce."
                 if garment in ("waistcoat", "jacket") else f"La marge courante de {margin} cm et l’ourlet de {hem} cm sont inclus.")
    cutting = ("Pour la toile tailleur, orienter la flèche de droit-fil du gabarit à 45° de la lisière et couper sur la ligne de piqûre, sans marge."
               if garment == "jacket" else "")
    return {
        **({"credit": f"Patron {draft['sourceDesign'].capitalize()} de Joost De Cock · FreeSewing 4.10.2 (MIT)."}
           if draft.get("sourceDesign") else {}),
        "model": models.get(project.get("patternId"), names[garment]),
        "preparation": (
            f"{prep} Vérifier le carré imprimé de 10 cm, puis assembler les feuilles. "
            "Placer le droit-fil parallèle à la lisière. Couper au trait extérieur. "
            f"{cutting} {finishing} "
            "Suivre la ligne de piqûre aux ouvertures. Reporter sur l’envers les numéros, les crans et les repères. "
            "Gauche et droite s’entendent sur le vêtement porté. Bâtir signifie assembler à longs points provisoires. "
            "Surfiler au zigzag ou au surjet empêche un bord de s’effilocher."
        ),
        "pieces": pieces,
        "supplies": draft["supplies"],
        "steps": steps,
    }
