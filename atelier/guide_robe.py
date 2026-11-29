"""Montage des robes sans manches, avec les valeurs du patron calculé."""
from .guide_fermetures import number, step


def dress_steps(draft):
    if draft.get("patternId") in ("strappy-dress", "strapless-dress"):
        return _open_dress_steps(draft)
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


def _open_dress_steps(draft):
    style = draft["style"]
    strappy = draft["patternId"] == "strappy-dress"
    bodice = ["front", "back"] if strappy else ["front", "side-front", "back", "side-back"]
    skirt = ["front", "back"] if strappy else ["skirt-front", "skirt-back"]
    lining = ["lining-front", "lining-back"] if strappy else bodice
    steps = []
    if strappy:
        steps.append(step("Préparer les deux bretelles", ["strap"],
                          f"Repasser chaque bande en deux dans le sens de la longueur, puis rouvrir. "
                          "Rabattre chacun des longs bords coupés jusqu’au pli central. Refermer la bande "
                          f"et surpiquer les deux longs côtés. La largeur finie est de {number(style['strapWidth'])} cm. "
                          f"Marquer les lignes de pose à 1 cm des bouts, espacées de {number(style['strapLength'])} cm."))
    else:
        steps.append(step("Bâtir le bustier et vérifier sa tenue", bodice,
                          "Sur une toile, reporter les crans de poitrine et de sous-poitrine. Épingler les petits côtés "
                          "sur les milieux correspondants en faisant coïncider les lignes de piqûre. Bâtir les découpes "
                          "et les côtés. Fermer provisoirement le dos sur le tracé. Essayer debout puis assis. Le bord "
                          "supérieur doit suivre le buste et la taille rester confortable. Reporter les corrections sur "
                          "les pièces extérieures et la doublure avant de couper le tissu définitif."))
    if any(p["id"] == "pocket" for p in draft["pieces"]):
        steps.append(step("Poser les poches sur le devant déplié", ["pocket", skirt[0]],
                          "Surfiler le bord du haut de chaque poche, le rentrer de 2,5 cm et le piquer. Repasser "
                          "les marges des côtés et du fond vers l’envers. Bâtir la paire sur les repères du devant, "
                          "puis surpiquer le contour en laissant le haut ouvert. Renforcer ses extrémités."))
    if strappy:
        steps.extend([
            step("Préparer la robe et sa doublure de buste", [*bodice, *lining],
                 "Piquer les côtés de la robe endroit contre endroit. Assembler de même les côtés de la doublure. "
                 "Repasser les coutures. Faire au bas de la doublure un double rentré de 0,75 cm et le piquer. "
                 "Laisser le milieu dos ouvert dans les deux matières."),
            step("Bâtir et essayer les bretelles", ["strap", "front", "back"],
                 "Placer les extrémités sur l’endroit des plateaux repérés au devant et au dos. Les bretelles "
                 "pendent vers l’intérieur de la robe. Aligner les lignes de pose et contrôler que chaque bande "
                 "reste à plat sur l’épaule. Bâtir. Essayer, ajuster la longueur, puis reporter les mêmes valeurs à droite et à gauche."),
        ])
    else:
        steps.extend([
            step("Assembler les découpes et les côtés du corsage", bodice,
                 "Piquer le petit côté devant au milieu devant du même côté, endroit contre endroit, en alignant "
                 "les crans de poitrine et de sous-poitrine. Faire de même au dos. Piquer les côtés et repasser "
                 "les coutures ouvertes sur un coussin de repassage. Répéter sur la doublure. Garder les milieux dos ouverts."),
            step("Monter les six baleines sur la doublure", bodice,
                 "Centrer une coulisse sur l’envers de chacune des quatre découpes et de chacune des deux coutures "
                 "de côté de la doublure. Piquer ses bords en laissant les bouts accessibles. "
                 f"Couper deux baleines souples de {number(style['frontBoneLength'])} cm pour les découpes devant, "
                 f"deux de {number(style['backBoneLength'])} cm pour les découpes dos et deux "
                 f"de {number(style['sideBoneLength'])} cm pour les côtés. Arrondir et protéger les extrémités. "
                 "Glisser les baleines et arrêter les coulisses en gardant un jeu de 1 cm aux lignes de couture du haut et de la taille."),
            step("Assembler la jupe et la réunir au corsage", [*bodice, *skirt],
                 "Piquer les côtés de la jupe endroit contre endroit et les repasser. Épingler la jupe à la taille "
                 "du corsage extérieur, endroit contre endroit. Aligner les milieux, les côtés et les crans de découpe. "
                 "Piquer puis coucher la marge vers le corsage. Laisser le milieu dos libre."),
        ])
    back = ["back"] if strappy else ["back", "skirt-back"]
    steps.append(step("Poser la fermeture invisible au milieu dos", back,
                      f"Surfiler les bords. Bâtir puis piquer les rubans de la glissière de {number(style['zipLength'])} cm "
                      "sur l’endroit du dos, dents le long de la couture et arrêts supérieurs juste sous le bord fini. "
                      "Si le zip doit être raccourci, créer un nouvel arrêt en bas. "
                      + ("Aligner les coutures de taille avant de piquer le second ruban. " if not strappy else "")
                      + "Fermer le zip, vérifier le raccord en haut et piquer le milieu dos depuis l’arrêt jusqu’au bas."))
    steps.append(step("Retourner le bord supérieur avec la doublure", [*bodice, *lining] if strappy else bodice,
                      "Ouvrir le zip. Épingler la doublure sur la robe, endroit contre endroit. "
                      + ("Prendre les bretelles en sandwich à leurs quatre repères. " if strappy else "")
                      + "Piquer tout le bord supérieur à 1 cm. Dégarnir, cranter les courbes et sous-piquer sur la doublure "
                      "partout où le pied peut passer. Retourner et presser. Rabattre les bords dos de la doublure sur "
                      "les rubans du zip et les fixer à la main en laissant les dents libres."))
    if not strappy:
        steps.append(step("Fixer le ruban intérieur de taille", bodice,
                          f"Couper le gros-grain à {style['waistStayLength']} cm, réserve de croisure et replis compris. "
                          "Essayer le ruban à la taille, assis et debout, marquer une fermeture confortable puis replier "
                          "les bouts et poser l’agrafe au dos. Rentrer le bas de la doublure sur la couture de taille et "
                          "le fixer. Maintenir le gros-grain sur l’envers aux coutures côté et aux découpes, à travers "
                          "les marges, en laissant les extrémités libres pour fermer l’agrafe avant le zip."))
    steps.append(step("Régler et piquer l’ourlet", skirt,
                      f"Essayer la robe fermée, marquer le bas à hauteur régulière, puis surfiler et replier l’ourlet "
                      f"de {number(draft['hem'])} cm sur l’envers. Répartir l’excédent de tissu au fer, bâtir puis piquer."))
    return steps
