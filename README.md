# Lisière — atelier de couture

Lisière permet d’ajuster des robes, jupes, chemises, pantalons, gilets et vestes sur un mannequin femme, homme ou enfant, puis d’imprimer le patron et le plan de coupe à la maison. Le Mac conserve les projets et effectue les calculs. Un PC ou un iPad du foyer accède au même atelier dans son navigateur.

## Démarrer sur le Mac

1. Installez Python 3.10 ou plus récent et une version LTS de Node.js avec npm. Pour le drapé physique, installez aussi Blender dans le dossier Applications. L’aperçu interactif et le patron fonctionnent indépendamment de Blender.
2. Double-cliquez sur **Lancer Lisière.command** dans le Finder. Le premier lancement télécharge les dépendances et prépare l’interface. Une fois l’installation terminée, les polices, les modèles et les calculs sont disponibles localement.
3. L’atelier s’ouvre sur le Mac. Pour l’utiliser sur l’iPad ou sur un autre ordinateur connecté au Wi-Fi du foyer, saisissez l’adresse **Sur le Wi-Fi** affichée dans le Terminal. Gardez le Mac éveillé. Les appareils qui accèdent à cette adresse partagent les projets et peuvent les modifier.
4. Pour arrêter le service, appuyez sur **Ctrl+C** dans le Terminal. Un deuxième double-clic pendant que Lisière fonctionne rouvre l’atelier.

