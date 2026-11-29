"""Assemble the openings drawn by fastenings.py, then finish them after fitting."""

from .fastenings import PLACES, _seam_button


def number(value):
    return f"{value:.2f}".rstrip("0").rstrip(".").replace(".", ",")


def step(title, pieces, text):
    return {"title": title, "pieces": list(pieces), "text": text}


def marked(draft, kind, prefix=""):
    return [
        piece["id"] for piece in draft["pieces"]
        if any(mark["type"] == kind and mark["label"].startswith(prefix)
               for mark in piece["marks"])
    ]


def fastening_steps(draft):
    """Return operations on the body, and buttons to finish after the first fitting."""
    if "fasteningPieces" in draft:
        draft = {**draft, "pieces": draft["fasteningPieces"]}
    fasteners = draft.get("fasteners") or {}
    opening, finish = [], []
    zip_ = fasteners.get("zip")
    if zip_:
        place = PLACES[zip_["position"]]
        panels = marked(draft, "zip", "Pose zip")
        length = number(zip_["length"])
        if zip_.get("construction") == "fly":
            opening.append(step("Monter la braguette sous patte au milieu devant", panels + ["zip-facing"],
                f"Bâtir le milieu devant jusqu’au cran et piquer la fourche juste sous cet arrêt. "
                f"Assembler le parement au bord gauche porté, le tourner sur l’envers et sous-piquer. "
                f"Bâtir un ruban du zip de {length} cm sous le bord droit légèrement décalé du milieu. "
                "Fermer le zip et aligner les milieux. Fixer l’autre ruban au parement seul, puis piquer "
                "le J tracé sur le devant gauche en maintenant la sous-patte à l’écart."))
        elif zip_["visible"]:
            opening.append(step(f"Poser la glissière apparente au {place}", panels + ["zip-facing"],
                "Bâtir les deux bords ensemble sur la ligne de couture. Entoiler le parement et le poser "
                f"endroit contre endroit, son axe sur le bâti. Piquer de part et d’autre sur {length} cm, "
                "à la largeur des dents, et en travers au pied. Ouvrir le bâti, fendre le parement sur "
                "son axe et cranter jusqu’aux deux angles du pied sans couper la piqûre. Retourner le parement "
                "sur l’envers. Centrer les dents dans la fenêtre, bâtir puis surpiquer les deux rubans."))
        else:
            opening.append(step(f"Poser la glissière invisible au {place}", panels,
                f"Ouvrir la glissière de {length} cm. Épingler un ruban endroit contre endroit sur chaque "
                "bord, spirale sur la ligne de couture, arrêts supérieurs à la même hauteur. Dérouler "
                "légèrement la spirale et piquer chaque ruban jusqu’au cran d’arrêt avec le pied adapté. "
                "Fermer la glissière et vérifier que les repères se rejoignent."))
        if zip_["position"] == "front":
            opening.append(step("Fixer la sous-patte derrière la glissière", panels + ["zip-shield"],
                "Plier la sous-patte en deux dans la longueur, endroit contre endroit. Piquer son pied, "
                "retourner et surfiler ensemble les deux bords longs. Les fixer sous un seul ruban du zip. "
                "Vérifier que le curseur coulisse librement et que la sous-patte protège la peau."))

    buttons = fasteners.get("buttons")
    if buttons:
        place = PLACES[buttons["position"]]
        count = buttons["count"]
        buttons_label = "le bouton" if count == 1 else f"les {count} boutons"
        diameter = number(buttons["diameter"] * 10)
        if buttons["mode"] == "decorative":
            panels = [pid for pid in marked(draft, "button", "Bouton ")
                      if pid.startswith(("front", "back")) or pid.partition(":")[0] in ("pocket-facing", "coin-pocket")]
            pocket = (" Garder le sac de poche libre en cousant le bouton sur la seule épaisseur extérieure."
                      if any(p.partition(":")[0] in ("back-patch", "pocket-facing", "coin-pocket") for p in panels) else "")
            finish.append(step(f"Coudre {buttons_label} de décoration", panels,
                f"Placer {buttons_label} de {diameter} mm aux points numérotés du {place}. Chaque point "
                "désigne une seule position sur le vêtement. Respecter la moitié indiquée sur le patron "
                "et arrêter les fils sur l’envers." + pocket))
        else:
            panels = marked(draft, "placket")
            parts = panels + ["button-stand", "buttonholes"]
            if _seam_button(buttons):
                opening.append(step(f"Monter les pattes au {place}", parts,
                    "Entoiler une moitié de chaque bande et marquer son pli au fer. Laisser libres les bords "
                    "du vêtement jusqu’au cran de pied de patte. Endroit contre endroit, piquer une bande "
                    "sur chaque bord au trait de piquage. Dégarnir les marges, rabattre chaque bande sur son "
                    "pli et fixer son bord intérieur rentré. Superposer les axes, patte de boutonnières dessus."))
            else:
                pleat = (" Si le tracé est interrompu par un pli, le bâtir pour raccorder les segments marqués."
                         if draft.get("pleats") and any(p.startswith("front") for p in panels) else "")
                opening.append(step(f"Ouvrir la fente boutonnée au {place}", parts,
                    "Entoiler l’envers à l’emplacement marqué et une moitié de chaque patte." + pleat +
                    " Marquer les plis au fer. Poser une patte de chaque côté de l’axe, endroit contre endroit, "
                    "aux traits du patron. Piquer entre les deux extrémités repérées. Fendre entre les piqûres, "
                    "puis cranter en Y vers les angles. Rabattre les pattes sur leur pli, rentrer et fixer "
                    "les bords intérieurs. Superposer les axes et fixer les petits triangles aux extrémités."))
            finish.append(step("Broder les boutonnières et poser les boutons", ["buttonholes", "button-stand"],
                f"Sur une chute avec le même entoilage, essayer un bouton de {diameter} mm dans une "
                f"boutonnière de {number((buttons['diameter'] + .2) * 10)} mm. Broder sur la patte supérieure "
                f"dans le sens tracé, puis ouvrir chaque boutonnière entre les arrêts. Superposer les pattes "
                f"au {place} et coudre {buttons_label} sur les points correspondants de la sous-patte."))
    return opening, finish
