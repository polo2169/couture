"""Tailored jackets and waistcoats drafted by the FreeSewing metric generators."""
from functools import lru_cache
import json
import os
from pathlib import Path
import shutil
import subprocess

from .pattern import _number

ROOT = Path(__file__).resolve().parent.parent
FABRICS = {
    "fabric": "Tissu principal", "lining": "Doublure", "interfacing": "Entoilage",
    "canvas": "Toile tailleur", "specialty": "Feutre de dessous de col",
}
# Reference chart values in cm, in order femme / homme / enfant.
TAILOR_MEASURES = {
    "biceps": ((27, 35, 21), 12, 68, "Le tour de biceps"),
    "hpsToBust": ((27.5, 28, 20), 10, 55, "La hauteur de poitrine depuis l’épaule"),
    "hpsToWaistBack": ((39.5, 47, 32), 20, 75, "La longueur épaule-taille dos"),
    "waistToArmpit": ((17, 21, 14), 6, 45, "La hauteur taille-aisselle"),
    "shoulderSlope": ((13, 13, 13), 1, 35, "La pente d’épaule"),
    "shoulderToElbow": ((34, 36, 25), 12, 55, "La longueur épaule-coude"),
    "highHip": ((90, 87, 65), 35, 210, "Le tour de petites hanches"),
    "waistToHighHip": ((12.5, 13, 10), 5, 28, "La hauteur des petites hanches"),
    "wrist": ((16, 18, 13), 8, 38, "Le tour de poignet"),
}


@lru_cache(maxsize=1)
def _node():
    candidates = [
        os.environ.get("ATELIER_NODE"), shutil.which("node"),
        "/opt/homebrew/opt/node@24/bin/node", "/opt/homebrew/opt/node@22/bin/node",
        "/opt/homebrew/opt/node@20/bin/node",
    ]
    for candidate in candidates:
        if candidate and os.access(candidate, os.X_OK):
            check = subprocess.run([candidate, "-p", "process.versions.node"], capture_output=True,
                                   text=True, timeout=5)
            if check.returncode == 0 and tuple(map(int, check.stdout.strip().split(".")[:2])) >= (20, 19):
                return candidate
    raise ValueError("Installer Node.js 22 ou ultérieur sur le serveur pour les patrons tailleur.")


@lru_cache(maxsize=24)
def _native(payload):
    # Cache immutable JSON, not the lists subsequently annotated by each cutting layout.
    try:
        process = subprocess.run([_node(), str(ROOT / "scripts" / "tailoring-draft.mjs")], input=payload,
                                 cwd=ROOT, capture_output=True, text=True, timeout=18)
    except subprocess.TimeoutExpired as exc:
        raise ValueError("Le tracé tailleur n’a pas convergé pour ces mesures.") from exc
    if process.returncode or not process.stdout:
        raise ValueError("Le moteur FreeSewing n’a pas pu tracer ce modèle. Vérifier les longueurs de buste, "
                         "la carrure, la taille et les petites hanches.")
    return process.stdout


