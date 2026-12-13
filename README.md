# Lisière — atelier de couture

Dans le studio Lisière, vous dessinez les pièces en centimètres, les placez sur le mannequin, définissez leurs coutures et imprimez le patron et le plan de coupe à la maison. Le Mac conserve les projets et effectue les calculs. Un PC ou un iPad du foyer accède au même atelier dans son navigateur.

## Démarrer sur le Mac

1. Installez Python 3.10 ou plus récent et une version LTS de Node.js avec npm. Pour le drapé physique, installez aussi Blender dans le dossier Applications. L’aperçu interactif et le patron fonctionnent indépendamment de Blender.
2. Double-cliquez sur **Lancer Lisière.command** dans le Finder. Le premier lancement télécharge les dépendances et prépare l’interface. Une fois l’installation terminée, les polices, les modèles et les calculs sont disponibles localement.
3. L’atelier s’ouvre sur le Mac. Pour l’utiliser sur l’iPad ou sur un autre ordinateur connecté au Wi-Fi du foyer, saisissez l’adresse **Sur le Wi-Fi** affichée dans le Terminal. Gardez le Mac éveillé. Les appareils qui accèdent à cette adresse partagent les projets et peuvent les modifier.
4. Pour arrêter le service, appuyez sur **Ctrl+C** dans le Terminal. Un deuxième double-clic pendant que Lisière fonctionne rouvre l’atelier.

