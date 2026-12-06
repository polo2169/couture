import React, { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Dialog } from "./dialogs";

const techniques = [
  {
    name: "Ourlet simple",
    paper: "Sélectionne le bord fini et indique la profondeur du rentré dans Hem Allowance. Cette profondeur s’ajoute à la marge de couture.",
    assembly: "CLO rabat le tissu sur l’envers et le coud. L’option Ironing presse le pli pendant la simulation. Cet outil forme un seul repli.",
    local: "Sur la robe trapèze, observe l’écart entre le bas fini et le bord de coupe. Dans le studio, Ajouter une finition permet de choisir le bord et la profondeur du rentré. La coupe et la ligne de pli se recalculent ensemble.",
    example: ["a-line-dress", "front", "Examiner le devant de la robe"],
    sources: [["Profondeur d’ourlet et repassage", "115013370408-Edit-Seam-Allowance-Properties"]],
  },
  {
    name: "Poche plaquée",
    paper: "Dessine l’empreinte sur le vêtement et duplique-la en pièce avec Clone as Pattern. Tu obtiens le gabarit de poche et son emplacement exact sur le support.",
    assembly: "Couds les côtés et le fond à l’empreinte en laissant l’entrée libre. Superimpose Over utilise ces coutures pour placer la poche sur l’endroit du vêtement avant la simulation.",
    local: "Sur le jean, la poche dos a son propre gabarit. La pièce dos porte son repère de placement. Tu peux examiner les deux dans les pièces à plat.",
    example: ["five-pocket-jeans", "back-patch", "Examiner la poche dos du jean"],
    sources: [["Dupliquer une forme interne", "115000343287-Clone-as-Pattern-Internal-Shape"], ["Superposer des pièces cousues", "115000512508-Superimpose"]],
  },
  {
    name: "Boutons et boutonnières",
    paper: "Place les boutons sur une patte et les boutonnières sur la patte opposée. Dans la vue 2D, la position d’une boutonnière peut être saisie par mesure.",
    assembly: "Avec Fasten Button, sélectionne un bouton puis sa boutonnière. Les deux pans se rejoignent. Tu peux défaire chaque paire pendant l’essayage.",
    local: "Dans Finitions, choisis la pièce en regard et sa rangée de boutonnières, ou crée les ouvertures correspondantes. Dans Essayage, coche ou décoche chaque bouton pour observer le tombé des deux pattes.",
    example: ["straight-shirt", "buttonholes", "Examiner la patte de boutonnières"],
    sources: [["Placer une boutonnière", "115000837467--Tool-Create-Buttonhole"], ["Boutonner et déboutonner", "115000932327--Tool-Fasten-Unfasten-Button"]],
  },
  {
    name: "Col de chemise",
    paper: "Pour un col sur pied, prépare le pied qui suit l’encolure et le tombant qui se rabat. Trace une ligne interne à l’endroit où le col doit casser.",
    assembly: "Place le pied autour du cou et assemble-le à l’encolure et au tombant. Avec Fold Arrangement, rabats le tombant autour de sa ligne de cassure avant de lancer le drapé.",
    local: "La chemise à pans arrondis fournit le pied et le tombant du col. Examine les crans des gabarits pour repérer les bords qui s’assemblent.",
    example: ["overshirt", "collar", "Examiner le tombant du col"],
    sources: [["Plier une pièce en 3D", "115000483547-Fold-Arrangement"], ["Construction du col, p. 33–38", "https://support.clo3d.com/hc/en-us/article_attachments/360002838047#page=33"]],
  },
  {
    name: "Braguette zippée",
    paper: "Prépare le parement de braguette et la sous-patte. Le parement reçoit un ruban de la fermeture. La sous-patte se place derrière l’autre ruban, côté corps.",
    assembly: "Avec Zipper, indique successivement le trajet des deux rubans. CLO repère la même longueur sur le second. Déplace le curseur puis simule pour examiner la braguette ouverte ou fermée.",
    local: "Dans Finitions, trace chaque ruban du haut vers la base de la braguette. Le parement et la sous-patte portent leurs repères de pose. Dans Essayage, déplace le curseur pour fermer la longueur voulue.",
    example: ["five-pocket-jeans", "zip-facing", "Examiner le parement de braguette"],
    sources: [["Poser et manipuler la glissière", "115004529388-Create-and-Edit-Zipper"]],
  },
  {
    name: "Doublure",
    paper: "Dans CLO, Layer Clone (Under) génère une copie liée sous le panneau. Le contour et les lignes internes peuvent recevoir les coutures de liaison.",
    assembly: "Les couches portent leurs propres matières. Vérifie le côté du vêtement, les bords à assembler et ceux qui doivent rester libres pour retourner la doublure.",
    local: "Dans Ajouter une finition, choisis Doublure et coche les panneaux à doubler. Chaque gabarit suit son panneau support. Le plan de coupe et le métrage identifient la matière intérieure.",
    example: ["strapless-dress", "front", "Examiner le devant doublé du bustier"],
    sources: [["Cloner une couche en dessous","115012378428-Layer-Clone-Under"]],
  },
];

export function StudioFinishGuide({close}) {
  const [name, setName] = useState(techniques[0].name);
  const technique = techniques.find(item => item.name === name);
  const [model, piece, exampleLabel] = technique.example;
  return <Dialog title="Guide des finitions" close={close} wide>
    <div className="studio-finish-guide">
      <label className="form-label">Finition à examiner
        <select value={name} onChange={event => setName(event.target.value)}>
          {techniques.map(item => <option key={item.name}>{item.name}</option>)}
        </select>
      </label>
      <dl className="guide-list">
        <dt>Patron 2D dans CLO</dt><dd>{technique.paper}</dd>
        <dt>Montage 3D dans CLO</dt><dd>{technique.assembly}</dd>
      </dl>
      <div className="studio-finish-links" aria-label="Documentation officielle de CLO">
        {technique.sources.map(([label, path]) => <a key={path} href={path.startsWith("https:") ? path : "https://support.clo3d.com/hc/en-us/articles/"+path}
          target="_blank" rel="noreferrer">CLO · {label}<ArrowUpRight size={13} aria-hidden="true"/></a>)}
      </div>
      <section><h3>À observer dans Lisière</h3><p>{technique.local}</p>
        <a href={"#patrons/"+model+"/pieces/"+piece} target="_blank" rel="noreferrer">{exampleLabel}<ArrowUpRight size={14} aria-hidden="true"/></a>
      </section>
    </div>
  </Dialog>;
}