def _guide(jacket, vent_count):
    def step(title, pieces, text):
        return {"title": title, "pieces": pieces.split(), "text": text}

    if not jacket:
        return [
            step("Entoiler les devants et les passepoils", "front pocketWelt pocketInterfacing",
                 "Reporter les jambes de pince, les milieux devant et les ouvertures des poches. "
                 "Entoiler les devants. Poser le petit renfort sur chaque passepoil en alignant le repère. Piquer les pinces des devants et les presser."),
            step("Monter les poches passepoilées", "pocketWelt pocketFacing pocketBag front",
                 "Joindre le sac au passepoil. Aligner le passepoil et la parementure sur les deux grands côtés du rectangle. Piquer, "
                 "ouvrir entre les deux lignes et cranter vers les angles. Retourner le passepoil, fixer les triangles "
                 "et fermer le sac avec sa parementure. Vérifier la symétrie avant de surpiquer."),
            step("Assembler le corps", "back front",
                 "Piquer les pinces dos, puis la couture du milieu dos. Bâtir les épaules et les côtés. Essayer le "
                 "gilet sur une chemise en superposant les milieux devant. Piquer et ouvrir les coutures."),
            step("Préparer la doublure", "frontFacing frontLining back",
                 "Assembler la parementure à la doublure devant suivant la ligne de raccord. Réunir les dos "
                 "en doublure puis les épaules et côtés."),
            step("Finir le V, les emmanchures et les pointes", "front back frontFacing frontLining",
                 "Assembler le corps et la doublure endroit contre endroit aux devants et à l’encolure. "
                 "Piquer aussi le bas en gardant une ouverture au milieu dos. Dégarnir les pointes, cranter et retourner. Rentrer les marges d’emmanchure "
                 "l’une contre l’autre et les fixer à points glissés, "
                 "puis refermer l’ouverture du bas à la main."),
            step("Poser la fermeture", "front",
                 "Vérifier le recouvrement sur le mannequin. Broder les boutonnières aux repères du devant "
                 "supérieur et coudre les boutons en vis-à-vis sur l’autre devant."),
        ]
    vent = ["Piquer le milieu dos sur toute sa longueur.",
            "Arrêter le milieu dos au départ de la fente. Plier les prolongements et former le recouvrement indiqué.",
            "Assembler le milieu dos, puis arrêter les deux coutures latérales du dos aux crans de fente. Plier leurs prolongements."][vent_count]
    return [
        step("Préparer pinces et toile de poitrine", "front chestPiece",
             "Reporter le milieu devant, le cran du revers, la ligne de cassure et les pinces. Piquer les "
             "pinces des devants, les ouvrir au fer et former le volume sur un coussin de repassage."),
        step("Former la poche poitrine", "front chestPocketWelt chestPocketBag",
             "Sur le devant gauche porté, renforcer le rectangle poitrine et bâtir la barrette. Piquer la barrette "
             "et le sac de part et d’autre de l’ouverture. Fendre entre les lignes, cranter aux angles, "
             "retourner, plier le sac sur son repère, piquer ses côtés et fixer les extrémités de la barrette."),
        step("Préparer les poches basses", "front pocket pocketLining side",
             "Assembler chaque poche plaquée à sa doublure et former le repli d’entrée. Dégarnir les courbes, "
             "retourner, repasser et réserver les poches jusqu’à l’assemblage du petit côté."),
        step("Façonner le revers et assembler le corps", "front chestPiece side back",
             "Couper la toile des devants et les plastrons dans le biais, sur la ligne de couture. Former les pinces de toile. Superposer plastron et toile devant, puis les bâtir sur l’envers en gardant le roulé "
             "du revers. Bâtir les petits côtés et les épaules, puis essayer. " + vent +
             " Piquer les raccords, presser puis fixer les poches plaquées aux repères."),
        step("Monter le col tailleur et les parementures", "collar collarStand underCollar frontFacing front back",
             "Préparer le dessous de col en feutre avec sa toile, puis former le pied et le dessus de col. "
             "Raccorder le dessous de col à l’encolure et le dessus aux parementures en alignant les crans. "
             "Assembler les bords des revers et du col, dégarnir les angles, retourner puis former le roulé au fer."),
        step("Assembler les manches en deux parties", "topsleeve undersleeve front side back",
             "Reporter les crans d’emmanchure et de coude. Joindre le dessus et le dessous de chaque manche, "
             "préparer la fente du bas et son ourlet. Bâtir puis monter chaque manche en répartissant l’embu "
             "sur la tête. Vérifier le tombé bras relâchés avant de piquer."),
        step("Poser la poche intérieure et la doublure", "innerPocketWelt innerPocketBag frontFacing frontLining back side topsleeve undersleeve",
             "Ouvrir uniquement la parementure gauche portée au rectangle intérieur renforcé. Former les deux lèvres avec les deux passepoils. Joindre le sac, le plier et fermer ses côtés. Assembler les devants "
             "de doublure aux parementures. Joindre dos, petits côtés et manches de doublure. Raccorder les "
             "poignets et la doublure autour des fentes en laissant de l’aisance au mouvement."),
        step("Régler le bas et poser les boutons", "front back frontFacing",
             "Vérifier les longueurs et le recouvrement à l’essayage. Fixer l’ourlet à points invisibles puis "
             "rabattre la doublure en gardant un pli d’aisance. Marquer les boutonnières en face des points "
             "de boutons, les broder puis coudre les boutons. Aligner quatre petits boutons sur chaque fente de manche, régler leur espacement à l’essayage et les coudre. Presser les revers sur leur ligne de roulé."),
    ]


