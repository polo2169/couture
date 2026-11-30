"""Notice de montage de la variante calculée par l’atelier."""
from .fabric_zones import cut_instruction, cutting_labels, piece_cuts
from .fabrics import fabric_label
from .tailoring import FABRICS
from .guide_bas import lower_steps
from .guide_chemise import shirt_steps
from .guide_robe import dress_steps


def sewing_guide(project, draft):
    garment = draft["garment"]
    if garment == "custom":
        from .custom_pattern import construction_steps, require_finished_drawing
        require_finished_drawing(draft)
    names = {"skirt": "Jupe droite", "shirt": "Chemise droite", "trousers": "Pantalon droit",
             "waistcoat": "Gilet de costume", "jacket": "Veste de costume", "dress": "Robe trapèze",
             "custom": "Dessin libre"}
    models = {"overshirt": "Chemise à pans arrondis", "band-blouse": "Blouse à col officier",
              "wide-trousers": "Pantalon large", "five-pocket-jeans": "Jean cinq poches",
              "dress-trousers": "Pantalon de costume", "chinos": "Chino",
              "gathered-dress": "Robe à taille froncée", "strappy-dress": "Robe à bretelles",
              "strapless-dress": "Robe bustier"}
    pieces = []
    cutting_fabrics = cutting_labels(draft)
    settings = project.get("settings", {})
    custom = bool(settings.get("pieceFabrics") or settings.get("materialFabrics"))
    for number, piece in enumerate(draft["pieces"], start=1):
        cuts = piece_cuts(piece)
        cut = piece["cutInstruction"]
        if garment != "custom" and not piece.get("materialCuts") and draft["layout"]["fabricFold"] and not piece["fold"] and not piece["pair"]:
            cut += ", une épaisseur seulement"
        if custom and len(cuts) > 1:
            instructions = []
            for layer in cuts:
                role = layer["material"]
                label = cutting_fabrics.get((piece["id"], role), FABRICS[role])
                if not label.startswith(FABRICS[role]):
                    label = FABRICS[role] + " · " + label
                instructions.append(cut_instruction(piece, layer) + " · " + label)
            cut = " / ".join(instructions)
        elif label := cutting_fabrics.get((piece["id"], cuts[0]["material"])):
            cut += " · " + label
        pieces.append({"id": piece["id"], "number": number, "name": piece["name"],
                       "quantity": piece["quantity"], "instruction": cut})
    margin = f"{draft['allowance']:g}".replace(".", ",")
    if garment == "custom":
        steps = construction_steps(draft)
    elif "legAssemblySteps" in draft:
        steps = draft["legAssemblySteps"]
    elif garment in ("waistcoat", "jacket"):
        steps = draft["tailoringSteps"]
    elif garment == "dress":
        steps = dress_steps(draft)
    elif garment == "shirt":
        steps = shirt_steps(project, draft)
    elif project.get("patternId") in ("five-pocket-jeans", "dress-trousers", "chinos"):
        from .trouser_styles import styled_trouser_steps
        steps = styled_trouser_steps(project, draft)
    else:
        steps = lower_steps(project, draft)
    patch = draft.get("patchPocket")
    if patch and patch["custom"]:
        from .patch_pockets import guide_detail
        piece_id = "back-patch" if any(p.get("sourceId", p["id"]) == "back-patch" for p in draft["pieces"]) else "pocket"
        steps = [dict(step) for step in steps]
        stage = next(step for step in steps if piece_id in step["pieces"])
        stage["text"] += " " + guide_detail(patch, garment)
    if "legAssemblySteps" in draft:
        # The maker sees two numbered paper patterns for what was one mirrored pair.
        groups = {}
        for part in draft["pieces"]:
            groups.setdefault(part.get("sourceId", part["id"]), []).append(part)
            if "sourceId" in part:
                groups[part["id"]] = [part]
        expanded = []
        for step in steps:
            only_right = "coin-pocket" in step["pieces"]
            refs = [part["id"] for source in step["pieces"] for part in groups[source]
                    if not only_right or part.get("wornSide") != "left"]
            expanded.append({**step, "pieces": refs})
        steps = expanded
    altered = [p["id"] for p in draft["pieces"] if "editSeam" in p]
    if altered:
        steps = [{"title": "Contrôler les raccords des pièces retouchées",
                  "pieces": altered,
                  "text": "Avant de couper le tissu, superposer les lignes de piqûre des bords à assembler, "
                          "cran contre cran. Fermer les pinces et coucher les plis sur le papier. "
                          "Vérifier les longueurs en conservant l’embu ou les fronces prévus. Reporter les "
                          "corrections nécessaires sur les pièces voisines, les parementures et la doublure, "
                          "puis bâtir une toile pour vérifier l’aisance et le tombé."}, *steps]
    chosen_fabric = fabric_label(project)
    supplies = list(draft["supplies"])
    chosen_fabric = draft["layout"].get("fabricLabel", chosen_fabric)
    if chosen_fabric:
        supplies[0] = "Tissu principal · " + chosen_fabric
        if project.get("patternId") == "five-pocket-jeans":
            supplies.append("Fil assorti et fil de surpiqûre")
    if custom:
        original_supplies = {
            "lining": {"Doublure", "Doublure de coton souple", "Doublure stable en cotonnade serrée",
                       "Toile de poche légère pour les sacs"},
            "interfacing": {"Entoilage fin"},
            "canvas": {"Toile tailleur"},
            "specialty": {"Feutre de dessous de col"},
        }
        for role, descriptions in original_supplies.items():
            cuts = [(p["id"], role) for p in draft["pieces"] if any(c["material"] == role for c in piece_cuts(p))]
            if cuts and all(cut in cutting_fabrics for cut in cuts):
                supplies = [item for item in supplies if item not in descriptions]
    supplies.extend(item["name"] for item in draft.get("materialLayouts", []) if item["layout"].get("fabricLabel"))
    prep = "Laver et repasser le coton."
    if chosen_fabric or garment in ("dress", "waistcoat", "jacket", "custom") or project.get("patternId") in ("five-pocket-jeans", "dress-trousers", "chinos"):
        prep = "Préparer chaque matière selon ses consignes d’entretien et faire un essai de repassage sur une chute."
    if garment == "custom":
        finishing = f"La marge de couture de {margin} cm suit le contour dessiné de chaque pièce."
    elif garment in ("waistcoat", "jacket"):
        finishing = f"La marge courante de {margin} cm est incluse. Suivre les valeurs d’ourlet tracées sur chaque pièce."
    else:
        hem = f"{draft['hem']:g}".replace(".", ",")
        finishing = f"La marge courante de {margin} cm et l’ourlet de {hem} cm sont inclus."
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
        "supplies": supplies,
        "steps": steps,
    }
