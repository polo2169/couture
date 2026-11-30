"""Ordre de montage des chemises, d’après les pièces du patron calculé."""

from .guide_fermetures import fastening_steps, marked, number


def shirt_steps(project, draft):
    pieces = {p["id"]: p for p in draft["pieces"]}
    yoke = "back-yoke" in pieces
    cuffed = "cuff" in pieces
    upper_back = "back-yoke" if yoke else "back"
    sleeve_join = ["sleeve", "front", upper_back] + (["back"] if yoke else [])
    slit_pieces = marked(draft, "slit", "Fente d’encolure")
    front_neck = not pieces["front"]["fold"] or "front" in slit_pieces
    neck_opening = "milieu devant" if front_neck else "milieu dos"
    hem = number(draft["hem"])
    steps = []

    def add(title, ids, text):
        steps.append({"title": title, "pieces": ids, "text": text})

    if yoke:
        add("Former le pli du dos", ["back"],
            "Poser le dos à plat, endroit visible. De chaque côté du milieu dos, ramener la ligne A "
            "sur C en laissant le tissu se replier en B. Bâtir les plis dans la marge du haut. "
            "Laisser leur ampleur libre en dessous.")
        between = (
            "Poser un empiècement sur l’endroit du dos, endroit contre endroit, puis le second "
            "sur l’envers, endroit contre envers."
            if pieces["back"]["fold"] else
            "Pour chaque demi-dos, prendre les deux demi-empiècements du même côté. "
            "Poser l’un sur l’endroit du dos, endroit contre endroit, et l’autre sur l’envers, "
            "endroit contre envers. Garder les deux milieux dos séparés pour la fermeture."
        )
        add("Prendre le dos entre les empiècements", ["back", "back-yoke"],
            between + " Aligner les crans « Raccord dos » et piquer les trois épaisseurs. "
            "Relever les deux empiècements vers le cou pour enfermer la couture, puis repasser.")
    if "pocket" in pieces:
        add("Poser les poches sur le devant à plat", ["pocket", "front"],
            "Surfiler le bord supérieur de chaque poche, le replier de 2,5 cm sur l’envers et le piquer. "
            "Repasser les autres marges vers l’envers. Épingler chaque poche au tracé sur l’endroit du "
            "devant. Piquer les côtés et le bas, renforcer les deux coins du haut et laisser l’entrée libre.")

    shoulder_finish = (
        "Piquer chaque devant à l’empiècement extérieur, endroit contre endroit. Coucher les marges "
        "vers le dos. Rentrer le bord de l’empiècement intérieur pour couvrir la piqûre, puis surpiquer. "
        "Bâtir ensemble les deux épaisseurs au bord de l’encolure et des emmanchures."
        if yoke else
        "Poser le devant et le dos endroit contre endroit. Aligner les bords d’épaule depuis "
        "l’encolure jusqu’à l’emmanchure, épingler et piquer chaque épaule. Surfiler les marges "
        "ensemble et les repasser vers le dos."
    )
    add("Assembler les épaules", ["front", upper_back], shoulder_finish)
    if slit_pieces:
        add("Border la fente d’encolure", slit_pieces,
            f"Au {neck_opening}, reporter le trait sur l’ouvrage assemblé. Renforcer sa pointe "
            "avec quelques points courts, puis ouvrir sur le trait. Écarter les deux lèvres, poser "
            "le biais fin en continu, le rabattre sur l’envers et piquer. Vérifier que la tête passe.")

    if cuffed:
        add("Border les fentes de poignets", ["sleeve", "cuff-binding"],
            "Travailler sur chaque manche encore à plat. Renforcer à petits points la pointe de "
            "la fente marquée côté dos. Ouvrir sur le trait et écarter les deux lèvres pour les "
            "aligner sur le long bord de la bande. Piquer, rabattre la bande autour du bord coupé "
            "et surpiquer. Reformer la fente et fixer la bande en diagonale à sa pointe.")
    ease = project.get("settings", {}).get("sleeveCapEase", 0)
    ease_step = (f"Répartir {number(ease)} cm d’embu entre les crans devant et dos en passant "
                 "deux fils de soutien dans la marge du haut de manche. Lisser le tissu, puis bâtir. "
                 if ease else "Répartir le tissu à plat. ")
    add("Monter les manches à plat", sleeve_join,
        "Ouvrir le corps sur la table. Poser chaque tête de manche contre son emmanchure, endroit "
        "contre endroit. Épingler d’abord le cran d’épaule sur la couture d’épaule, puis les crans "
        "devant et dos sur leurs correspondants. " + ease_step +
        "Piquer d’une aisselle à l’autre et surfiler les marges.")

    openings, buttons = fastening_steps(draft)
    steps.extend(openings)
    zip_ = draft["fasteners"]["zip"]
    if zip_ and zip_["position"] in ("front", "back"):
        panel = next(p for p in draft["panels"] if p["id"] == zip_["position"])
        if zip_["endDepth"] < panel["seam"][-1][1] - 0.001:
            location = "milieu devant" if panel["id"] == "front" else "milieu dos"
            to_close = [panel["id"]]
            if panel["id"] == "back" and yoke and zip_["endDepth"] < draft["style"]["yokeDepth"]:
                to_close.insert(0, "back-yoke")
            add(f"Fermer le {location} sous la glissière", to_close,
                "Écarter les rubans du zip sous le cran d’arrêt. Épingler les deux bords du corps "
                "endroit contre endroit. Piquer de la fin de la couture de pose jusqu’au bas, "
                "en raccordant les lignes de piqûre. Repasser les marges ouvertes.")
    side_open = marked(draft, "zip", "Pose zip · côté") or marked(draft, "placket", "Piquage patte · côté")
    add("Fermer les manches et les côtés", ["sleeve", "front", "back"],
        "Plier chaque manche endroit contre endroit et aligner le devant avec le dos au côté. "
        "Faire coïncider les coutures d’emmanchure à l’aisselle. Bâtir, essayer la chemise et "
        "vérifier que les bras peuvent se lever. Piquer le dessous des manches et les côtés"
        + (" en laissant libres les ouvertures latérales. Sur chaque côté ouvrant, piquer seulement "
           "du cran de fin de fermeture jusqu’au bas." if side_open else ".")
        + " Surfiler les marges des coutures fermées.")

    if "collar" in pieces:
        pair = (
            "Former deux paires de demi-cols, une par côté. Pour chaque paire, entoiler une pièce "
            "sur l’envers, puis superposer les deux épaisseurs endroit contre endroit."
            if pieces["collar"]["pair"] else
            "Entoiler l’un des deux cols sur l’envers. Poser le second dessus, endroit contre endroit."
        )
        add("Préparer le col à pointes", ["collar"],
            pair + " Piquer le bord extérieur et les extrémités en gardant ouvert le bord portant "
            "les crans d’épaule. Dégarnir les angles près de la couture, retourner, former les "
            "pointes et repasser.")
        add("Insérer le col entre les deux pieds", ["collar", "stand"],
            "Entoiler un pied de col sur l’envers. Glisser la base ouverte du col entre les pieds "
            "posés endroit contre endroit. Placer les pointes vers le devant, aux repères du patron. "
            "Piquer le bord supérieur des pieds et leurs extrémités. Dégarnir les angles, retourner "
            "et repasser en laissant le bord d’encolure ouvert.")
    else:
        add("Préparer le col officier", ["stand"],
            "Entoiler l’un des deux cols sur l’envers. Poser les deux épaisseurs endroit contre endroit "
            "et piquer le haut ainsi que les extrémités arrondies. Dégarnir et cranter les arrondis "
            "jusqu’à proximité du fil. Retourner et repasser en laissant le bord d’encolure ouvert.")
    add("Monter le col à l’encolure", ["stand", "front", upper_back],
        f"Placer les extrémités du col au {neck_opening}. Épingler l’épaisseur extérieure sur "
        "l’encolure, endroit contre endroit, en faisant coïncider les crans d’épaule. Piquer, "
        "cranter la marge dans les courbes, puis la coucher dans le col. Rentrer le bord intérieur "
        "sur la piqûre, bâtir et surpiquer tout près du bord.")

    if cuffed:
        if draft["style"]["cuffFinish"] == "gathers":
            add("Froncer le bas des manches", ["sleeve", "cuff"],
                "Entre les repères de fronces, passer deux rangs de grands points dans la marge. "
                "Tirer les fils de canette et répartir les fronces jusqu’à ce que le bas de manche "
                "s’ajuste au poignet, du premier petit côté au cran « Fin de croisure ». Nouer "
                "les fils et bâtir.")
        else:
            add("Former les deux plis de chaque manche", ["sleeve", "cuff"],
                "Pour chaque pli marqué au bas de la manche, superposer les deux traits et coucher "
                "le pli vers la fente. Bâtir dans la marge. Mesurer le bas de manche ainsi réduit "
                "contre le poignet, du premier petit côté au cran « Fin de croisure ».")
        add("Monter les poignets", ["cuff", "sleeve"],
            "Entoiler une moitié de chaque poignet sur l’envers. Piquer son long bord extérieur au "
            "bas de manche, endroit contre endroit, en laissant la croisure libre au-delà du cran. "
            "Plier le poignet endroit contre endroit au repli marqué. Fermer les bouts et le dessous "
            "de la croisure, dégarnir, retourner. Rentrer le bord intérieur sur la couture et surpiquer.")

    hems = "l’ourlet arrondi des pans" if yoke else "les ourlets du corps et des manches"
    add("Essayer et piquer les ourlets", ["front", "back"] if cuffed else ["front", "back", "sleeve"],
        f"Enfiler la chemise et vérifier la longueur. Marquer {hems} sur l’envers. Répartir "
        f"la valeur totale de {hem} cm en deux replis, presser puis piquer le long du repli intérieur."
        + (" Former les replis en suivant chaque courbe et conserver la différence de longueur "
           "entre le devant et le dos." if yoke else ""))
    steps.extend(buttons)
    if cuffed:
        add("Boutonner les poignets", ["cuff"],
            "Essayer la croisure de chaque poignet fermé autour du poignet. Broder la boutonnière "
            "de 14 mm suivant son repère, puis l’ouvrir. Poser le bouton de 12 mm en vis-à-vis sur "
            "la partie située dessous. Vérifier le passage du bouton et repasser les deux poignets.")
    return steps