def draft_tailoring(project, m, s, profile, allowance):
    jacket = project["garment"] == "jacket"
    index = ("femme", "homme", "enfant").index(profile)
    given = project.get("measures", {})
    for key, (defaults, low, high, label) in TAILOR_MEASURES.items():
        m[key] = _number(given, key, defaults[index], low, high, label, unit="°" if key == "shoulderSlope" else "cm")
    if m["waistToArmpit"] >= m["hpsToWaistBack"] or (jacket and m["shoulderToElbow"] >= m["armLength"]):
        raise ValueError("La hauteur taille-aisselle doit rester sous la longueur de buste et le coude avant le poignet.")
    measures = {k: m[k] * 10 for k in ("biceps", "chest", "neck", "waist", "hpsToBust", "hpsToWaistBack",
                                         "shoulderToElbow", "waistToArmpit", "wrist")}
    measures.update(shoulderSlope=m["shoulderSlope"], shoulderToShoulder=m["shoulder"] * 10,
                    shoulderToWrist=m["armLength"] * 10, hips=m["highHip"] * 10,
                    waistToHips=m["waistToHighHip"] * 10)
    ease = _number(s, "chestEasePercent", 8 if jacket else 2, 2 if jacket else 1,
                   20 if jacket else 10, "Le pourcentage d’aisance de poitrine", unit="%")
    buttons = _number(s, "tailoringButtons", 2 if jacket else 6, 1 if jacket else 4,
                      3 if jacket else 12, "Le nombre de boutons", unit="")
    vents = _number(s, "backVents", 1, 0, 2, "Le nombre de fentes", unit="") if jacket else 0
    if buttons != int(buttons) or vents != int(vents):
        raise ValueError("Les nombres de boutons et de fentes doivent être entiers.")
    design = "jaeger" if jacket else "wahid"
    options = {"chestEase": ease / 100, "buttons": str(int(buttons)) if jacket else int(buttons)}
    if jacket:
        options["backVent"] = int(vents)
    payload = json.dumps(dict(design=design, measurements=measures, options=options,
                              allowance=allowance * 10), sort_keys=True, allow_nan=False)
    result = json.loads(_native(payload))
    if jacket:
        from .patch_pockets import jacket_pockets
        jacket_pockets(result, s, allowance)
    steps = _guide(jacket, int(vents))
    result.update(garmentName="Veste de costume" if jacket else "Gilet de costume",
                  patternId=project["patternId"], sourceDesign=design, panels=[], fasteners={},
                  bodyLength=result["length"], waistbandHeight=0, slitHeight=result["style"]["ventLength"],
                  hemCircumference=result["finishedHip"], hem=3 * allowance if jacket else allowance,
                  tailoringSteps=steps, instructions=[step["text"] for step in steps],
                  supplies=["Tissu de costume", "Doublure", "Toile tailleur" if jacket else "Entoilage fin",
                            f"{int(buttons)} boutons devant"] +
                           (["Feutre de dessous de col", "Droit-fil pour la cassure du revers", "8 petits boutons de manche", "Entoilage léger pour les ouvertures", "Épaulettes et cigarettes de tête de manche"] if jacket else []))
    return result
