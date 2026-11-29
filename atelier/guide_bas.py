"""Assembly order for the actual skirt and trouser pieces in the cutting plan."""

from .guide_fermetures import fastening_steps, marked, number, step


def _darts(draft):
    pieces = marked(draft, "dart")
    if not pieces:
        return []
    return [step("Piquer les pinces de taille", pieces,
        "Sur l’envers de chaque pièce marquée, plier la pince endroit contre endroit et superposer ses "
        "deux traits. Piquer depuis la taille jusqu’à la pointe en rejoignant doucement le pli. Nouer les "
        "fils à la pointe. Repasser les pinces des devants vers le milieu devant et celles des dos vers le milieu dos.")]


def _pockets(draft):
    panels = marked(draft, "pocket-position")
    if not panels:
        return []
    where = "du devant" if draft["garment"] == "skirt" else "du dos"
    return [step(f"Préparer et plaquer les poches {where}", ["pocket", *panels],
        "Sur chaque poche, rentrer le bord supérieur de 2,5 cm au total, en cachant le bord à vif, puis "
        "piquer cette ouverture. Repasser les autres marges sur l’envers. Placer les poches sur l’endroit "
        f"{where}, aux repères. Surpiquer les côtés et le fond, puis renforcer les deux angles supérieurs. "
        "Vérifier que la main entre par le haut.")]


def _waist(draft, body):
    parts = draft["pieces"]
    bands = [p["id"] for p in parts if p["id"].startswith("waistband")]
    if not bands:
        return [step("Border la taille avec le biais", body,
            "Ouvrir un repli du biais et l’épingler sur l’endroit de la taille, en laissant dépasser ses "
            "extrémités à chaque ouverture. Piquer sur la ligne de taille puis dégarnir la marge. Rabattre "
            "le biais vers l’envers, rentrer ses extrémités et fixer le bord replié sur tout le tour.")]

    elastic = draft.get("elasticWaist", False)
    result = []
    if not elastic:
        result.append(step("Entoiler la ceinture", bands,
            "Appliquer l’entoilage sur l’envers de la moitié extérieure. Repasser le pli longitudinal indiqué "
            "sur le patron puis rouvrir la bande. Repérer le cran de fin de croisure avant la pose."))
    if any(p["id"] == "loops" for p in parts):
        result.append(step("Préparer les cinq passants", ["loops", *bands],
            "Plier chaque passant dans la longueur, endroit contre endroit. Piquer le bord long, retourner "
            "et repasser. Sur la ceinture encore à plat, fixer les deux extrémités rentrées sur sa moitié "
            "extérieure, aux cinq repères. Former une petite boucle libre entre les deux points d’attache."))
    if elastic:
        result.append(step("Monter la coulisse et enfiler l’élastique", bands + body,
            "Fermer les petits côtés de la bande en anneau, ouvrir la couture au fer et plier la bande "
            "en deux, envers contre envers. Épingler ses bords longs ensemble sur la taille, endroit contre "
            "endroit. Piquer en laissant un passage. Glisser l’élastique de 2 cm dans la coulisse, le régler "
            "à l’essayage, vérifier qu’il reste à plat puis superposer et piquer ses extrémités. Fermer le passage."))
    else:
        result.append(step("Monter la ceinture sur la taille", bands + body,
            "Épingler le bord long extérieur sur la taille, endroit contre endroit. À chaque ouverture, "
            "aligner le cran de fin de croisure avec le bord du vêtement et laisser dépasser la croisure de "
            "3 cm. Piquer, repasser les marges vers le haut. Plier la bande endroit contre endroit pour "
            "piquer ses petits côtés. Dégarnir les angles, retourner, rentrer le bord intérieur et le fixer "
            "sur la première couture."))
        if any(p["id"] in bands and any(m["type"] == "buttonhole" for m in p["marks"]) for p in parts):
            size = draft.get("style", {}).get("waistButton", {}).get("diameter")
            button = number(10 * size) if size else "12"
            hole = number(10 * (size + .2)) if size else "15"
            result.append(step("Fermer la ceinture par un bouton", bands,
                f"Broder la boutonnière de {hole} mm aux repères et l’ouvrir entre ses arrêts. Superposer les "
                f"extrémités à l’essayage et fixer le bouton de {button} mm sur le repère en vis-à-vis."))
        else:
            result.append(step("Poser les agrafes de ceinture", bands,
                "Fermer provisoirement chaque croisure et vérifier à l’essayage que la taille est confortable. "
                "Coudre une agrafe sous l’extrémité qui recouvre et sa porte en vis-à-vis, sans traverser "
                "la face extérieure de la ceinture."))
    return result