[Ouvrir Lisière sur le Mac](http://127.0.0.1:8765)

## Studio 2D/3D

Le [studio de confection](http://127.0.0.1:8765/#studio) relie le patron en centimètres à son essayage sur le mannequin. Le menu **Lisière → Nouveau projet** propose une chemise à poignets, une veste zippée, un tee-shirt à manches courtes, un débardeur, une jupe évasée, une page blanche ou les pièces d’un modèle du catalogue. Vous pouvez aussi ouvrir une sauvegarde Lisière ou importer des contours DXF.

1. **Mannequin** permet de choisir le corps et ses mensurations. Lors de la création d’un vêtement d’étude, les mesures déterminent son patron de départ. Sur un dessin existant, changer de mannequin permet d’essayer la même coupe sur un autre corps.
2. **Patron** regroupe les outils d’esquisse dans le ruban **Créer**, **Modifier** et **Contraintes**. Cliquez sur une icône pour lancer une commande ou sur le nom du groupe pour choisir une variante. Les options et la consigne s’affichent à côté du ruban ou juste dessous. Les tracés internes, les crans et les marges se retrouvent sur le patron imprimé. Le menu de pièce permet de déplier un gabarit au pli ou de développer une paire avant de la coudre.
3. **Coutures** relie deux bords sélectionnés sur la feuille. Choisissez une couture dans le panneau de gauche pour retrouver ses deux bords, comparer leurs longueurs et régler le sens d’assemblage.
4. **Arrangement** positionne chaque panneau autour du mannequin. Choisissez sa zone et sa face, puis ajustez ses décalages au pointeur ou en centimètres. Les traits de liaison montrent comment les coutures vont se fermer.
5. **Essayage** simule le tissu sous l’effet de la pesanteur, des coutures et du contact avec le corps. Vous pouvez tirer le tissu pendant le calcul, le mettre en pause, afficher son maillage ou mesurer son allongement local. Le nuancier applique couleurs et motifs à une pièce ou à l’ensemble. Le carnet garde une version du patron avec les observations de retouche.
6. **Coupe et export** rassemble le plan de coupe, le métrage et le PDF A4 à imprimer à 100 %. Le format OBJ exporte les panneaux dans leur pose courante en centimètres. La sauvegarde JSON conserve le projet modifiable avec ses pièces, son assemblage et ses réglages. La vue d’essayage peut aussi être photographiée en PNG.

Le bandeau du studio regroupe le menu du projet, le choix de l’étape, les vues et la simulation. À gauche, **Objets du projet** rassemble **Pièces**, **Coutures**, **Finitions** et **Tissus**. Le **+** du groupe Pièces commence une nouvelle esquisse. Sélectionnez une pièce pour la modifier, la renommer ou la supprimer. **Historique des modifications**, au pied du panneau, permet de revenir à un état de la session et de rétablir les modifications suivantes. Sur petit écran, le bouton **Panneau du projet** ouvre le panneau latéral.

Dans **Créer**, choisissez la construction du rectangle (deux coins, centre ou trois points), du cercle (rayon, diamètre ou trois points) ou de l’arc (trois points ou centre). L’ellipse se construit par ses axes, la rainure par ses deux centres et sa largeur. Le polygone peut être inscrit ou circonscrit. **Saisie précise** permet d’entrer les dimensions en centimètres pendant le tracé. Pour placer un rond sur le tissu, utilisez **Cercle → Cercle interne coté**.

**Ligne** enchaîne les segments. Après le premier point, vous pouvez entrer une longueur et un angle ou maintenir **Maj** pour suivre une direction par pas de 45°. **Échap**, **Entrée** ou **Nouveau départ** termine le trait actif. Cliquez ensuite sur un sommet existant ou ailleurs sur la feuille pour commencer le trait suivant dans la même pièce. Vous pouvez faire le tour d’une pièce en plusieurs tracés et les raccorder dans des sens différents. Un clic sur le point de départ boucle le tracé. Un contour fermé en plusieurs tracés peut aussi être validé depuis le panneau de la pièce. **Valider la pièce** assemble le contour et ses lignes intérieures et rend la pièce disponible pour la coupe. Le dessin précédent reste modifiable si les tracés ne forment pas encore un contour utilisable. Pour dessiner une emmanchure à travers plusieurs points, choisissez **Spline → Spline par points** puis terminez avec **Entrée**. Pour contrôler chaque tangente, choisissez **Spline → Bézier à deux poignées**. Les lignes centrales, les projections, les points de construction et les textes restent sur la table de dessin. Les repères à imprimer se dessinent avec **Tracé interne**.

**Modifier** propose le congé et le chanfrein sur un sommet, le décalage d’un tracé ou d’un contour et la division d’un bord. Avec **Ajuster**, cliquez sur la portion d’un trait droit ouvert ou interne à retirer entre deux intersections ou au-delà d’une intersection. **Créer → Réseau rectangulaire** ou **Réseau circulaire** répète une pièce ou un tracé, avec contrôle du nombre d’occurrences, du pas ou de l’angle. Le plan affiche un aperçu avant l’application.

Dans **Contraintes**, cliquez sur le segment à rendre horizontal ou vertical. Pour le parallélisme ou la perpendicularité, choisissez le segment de référence puis le segment à orienter dans la même pièce. **Tangence** raccorde une Bézier à un segment droit adjacent. **Fixer / libérer** ancre un point et **Coïncidence** attache une extrémité de tracé interne à un autre point. Les symboles sur la feuille permettent de libérer les relations. Dans **Patron**, un trait libre est bleu, un trait contraint est graphite et un trait fixé est vert. La sélection indique aussi cet état en toutes lettres. Les raccourcis **L** (ligne), **R** (rectangle), **C** (cercle), **A** (arc), **S** (spline), **B** (Bézier) et **D** (cote) lancent une commande. Pendant le dessin, **Échap** prépare un nouveau départ et **Quitter** revient à la sélection.

Avec **Sélectionner**, cliquez dans une pièce pour agir sur toute sa forme, ou sur un trait pour agir sur ce trait. **Copier**, **Coller** et **Dupliquer** acceptent les raccourcis ⌘/Ctrl+C, V et D. Maj+clic ou **Sélection multiple** permet de copier plusieurs pièces avec les coutures qui les relient. Le bouton **Coller à des coordonnées** place le centre de la copie en centimètres. Pour les pièces, ces coordonnées se lisent sur la feuille. Pour un tracé interne, elles se lisent dans la pièce de destination.

Pour redimensionner une pièce à la souris, tirez un coin de son cadre. Le coin opposé reste fixe et **Maj** conserve les proportions. **Transformer** permet aussi de saisir une largeur ou une hauteur en centimètres. Décochez **Conserver les proportions** pour les régler séparément. Dans **Symétrie**, choisissez un axe vertical ou horizontal et sa position dans la pièce. **Conserver l’original** crée une copie en miroir. L’aimantation de la feuille propose un pas de 1 mm, 5 mm ou 1 cm. Maintenez **Alt** pour placer librement un point.

Les boutons **Plan seul**, **Les deux** et **Mannequin seul** règlent l’espace de travail. En vue partagée, faites glisser la séparation. Un double-clic la recentre. La disposition est mémorisée pour chaque étape dans le navigateur.

**Cotes** affiche sur la feuille la largeur et la hauteur de la sélection. Pour vérifier une emmanchure, sélectionnez son bord et lisez sa longueur développée. **Mesurer** permet aussi de prendre une distance entre deux points. Pour refléter uniquement un tracé, sélectionnez le bord ou la ligne interne puis **Symétrie de tracé**. Prenez un bord droit comme axe ou placez deux points sur la feuille. **Copie indépendante** laisse le tracé d’origine en place.

Dans **Patron** ou **Arrangement**, affichez la silhouette sur le plan, choisissez **Devant** ou **Dos** dans ses options et faites glisser une pièce fermée dessus. Le mannequin reprend le placement à l’endroit du dépôt, y compris en **Plan seul**. **Cadrer silhouette et pièces** permet de voir aussi les bras et les jambes. **Annuler** restaure en même temps la position sur la feuille et celle sur le corps.

Dans **Arrangement**, utilisez **Déplacer** pour faire glisser la pièce autour du corps, **Pivoter** pour l’orienter et **Poser sur le corps** pour centrer la pièce sélectionnée à l’endroit touché. Les mêmes réglages sont accessibles en centimètres et en degrés sous le mannequin.

Dans **Patron**, sélectionnez la pièce ou le bord à équiper. **Col** et **Zip** se trouvent au-dessus du plan 2D. Si le bord porte déjà la finition choisie, son montage s’ouvre pour modification. Pour le déplacer, cliquez sur le nouveau bord. Utilisez **Enchaîner** ou **Maj + clic** pour prolonger une sélection sur un bord voisin. **Retour arrière** annule la dernière sélection et **Échap** ferme le montage sans enregistrer.

- **Col** propose une encolure en suivant les coutures d’épaule. Les couleurs et les longueurs identifient le devant, le dos et, si nécessaire, le second demi-devant. Rectifiez les bords sur le plan ou dans **Pièces et bords**. **Bord seul** limite la pose à la pièce support. Après avoir choisi la forme dans **Réglages**, utilisez **Gabarits** pour retoucher le pied ou le tombant.
- **Zip** permet de sélectionner un bord sur chacun des deux pans. Pour partir d’un devant entier, choisissez **Créer une ouverture zippée**, placez l’axe et prévisualisez les deux pans. **Créer les pans et le zip** valide l’ensemble en une seule modification. Pour réutiliser une couture existante, choisissez les deux bords entiers qu’elle relie et cochez **Remplacer la couture par ce zip**.
- Pour un zip court, sélectionnez **Deux points** et cliquez sur le départ puis sur la fin de chaque ruban. Le point bleu repère la longueur du premier ruban. En mode **Bord**, faites glisser les poignées ou réglez le départ et la longueur en centimètres. **Égaliser** raccourcit le ruban le plus long. Si la longueur restante est compatible des deux côtés, **Coudre sous le zip** ferme le bas des pans et impose un arrêt fixe.

Dans **Patron** ou **Coutures**, **Ajouter une finition** ouvre la pièce support. Choisissez un bord pour un ourlet, un poignet ou un col, ou placez une poche, des boutons, des boutonnières ou une braguette sur la pièce. Pour relier deux pans, choisissez la **Pièce en regard** et placez le second côté. Vous pouvez boutonner ou ouvrir la fermeture pendant l’essayage. **Doublure** génère sa coupe et son métrage dans sa propre matière. Le rentré de l’ourlet extérieur reste sur le tissu extérieur. **Doublure seule** permet d’inspecter les panneaux doublés sur le mannequin.

Pour essayer une **Veste zippée**, créez ce modèle dans **Lisière → Nouveau projet**, puis cliquez sur **Simuler**. Dans **Objets du projet → Finitions**, double-cliquez sur **Fermeture devant**. Faites glisser la tirette sur le mannequin ou réglez le pourcentage de fermeture. Les repères suivent le curseur sur les deux pans du patron. Pour examiner les détails, passez de **Zip entier** à **Curseur** ou **Base du zip**. À 0 %, les deux pans se détachent si la base est séparable. Les braguettes et les fermetures invisibles gardent un arrêt fixe.

Pour essayer les finitions, créez une **Chemise à poignets** et cliquez sur **Simuler**. Dans **Objets du projet → Finitions**, double-cliquez sur le col, le poignet ou la rangée de boutons. L’essayage se met en pause et la caméra cadre le détail. **Isoler** affiche la finition seule. **Tout afficher** rétablit la vue précédente. Après une retouche, cliquez sur **Enregistrer la finition** puis sur **Reprendre** pour laisser le tissu se stabiliser.

- Pour le col, réglez la hauteur du pied et, selon la forme, le tombant, son angle et l’écartement des pointes. Les pièces de coupe suivent le montage. Le col Mao conserve uniquement le pied.
- Pour les poignets, choisissez une bande droite, un bord-côte ou une bande boutonnée. **Appliquer aussi à l’autre manche** apparaît lorsque le montage et les longueurs des deux manches correspondent. Le patron du poignet indique le pli, les crans et, selon le modèle, le bouton et sa boutonnière.
- Pour les boutons, choisissez la matière, le diamètre, l’épaisseur, les trous et le fil. La vue de détail permet de contrôler un bouton ou la rangée entière.
- Pour les ourlets, choisissez un rentré simple, un double rentré ou un revers. Le patron tient compte du tissu replié. Réglez les surpiqûres et leur longueur de point en millimètres.

Pour effacer un élément, choisissez **Sélectionner** puis touchez le tracé, le sommet, le cran ou l’intérieur de la pièce. Le bouton sous la feuille nomme l’élément à supprimer. Sur la feuille, **Suppr** ou **Retour arrière** effectue la même action. Supprimer un bord de contour fermé rouvre le tracé et retire les coutures de cette pièce. **Annuler** restaure le dessin et les coutures.

Le **Guide des finitions**, accessible dans **Patron** et **Coutures**, décrit la construction 2D et le montage 3D des finitions et de la doublure dans CLO. Chaque fiche ouvre un exemple à plat du catalogue Lisière, dont la poche dos et le parement de braguette du jean, la patte de boutonnières et le tombant de col.

Le tee-shirt compte quatre pièces et dix coutures. La jupe a deux pans et une ceinture renforcée. Les modèles du catalogue fournissent leurs gabarits et leurs repères et demandent un montage dans le studio. L’import DXF lit les polylignes 2D fermées de l’espace objet en texte ASCII. Choisissez le calque des lignes de couture et l’unité du dessin. Les pièces peuvent ensuite être retouchées et cousues comme un tracé de l’atelier.

## Héberger l’atelier sur Linux

Le serveur héberge les projets et calcule les patrons. Les ordinateurs et iPad du foyer s’y connectent avec leur navigateur. Installez Docker Engine et le plugin Docker Compose, puis récupérez le dépôt avec un compte GitHub qui y a accès.

```sh
git clone https://github.com/polo2169/couture.git
cd couture
```

Pour permettre l’accès par le réseau du foyer, créez un fichier `.env` à côté de `compose.yaml`. Attribuez à `LISIERE_BIND` l’adresse privée de l’interface réseau du serveur. Voici un exemple à adapter.

```dotenv
LISIERE_BIND=192.168.1.20
LISIERE_PORT=8765
```

Lancez ensuite le service et vérifiez son état.

```sh
docker compose up -d --build --wait
docker compose ps
```

Avec les valeurs de l’exemple, ouvrez `http://192.168.1.20:8765/#studio/patron`. L’écoute par défaut se limite à `127.0.0.1`. Les appareils ayant accès à l’atelier partagent les projets et les profils. Le volume Docker `lisiere_donnees` conserve la base SQLite et les PDF à travers les mises à jour. L’image comprend Blender pour le drapé de la jupe. Pour une installation plus légère, ajoutez `LISIERE_BLENDER=0` dans `.env` avant la construction.

Pour appliquer une nouvelle version depuis la branche `main`, lancez `git pull --ff-only` puis `docker compose up -d --build --wait`.

### Adresse publique de l’atelier partagé

Le déploiement sur le serveur du foyer publie le même atelier à [couture.rudder-aero.com](https://couture.rudder-aero.com). Les visiteurs peuvent y consulter, modifier et supprimer les projets et les fiches de mensurations. Utilisez des mesures que vous souhaitez partager.

Le tunnel Cloudflare nommé `lisiere-couture` rejoint le service `atelier` sur le réseau Docker. Le fichier `deploy/cloudflared.yml` associe le sous-domaine à ce service. Sur le serveur, `.env` définit `COMPOSE_FILE=compose.yaml:compose.public.yaml`, `LISIERE_TUNNEL_ID` et `LISIERE_TUNNEL_CREDENTIALS` (chemin absolu du fichier privé du tunnel). `LISIERE_TUNNEL_UID` et `LISIERE_TUNNEL_GID` correspondent au propriétaire de ce fichier. Docker Compose redémarre le connecteur avec le serveur. Pour suspendre l’accès Internet en gardant l’atelier sur le Wi-Fi, lancez `docker compose stop tunnel`. Pour le rétablir, lancez `docker compose up -d tunnel`.

## Catalogue et projets enregistrés

**Mes projets** ouvre les patrons enregistrés dans le studio. Ouvrir un patron de la première version prépare une copie éditable de ses pièces aux mensurations enregistrées. **Enregistrer** ajoute cette copie aux projets. La fiche d’origine garde ses PDF dans **PDF validés**. Une fois la copie enregistrée, les modifications suivantes portent sur elle.

Dans **Patrons**, choisissez un modèle et un mannequin de référence pour obtenir ses gabarits. Les modèles de gilet et de veste utilisent les tracés Wahid et Jaeger de FreeSewing. La collection de patrons publiés présente aussi des spécimens à mensurations fixes avec les références de leurs auteurs. [Wahid](https://freesewing.eu/designs/wahid/) · [Jaeger](https://freesewing.eu/designs/jaeger/)

Les mannequins femme, homme et enfant s’ajustent aux mensurations du projet. Les bases anatomiques proviennent des modèles CC0 de Blender Studio. [Human Base Meshes](https://www.blender.org/download/demo-files/#assets)

Dans **Coupe et export**, choisissez le tissu pour consulter son placement et son métrage. Imprimez la page du carré témoin du PDF A4 à **100 %** ou **taille réelle**. Vérifiez ses 10 cm dans les deux sens avant de lancer les pages de gabarits.

## Données et réglages de lancement

Les projets résident dans `.atelier-data/projets.sqlite`. Pour sauvegarder la bibliothèque, arrêtez Lisière et copiez le dossier `.atelier-data`. Pour la restaurer, replacez votre copie dans le dossier du projet pendant que le serveur est arrêté.

Lorsque vous validez une version pour l’export, Lisière conserve ses mensurations, ses réglages et le PDF correspondant dans la même base. Vous pouvez télécharger le même dossier après de nouvelles retouches. Si une mise à jour du tracé change le patron, valider à nouveau enregistre une nouvelle édition et conserve le PDF précédent. La suppression d’un projet efface aussi ses dossiers validés.

Les commandes suivantes se lancent depuis le dossier contenant le lanceur. Pour réserver l’accès au Mac, utilisez le premier exemple. Pour choisir un autre port, utilisez le second.

```sh
LISIERE_LAN=0 "./Lancer Lisière.command"
LISIERE_PORT=8770 "./Lancer Lisière.command"
```

Le lanceur accepte aussi `LISIERE_OPEN=0` pour garder le navigateur fermé et `LISIERE_DATA` pour choisir le dossier de stockage. `ATELIER_BLENDER` accepte le chemin complet vers le binaire Blender.

## Développement

L’interface utilise React, Three.js et Vite. L’API Python s’appuie sur FastAPI et SQLite. Le patron de jupe et le placement sont dans `atelier/pattern.py`, les patrons de chemise et de pantalon dans `atelier/garments.py`, et la construction des ouvertures dans `atelier/fastenings.py`. Les tracés sont calculés en centimètres. ReportLab produit le PDF et Blender calcule le drapé en tâche de fond. Le navigateur ajuste les maillages des mannequins aux mesures de chaque projet.

Après le premier lancement, démarrez le serveur avec le lanceur puis exécutez `npm run dev` dans un autre terminal pour travailler sur l’interface. Vite redirige les appels API vers le port 8765. Le lanceur reconstruit l’interface de distribution au prochain démarrage si ses sources ont changé.

```sh
.venv/bin/python -m unittest discover -s tests -v
ATELIER_TEST_BLENDER=1 .venv/bin/python -m unittest discover -s tests -p test_drape.py -v
```

Le second test lance Blender en arrière-plan sur les trois profils. Il a été vérifié avec Blender 4.4.3 sur le Mac M1 Pro.
