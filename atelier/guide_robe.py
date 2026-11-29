"""Montage des robes sans manches, avec les valeurs du patron calculé."""
from .guide_fermetures import number, step


def dress_steps(draft):
    style = draft["style"]
    ids = {piece["id"] for piece in draft["pieces"]}
    gathered = "skirt-front" in ids
    skirt = ["skirt-front", "skirt-back"] if gathered else ["front", "back"]
    backs = ["back", "skirt-back"] if gathered else ["back"]
    steps = [step("Stabiliser l’encolure et les emmanchures", ["front", "back"],
                  "Garder les deux demi-dos séparés. Sur chaque bord arrondi, faire une piqûre de soutien "
                  "dans la marge de 1 cm, légèrement en dehors de la ligne de couture. Guider le tissu "
                  "sans l’étirer.")]
    if "pocket" in ids:
        steps.append(step("Poser les poches avant l’assemblage", ["pocket", skirt[0]],
                          "Surfiler le haut de chaque poche, replier les 2,5 cm du haut sur l’envers et piquer. "
                          "Repasser les marges des côtés et du fond vers l’envers en suivant le gabarit. "
                          "Épingler les poches aux repères sur l’endroit du devant déplié. Surpiquer les côtés "
                          "et le fond, puis renforcer les deux coins de l’ouverture."))
    steps.append(step("Piquer les épaules", ["front", "back"],
                      "Poser chaque demi-dos sur le devant, endroit contre endroit. Faire correspondre "
                      "les extrémités des lignes d’épaule, piquer puis surfiler et repasser vers le dos."))
    if gathered:
        steps.extend([
            step("Répartir les fronces de la jupe", skirt,
                 f"Le haut de jupe mesure {number(style['skirtTopCircumference'])} cm sur la ligne de couture. "
                 f"Il doit rejoindre les {number(draft['finishedWaist'])} cm de la taille du corsage. "
                 "Passer deux rangs parallèles de grands points dans la marge, sur les zones de fronces "
                 "repérées. Garder 2 cm plats aux côtés et au milieu dos. Tirer les fils de canette et "
                 "répartir l’ampleur entre les crans de chaque demi-panneau."),
            step("Réunir le corsage et la jupe à la taille", ["front", "skirt-front", "back", "skirt-back"],
                 "Épingler le haut de jupe au bas du corsage, endroit contre endroit, d’abord sur le devant "
                 "puis sur chaque demi-dos. Aligner les milieux, les crans de répartition et les côtés. "
                 "Ajuster les fronces entre ces points, nouer les fils puis piquer avec les fronces visibles. "
                 "Surfiler les marges ensemble et les repasser vers le corsage sans écraser les fronces."),
        ])
    steps.append(step("Bâtir et ajuster les côtés", ["front", "back", *skirt] if gathered else skirt,
                      "Bâtir les côtés endroit contre endroit, de l’aisselle au bas, en alignant les repères. "
                      "Épingler provisoirement le milieu dos sur sa ligne de couture pour l’essayage. "
                      "Vérifier la mobilité des bras et l’aisance en position assise. Corriger le bâti, "
                      "piquer les côtés puis surfiler les marges. Garder le milieu dos ouvert."))
    waist_match = (" Fermer provisoirement le zip après avoir fixé le premier ruban, reporter la hauteur "
                   "de la couture de taille sur le second ruban et épingler les deux tailles face à face."
                   if gathered else "")
    steps.extend([
        step("Poser la fermeture invisible au milieu dos", backs,
             f"Surfiler séparément les bords du dos. Prévoir une longueur utile de {number(style['zipLength'])} cm. "
             "Si la glissière est plus longue, former un nouvel arrêt en bas avant de la raccourcir. "
             "Ouvrir la glissière. Bâtir chaque ruban sur l’endroit du dos, spirale sur la ligne de couture "
             "et arrêts supérieurs juste sous l’encolure finie." + waist_match +
             " Piquer chaque ruban jusqu’au cran d’arrêt avec le pied pour zip invisible. Fermer et "
             "vérifier que les deux bords d’encolure se rejoignent."),
        step("Fermer le dos sous la glissière", [skirt[1]],
             "Écarter la queue du zip, mettre les deux demi-dos endroit contre endroit et piquer du bas "
             "de la fermeture jusqu’à l’ourlet. Raccorder cette piqûre à celle du zip. Repasser les "
             "marges ouvertes et fixer la queue des rubans aux marges."),
        step("Finir l’encolure et les emmanchures au biais", ["front", "back"],
             "Préparer trois bandes de biais de 4 cm de large déplié, une pour l’encolure et une par "
             "emmanchure. À l’encolure, ouvrir le zip et laisser dépasser les extrémités du biais. "
             "Aux emmanchures, ajuster et fermer chaque bande en anneau sous le bras. Poser un bord ouvert "
             "du biais endroit contre endroit et piquer sur le tracé à 1 cm. Dégarnir et cranter les courbes. "
             "Sous-piquer les marges sur le biais puis rabattre le biais sur l’envers. Rentrer son bord libre "
             "et le fixer. Au dos, rentrer les extrémités par-dessus les rubans, en dégageant la spirale."),
        step("Égaliser et piquer l’ourlet de la robe", skirt,
             "Essayer la robe fermée et marquer le bas à hauteur régulière du sol. Surfiler le bord et "
             f"replier l’ourlet de {number(draft['hem'])} cm sur l’envers. Répartir au fer le léger excédent "
             "du bord évasé, bâtir puis piquer. Retirer les fils de bâti et repasser."),
    ])
    return steps