def _skirt_opening(draft):
    opening, finish = fastening_steps(draft)
    ids = {p["id"] for p in draft["pieces"]}
    if "hook-stand" in ids:
        back = marked(draft, "notch", "Arrêt ouverture à agrafes")
        opening.append(step("Préparer la sous-patte à agrafes du dos", ["hook-stand", *back],
            "Laisser le milieu dos ouvert de la taille au cran d’arrêt des agrafes. Plier la sous-patte "
            "dans la longueur, endroit contre endroit, piquer son pied puis retourner. Finir les bords du "
            "milieu dos. Fixer la sous-patte sous le bord droit de la personne qui porte la jupe."))
        finish.append(step("Coudre les trois agrafes du dos", ["hook-stand", *back],
            "Rapprocher les bords dos comme à l’essayage. Coudre les trois agrafes aux repères sur l’envers "
            "du bord gauche et les trois portes en vis-à-vis sur la sous-patte. Vérifier leur alignement "
            "en fermant le dos depuis le bas."))
    elif "fasteners" not in draft:
        panels = marked(draft, "zip", "Fin de fermeture")
        if "fly-facing" in ids:
            opening.append(step("Monter la braguette au milieu devant", [*panels, "fly-facing", "fly-shield"],
                "Réserver le milieu devant de la taille au cran de fin de fermeture. Piquer le parement "
                "sur un bord, endroit contre endroit, puis le rabattre sur l’envers. Plier la sous-patte "
                "en deux et finir son pied. Fixer un ruban du zip sur le bord opposé, avec la sous-patte "
                "dessous. Fermer le zip, aligner les milieux et fixer l’autre ruban au parement. Surpiquer "
                "le contour de braguette en écartant la sous-patte."))
        else:
            opening.append(step("Poser la glissière centrée au milieu dos", panels,
                "Bâtir les deux dos endroit contre endroit entre la taille et le cran de fin de fermeture. "
                "Ouvrir les marges au fer. Sur l’envers, centrer les dents du zip fermé sur le bâti, "
                "l’arrêt inférieur au cran. Épingler les rubans. Avec le pied à fermeture, surpiquer des "
                "deux côtés et en travers sous l’arrêt. Retirer le bâti du milieu puis essayer le curseur."))
    old_buttons = marked(draft, "button", "Bouton décoratif")
    if old_buttons:
        finish.append(step("Coudre les deux boutons décoratifs", old_buttons,
            "Coudre un bouton sur chacun des deux repères du devant, en miroir, et arrêter les fils sur l’envers."))
    return opening, finish