[Ouvrir Lisière sur le Mac](http://127.0.0.1:8765)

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

Avec les valeurs de l’exemple, ouvrez `http://192.168.1.20:8765/#patrons`. L’écoute par défaut se limite à `127.0.0.1`. Les appareils ayant accès à l’atelier partagent les projets et les profils. Le volume Docker `lisiere_donnees` conserve la base SQLite et les PDF à travers les mises à jour. L’image comprend Blender pour le drapé de la jupe. Pour une installation plus légère, ajoutez `LISIERE_BLENDER=0` dans `.env` avant la construction.

Pour appliquer une nouvelle version depuis la branche `main`, lancez `git pull --ff-only` puis `docker compose up -d --build --wait`.

### Adresse publique de l’atelier partagé

Le déploiement sur le serveur du foyer publie le même atelier à [couture.rudder-aero.com](https://couture.rudder-aero.com). Les visiteurs peuvent y consulter, modifier et supprimer les projets et les fiches de mensurations. Utilisez des mesures que vous souhaitez partager.

Le tunnel Cloudflare nommé `lisiere-couture` rejoint le service `atelier` sur le réseau Docker. Le fichier `deploy/cloudflared.yml` associe le sous-domaine à ce service. Sur le serveur, `.env` définit `COMPOSE_FILE=compose.yaml:compose.public.yaml`, `LISIERE_TUNNEL_ID` et `LISIERE_TUNNEL_CREDENTIALS` (chemin absolu du fichier privé du tunnel). `LISIERE_TUNNEL_UID` et `LISIERE_TUNNEL_GID` correspondent au propriétaire de ce fichier. Docker Compose redémarre le connecteur avec le serveur. Pour suspendre l’accès Internet en gardant l’atelier sur le Wi-Fi, lancez `docker compose stop tunnel`. Pour le rétablir, lancez `docker compose up -d tunnel`.

## Essayer les vêtements

Ouvrez **Patrons** pour comparer quinze modèles sur mesure. Sélectionnez une fiche, tournez le mannequin puis ouvrez **Pièces à plat** pour examiner un col, une manche ou une jambe. La chemise à pans arrondis et la blouse à col officier ont chacune leur propre construction. Le pantalon large et le pantalon droit ont des largeurs de jambe différentes. [Bibliothèque sur le Mac](http://127.0.0.1:8765/#patrons)

Sélectionnez un mannequin de référence ou celui du projet actif dans la fiche, puis **Créer un projet avec ce mannequin** pour reprendre ses mensurations. Vous pouvez aussi choisir le modèle dans **Nouveau vêtement**. Complétez la poitrine, la carrure et le poignet pour une chemise à poignets, ou le montant et l’entrejambe pour un pantalon. Réglez ensuite la longueur et l’aisance.

Le jean cinq poches, le pantalon de costume et le chino sont des tracés Lisière. Sur le jean, comparez les entrées arrondies devant et l’empiècement dos. Sur le pantalon de costume, retrouvez le pli de taille et la ligne de repassage. Le chino présente un devant plat et des poches dos passepoilées. Les tutoriels Mood permettent de voir la construction photographiée du jean Calamint et la ceinture croisée du Basquiat. Mood envoie ses patrons gratuits par e-mail. [Calamint](https://blog.moodfabrics.com/the-calamint-jeans-free-sewing-pattern/) · [Basquiat](https://blog.moodfabrics.com/the-basquiat-trousers-free-menswear-sewing-pattern/)

Dans **Patrons → Robes**, la **Robe trapèze** a un devant d’une seule pièce. La **Robe à taille froncée** réunit un corsage et une jupe séparés. Ajustez la longueur depuis l’épaule, l’aisance et l’évasement du bas. Sur la robe froncée, le coefficient de fronces règle la largeur de tissu à ramener à la taille. Ces deux modèles sont sans manches, avec une fermeture invisible au milieu dos, une finition au biais et des poches plaquées en option. La **Robe à bretelles** propose deux bretelles en tissu réglables en largeur et en longueur, avec une doublure du haut. La **Robe bustier** comporte un corsage à découpes, une doublure, six baleines souples et une jupe évasée. Faites une toile pour régler la hauteur du décolleté et la tenue du bustier avant de couper le tissu définitif. Le dossier A4 indique les métrages, les repères de pose et l’ordre de montage du modèle choisi.

Les projets de gilet et de veste utilisent les moteurs de tracé Wahid et Jaeger de FreeSewing, sur les mensurations du projet. Réglez l’aisance de poitrine et le nombre de boutons. Pour la veste, choisissez également le nombre de fentes au dos. Dans le plan de coupe, changez de matière pour consulter le placement et le métrage du tissu principal, de la doublure et des renforts.

La collection **Patrons publiés** comprend les chemises Simon et Simone, le chino Charlie, le gilet Wahid et la veste Jaeger de Joost De Cock. Chaque fiche présente un spécimen à mensurations fixes, ses pièces et son tracé FreeSewing à l’échelle en SVG. [Simon](https://freesewing.eu/designs/simon/) · [Simone](https://freesewing.eu/designs/simone/) · [Charlie](https://freesewing.eu/designs/charlie/) · [Wahid](https://freesewing.eu/designs/wahid/) · [Jaeger](https://freesewing.eu/designs/jaeger/)

Dans **Fermetures → Boutons**, choisissez le devant, le dos ou un côté. **Placer sur le mannequin** permet de pointer le premier bouton. Vous pouvez aussi saisir sa hauteur et son décalage en centimètres. Réglez la direction, le sens, le nombre, l’espacement et le diamètre. Les boutons décoratifs génèrent des points de pose. Le boutonnage ouvrant ajoute les pattes, la ligne d’ouverture et les boutonnières. Dans **Braguette / zip**, choisissez la couture, la longueur et la pose visible ou invisible. Ces choix se retrouvent dans la liste de fournitures et le patron A4.

Pour la jupe, choisissez un mannequin et réglez la longueur. Activez la poche plaquée, puis comparez sa position sur la jupe avec ses repères sur le patron. Les finitions disponibles comprennent la ceinture, les passants, les plis, les boutons, la braguette et la fente dos. L’outil de découpe relie un point du milieu à un point du côté sur un panneau.

Dans **Mannequin → Toutes les mensurations**, complétez le buste, les épaules, les bras et les jambes. La fiche accompagne le mannequin lorsque vous créez un autre vêtement avec ses mesures. Pour une chemise, la pente d’épaule et la hauteur taille–aisselle modifient l’emmanchure et la tête de manche. Pour un pantalon, l’entrejambe au genou place le cran sur la couture intérieure et les tours de genou et de cheville règlent les largeurs. L’aisance dépend de la coupe choisie.

Dans **Tissus du patron**, choisissez une étoffe du nuancier ou utilisez **Photographier** sur iPad et **Importer une photo** sur ordinateur. Recadrez un carré et saisissez la largeur réelle de tissu qu’il représente. Le dessin se répète à cette échelle sur le mannequin et les pièces à plat. Les photos ajoutées au nuancier partagé sont accessibles aux visiteurs de l’atelier. Les sauvegardes JSON des projets avec photo incluent leur échantillon. Dans **Exporter le patron**, activez **Imprimer les couleurs et motifs sur les gabarits** pour retrouver les étoffes sous les traits de coupe.

Dans **Patron à plat**, choisissez la matière à examiner et cliquez sur une pièce. **Choisir le tissu** ouvre ses réglages. Quand un gabarit sert à l’extérieur et à la doublure, **Couche du gabarit** permet de choisir une étoffe pour chaque coupe. Vous pouvez aussi choisir **Doublure** dans **Tissus du patron → Appliquer le tissu à** pour habiller toute la doublure, puis personnaliser une pièce. Les affectations sont enregistrées dans le projet et suivent le patron quand on change les mensurations du mannequin.

Dans **Mannequin 3D**, **Voir la doublure** montre le montage intérieur des vestes, des gilets, des robes à bretelles et des robes bustier. Sur les pantalons, les sacs de poche se consultent dans le patron à plat. La notice identifie la matière à couper pour chaque pièce. Le plan de coupe regroupe les coupes d’une même étoffe et calcule son métrage.

Dans **Patron à plat** ou **Mannequin 3D**, activez **Retoucher par points**. Touchez une pièce, puis faites glisser le point ou saisissez un déplacement horizontal et vertical en centimètres. Le **Rayon d’influence** règle l’étendue de la retouche sur le patron. Vous pouvez passer d’une vue à l’autre pour examiner le résultat, puis choisir **Appliquer au patron** et ajouter un autre point. Un même gabarit commande toutes ses copies en miroir. Le plan de coupe et les pages A4 reprennent les nouveaux tracés. Ouvrez **Contrôle des coutures** sous la vue pour comparer les bords pris en charge après une retouche. Sur les chemises, vous pouvez prévisualiser puis accepter l’ajustement du pied de col et de la tête de manche. Le calcul tient compte de l’embu choisi et met à jour les crans du patron.

Sur un pantalon, sélectionnez **Jambe gauche** ou **Jambe droite** dans **Tissus du patron**. Les côtés correspondent à ceux de la personne qui porte le vêtement. Chaque choix habille le devant et le dos de la jambe. Les poches suivent leur jambe et peuvent aussi recevoir une étoffe commune dans **Poches**. Le patron identifie chaque côté et son tissu. Pour couper une jambe seule, posez le gabarit texte visible sur l’endroit du tissu.

Dans les réglages du vêtement, **Forme et position des poches** permet de choisir un fond arrondi, carré ou en pointe. Déplacez la paire sur le schéma ou saisissez largeur, hauteur et distances de pose. Le patron et sa notice utilisent ces cotes. Sur le chino et le pantalon de costume, choisir une forme plaquée remplace les deux passepoils du dos. Sur la veste, ces réglages concernent les poches basses et leur doublure.

Dans **Mes profils**, conservez des prises de mesures datées et appliquez-les à d’autres projets. La bibliothèque **Mes projets** permet aussi de sauvegarder et d’importer les réglages d’un projet en JSON. La copie du dossier de données inclut aussi les PDF validés et les fiches familiales.

Ouvrez **Notice de couture** dans le projet pour retrouver les numéros des pièces, les fournitures puis les étapes de montage de la variante choisie. **Télécharger la notice A4** permet de l’imprimer seule. La notice est aussi consultable sur la fiche d’un modèle de la bibliothèque avant de créer un projet. Les références FreeSewing renvoient à la notice de leur auteur. [Exemple de notice pour une jupe à deux plis et poches plaquées](public/exemples/notice-jupe-a-plis.pdf)

Renseignez la largeur utile du tissu et son mode de pliage pour obtenir le métrage du placement. **Exporter le patron** génère un PDF A4 avec son plan de coupe, sa notice et les gabarits à assembler. Imprimez d’abord la page du carré témoin à **100 %** ou **taille réelle**. Mesurez 10 cm dans les deux sens avant de lancer les autres pages. Pour un ancien projet, validez de nouveau le patron pour obtenir l’édition avec la notice détaillée. La version précédemment archivée reste téléchargeable.

Dans **Mannequin 3D**, le bouton **Mannequin seul** masque le vêtement pour examiner le corps de face, de profil ou de dos. Les trois profils présentent le corps entier, les bras relâchés. Choisissez **Poitrine**, **Taille** ou **Bassin** dans **Ruban** pour afficher le tour mesuré sur le corps en centimètres. Les champs laissés vides sont estimés à partir du profil. Les maillages anatomiques sont adaptés des modèles CC0 de Blender Studio et sont fournis avec l’atelier. [Human Base Meshes](https://www.blender.org/download/demo-files/#assets)

Pour la jupe, le calcul Blender assemble aussi les panneaux du patron autour d’un bassin paramétrique. Les accessoires sont représentés sur cette surface. Le tombé et le bien-aller sur une personne restent à vérifier avec une toile cousue.

## Dessiner, essayer et préparer la coupe

Dans l’atelier, **Dessiner à partir de ce patron** crée un nouveau projet aux mesures actuelles. La copie conserve les contours de coupe, le droit-fil, les repères et les couches de matière. Déplacez un sommet ou courbez un bord dans **Dessin à plat**. Pour tracer une première pièce à main levée, choisissez **Nouveau vêtement → Dessin libre**. Dans **Assemblage des pièces**, choisissez les bords à coudre et positionnez les gabarits sur le mannequin. Cette vue montre un exemplaire de chaque pièce.

Dans **Bibliothèque de pièces**, nommez et enregistrez un gabarit pour le reprendre dans un autre projet depuis le PC ou l’iPad. Un col repris de la bibliothèque garde ses dimensions d’origine. Vérifiez sa longueur sur la nouvelle encolure.

Dans le **Carnet d’essayage**, archivez le patron qui a servi à la toile. Touchez une pièce pour y noter une correction en centimètres. Après retouche, superposez le patron actuel à la toile archivée ou comparez deux toiles. Le bouton de réimpression produit les gabarits A4 concernés avec un carré de contrôle.

Sur une jupe, ouvrez **Mannequin 3D → Tombé du tissu**. Choisissez une matière, puis ajustez si besoin le grammage, l’extensibilité et la souplesse. **Comparer les tombés** calcule les deux étoffes sur le même patron de base et les affiche sous le même angle. Tournez le mannequin puis reprenez son angle pour examiner le dos. Ces réglages s’appliquent au tissu principal de la jupe et conservent les photos et couleurs du patron.

Dans le **Plan de coupe**, choisissez un tissu rayé, à carreaux ou photographié, puis réglez le rapport du motif. Sur une chemise avec poche plaquée, utilisez **Raccorder la poche au devant** ou désignez deux points sur le plan. Le métrage tient compte du déplacement nécessaire et les repères numérotés suivent les pièces dans le PDF. Pour un tissu plié, alignez les motifs des deux épaisseurs avant d’épingler les gabarits.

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