def _skirt(draft):
    pieces = draft["pieces"]
    body = [p["id"] for p in pieces if p["id"].startswith(("front", "back"))]
    result = []
    for panel, name in (("front", "devant"), ("back", "dos")):
        if f"{panel}-upper" in body:
            result.append(step(f"Réunir le haut et le bas du {name}", [f"{panel}-upper", f"{panel}-lower"],
                "Poser le bord inférieur du haut sur le bord supérieur du bas, endroit contre endroit. "
                "Faire coïncider le cran de raccord et les extrémités sur la ligne de couture. Piquer puis "
                "surfiler les marges et repasser la couture. Reporter à travers le raccord tous les tracés "
                "qui se prolongent sur les deux pièces."))
    result.extend(_darts(draft))
    if draft["pleats"]:
        result.append(step("Former les deux plis couchés du devant", marked(draft, "pleat"),
            "Sur chaque moitié du devant, pincer l’arête A et la poser sur la ligne C. Laisser la ligne B "
            "former le fond du pli sur l’envers. Coucher le pli vers la couture de côté, en miroir à droite "
            f"et à gauche. Chaque pli absorbe {number(draft['pleats']['intakePerPleatCm'])} cm à la taille. "
            "Bâtir en travers dans la marge de taille et laisser les plis libres jusqu’en bas."))
    result.extend(_pockets(draft))
    opening, finish = _skirt_opening(draft)
    result.extend(opening)
    front = next(p for p in draft["panels"] if p["id"] == "front")
    centres = "le milieu dos" if front["fold"] else "les milieux devant et dos"
    slit = draft["slitHeight"]
    reserve = " Arrêter la couture dos au repère supérieur de la fente." if slit else ""
    result.append(step("Bâtir la jupe et vérifier l’aisance", body,
        f"Épingler les panneaux endroit contre endroit. Bâtir les côtés et {centres}, en raccordant les "
        "crans de bassin. Garder libres les ouvertures aux endroits repérés." + reserve +
        " Essayer la jupe avec la taille maintenue en place. Vérifier que les côtés restent verticaux et "
        "que la personne peut s’asseoir. Ajuster le bâti, puis piquer les coutures et presser les marges ouvertes."))
    if slit:
        result.append(step("Finir la fente au milieu dos", marked(draft, "slit"),
            f"Depuis l’ourlet fini, contrôler la hauteur de fente de {number(slit)} cm jusqu’au repère. "
            "Surfiler séparément les deux bords. Prolonger le pli des marges de la couture dos sur chaque bord "
            "de fente et surpiquer chaque côté. Renforcer le haut de la fente en travers."))
    result.extend(_waist(draft, [p for p in body if not p.endswith("-lower")]))
    result.extend(finish)
    result.append(step("Régler et piquer l’ourlet de la jupe", [p for p in body if not p.endswith("-upper")],
        "À l’essayage, marquer le bas à la même hauteur du sol tout autour. "
        + ("Déployer les plis pour travailler l’ourlet à plat. " if draft["pleats"] else "")
        + f"Surfiler le bord, le relever de {number(draft['hem'])} cm sur l’envers, repasser puis piquer."
        + (" Finir séparément les deux extrémités de part et d’autre de la fente." if slit else "")
        + (" Reformer les plis au fer." if draft["pleats"] else "")))
    return result


def _trousers(draft):
    body = ["front", "back"]
    result = _darts(draft) + _pockets(draft)
    opening, finish = fastening_steps(draft)
    result.extend(opening)
    result.append(step("Bâtir le milieu devant puis le milieu dos", body,
        "Superposer les deux devants endroit contre endroit. Bâtir la courbe du milieu devant jusqu’à la "
        "pointe de fourche. Faire de même avec les deux dos, dont la fourche est plus longue. Si une "
        "ouverture est repérée sur l’un de ces milieux, commencer le bâti juste sous son arrêt."))
    result.append(step("Réunir devant et dos aux côtés et aux entrejambes", body,
        "Poser le devant assemblé sur le dos assemblé, endroit contre endroit. Bâtir les deux côtés en "
        "alignant les crans de bassin et de genou, en laissant chaque ouverture repérée libre. À l’intérieur "
        "des jambes, épingler d’abord la jonction des fourches. Bâtir depuis cette jonction jusqu’à chacun "
        "des bas en raccordant les crans de genou intérieur."))
    result.append(step("Essayer avant de piquer les jambes", body,
        "Maintenir le haut à la taille avec un ruban et essayer le pantalon bâti. S’asseoir et faire "
        "quelques pas pour vérifier la hauteur de fourche, l’aisance des cuisses et la position des genoux. "
        "Reporter les ajustements sur les deux jambes. Piquer sur le bâti, renforcer la courbe de fourche "
        "par une seconde piqûre dans la marge, retirer le bâti, surfiler et repasser les coutures."))
    result.extend(_waist(draft, body))
    result.extend(finish)
    result.append(step("Égaliser et piquer les deux ourlets", body,
        f"Essayer le pantalon avec les chaussures prévues et la taille fermée. Épingler les deux bas à "
        f"la hauteur voulue, les comparer et surfiler les bords. Relever {number(draft['hem'])} cm sur "
        "l’envers, bâtir et piquer chaque jambe en tournant autour du bas. Repasser."))
    return result


def lower_steps(project, draft):
    if draft["garment"] == "skirt":
        return _skirt(draft)
    return _trousers(draft)
