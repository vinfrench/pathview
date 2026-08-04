# Inventaire des modifications du fork PathView

Ce document recense, à un niveau fonctionnel, les différences importantes entre
le projet PathView officiel et ce fork. Son objectif est de permettre :

- de comprendre rapidement ce qui a été ajouté ou modifié ;
- de retrouver les zones concernées dans le code ;
- de réappliquer les évolutions si PathView change fortement ;
- de distinguer les fonctions réellement opérationnelles des simples amorces.

Pour les détails d’implémentation, consulter
`docs/fieldbus-animation-communication-handover.fr.md`.

Pour les travaux en suspens, les orientations futures et les opportunités,
consulter `docs/feuille-de-route-pathanim.fr.md`.

## Référence de départ

| Élément | Valeur |
|---|---|
| Projet amont | `https://github.com/pathsim/pathview.git` |
| Fork | `https://github.com/vinfrench/pathview.git` |
| Version PathView de départ | `0.16.1` |
| Commit amont de départ | `780a467` |
| Branche de partage | `main` |
| Commit du premier prototype | `ed479f1` |

## Liste des modifications

### MOD-001 — Commandes d’animation dans l’éditeur

**État : fonctionnel**

Ajout d’un groupe `ANIMATION` en haut de la barre latérale gauche, séparé des
commandes PathSim :

- démarrage de l’animation ;
- mise en pause et reprise ;
- arrêt avec remise à zéro.

La présentation a été ajustée pour aligner ces commandes sur les boutons
PathView existants tout en identifiant clairement leur appartenance au fork.

**Zone principale :** page de l’éditeur.

### MOD-002 — Horloge pseudo-temps-réel du navigateur

**État : fonctionnel**

Ajout d’une horloge indépendante du temps de simulation PathSim. Elle est
cadencée par le navigateur, avec une période nominale de 100 ms.

Le temps écoulé est affiché dans la barre supérieure au format
`hh:mm:ss:S`, où `S` représente le dixième de seconde.

Cette horloge est destinée à cadencer les animations, les jauges et certains
échanges avec le matériel. Elle ne fournit aucune garantie temps réel.

**Zones principales :** PathAnim Browser Host, PathAnim Adapter et page de
l’éditeur.

### MOD-003 — Nouveaux outils dans la barre supérieure

**État : partiellement fonctionnel**

À droite du bouton d’affichage du code Python, ajout de :

- `Device catalogue` : bouton présent, catalogue non encore implémenté ;
- `Communication Manager` : ouvre la gestion des périphériques ;
- affichage de l’horloge d’animation.

Des icônes spécifiques et des états de couleur ont été ajoutés.

**Zones principales :** page de l’éditeur et registre d’icônes.

### MOD-004 — Sources d’animation

**État : fonctionnel comme prototype**

Ajout d’une catégorie `Animation Sources` contenant :

- Constant Source Animation ;
- Sinusoidal Source Animation ;
- Step Source Animation ;
- Square Wave Animation ;
- Triangle Wave Animation ;
- Ramp Source Animation.

Ces blocs utilisent le temps du navigateur et non le solveur PathSim. Une
partie de leur description graphique est dérivée des blocs PathSim existants,
mais leur comportement est exécuté en TypeScript.

**Zones principales :** définition des nœuds Animation et PathAnim Core.

### MOD-005 — Toolbox Fieldbus initiale

**État : preuve de concept**

Ajout d’une catégorie `Fieldbus` et d’un bloc `Register Monitor`.

Le moniteur permet d’afficher une valeur numérique reçue depuis un bloc
Animation ou Communication. Il ne représente pas encore une véritable map
mémoire Modbus et ne décode pas encore les registres, champs de bits ou
énumérations d’un JSON appareil.

**Zones principales :** définition des nœuds Fieldbus et composant d’affichage
Fieldbus.

### MOD-006 — Toolbox Communication

**État : fonctionnel comme prototype**

Ajout d’une catégorie `Communication` contenant :

- `Serial Device`, fondé sur WebSerial ;
- `USB HID Device`, fondé sur WebHID.

Les paramètres du bloc décrivent la configuration ou les filtres du
périphérique. La sélection effective est déclenchée par une action utilisateur
depuis le gestionnaire de communication, conformément aux règles des
navigateurs.

Une connexion matérielle reste ouverte pendant Pause ou Stop. Run Animation
active le traitement des données.

**Zones principales :** définition des nœuds Communication, PathAnim Browser
Host, dialogue et affichage d’état des blocs.

### MOD-007 — Gestionnaire graphique des communications

**État : fonctionnel comme prototype**

Ajout d’une fenêtre qui :

- recense les blocs Serial et USB HID du graphe ;
- ouvre le sélecteur natif du navigateur ;
- connecte et déconnecte les appareils ;
- affiche l’état de la session et les compteurs RX/TX ;
- donne accès aux paramètres du bloc.

Le prototype WebHID a été validé avec un appareil physique
`Vtronick USB HID`.

**Zone principale :** dialogue Communication Manager.

### MOD-008 — Domaines d’exécution des blocs

**État : fonctionnel**

Le modèle de nœud PathView a été étendu avec quatre domaines :

- `pathsim` ;
- `animation` ;
- `communication` ;
- `fieldbus`.

Les trois domaines navigateur peuvent être reliés entre eux. Les connexions
directes entre PathSim et les domaines navigateur sont actuellement interdites,
car leurs horloges et leurs modèles d’exécution sont différents.

Cette règle devra être conservée ou remplacée par un bloc passerelle explicite.

**Zones principales :** types de nœuds, création des nœuds et gestion des
connexions.

### MOD-009 — Protection de l’exécution PathSim/Pyodide

**État : fonctionnel**

Les blocs Animation, Communication et Fieldbus sont exclus :

- de la génération du code Python ;
- de la validation PathSim ;
- des mutations à chaud envoyées à Pyodide.

Cette modification permet de conserver le fonctionnement normal de PathSim
dans un graphe contenant aussi des blocs navigateur.

**Zones principales :** adaptateur PathSim/Pyodide et file de mutations.

### MOD-010 — Séparation architecturale PathAnim

**État : refactorisation en cours, vérification statique réussie**

La logique ajoutée initialement dans plusieurs modules du prototype a été
regroupée sous une frontière `src/lib/pathanim` :

- `PathAnim Core` : logique métier et exécution du graphe navigateur ;
- `PathAnim Browser Host` : horloge et API WebHID/WebSerial ;
- `PathAnim Adapter` : adaptation entre PathView/Svelte et PathAnim ;
- un point d’entrée public unique.

Cette séparation vise à limiter l’impact sur PathView et à faciliter une future
extraction de PathAnim dans un paquet indépendant.

**Zone principale :** répertoire `src/lib/pathanim`.

### MOD-011 — Affichage spécialisé dans les blocs

**État : fonctionnel**

Le rendu générique des blocs PathView reconnaît maintenant :

- les blocs Communication, avec leur état de connexion et d’activité ;
- le Register Monitor, avec sa valeur et son format d’affichage.

**Zone principale :** composant de base des nœuds et composants d’affichage
spécialisés.

### MOD-012 — Correction du saut dans le sélecteur de blocs

**État : corrigé, à confirmer par un test manuel prolongé**

Correction d’un comportement provenant de la bibliothèque de blocs PathView :
après avoir fait défiler la liste, l’apparition ou la disparition de la fiche
d’aide au survol pouvait déplacer brutalement la liste.

Le panneau conserve désormais la même structure de mise en page avec ou sans
la colonne d’aide. La liste des blocs reste propriétaire de son défilement, ce
qui doit préserver sa position.

Cette correction concerne également le mécanisme commun utilisé par le panneau
des événements.

**Zone principale :** `src/lib/components/ResizablePanel.svelte`.

### MOD-013 — Documentation de passation

**État : présente**

Ajout d’une documentation technique en français couvrant :

- l’architecture ;
- les blocs ajoutés ;
- WebSerial et WebHID ;
- le périphérique HID de validation ;
- les limites du prototype ;
- les suites recommandées.

Le présent inventaire complète cette documentation avec une vue plus
fonctionnelle et orientée maintenance.

### MOD-014 — Import et visualisation d’une map mémoire JSON

**État : fonctionnel, validation manuelle finale à effectuer**

Ajout d’un bloc `Device Map` dans la catégorie `Fieldbus`. Un double-clic ouvre
une fenêtre spécialisée permettant :

- d’importer ou de remplacer un fichier JSON local ;
- de valider sa structure minimale et de signaler les erreurs ;
- de conserver une copie de la définition dans le projet PathView ;
- de regrouper automatiquement les variables par adresse Modbus ;
- de visualiser les registres sur 16 bits, les octets MSB/LSB et les bits nommés ;
- de distinguer lecture seule, lecture/écriture et bits réservés ;
- de basculer entre une représentation graphique et une table ;
- d’inspecter descriptions, types, unités, facteurs d’échelle et énumérations.

Le bloc affiche sur le canevas la marque, le modèle, le protocole et le nombre
de registres et variables importés. Le fichier d’origine n’est pas requis lors
de la réouverture du diagramme, car les données validées sont embarquées dans
les paramètres internes du bloc.

Cette première version visualise les mappings Modbus tenant dans un registre de
16 bits. La gestion graphique des variables multi-registres devra être ajoutée
ultérieurement.

**Zones principales :** modèle Fieldbus Device Map, dialogue de visualisation,
affichage du bloc, store de dialogue et page de l’éditeur.
### MOD-015 — Ports Fieldbus à la demande et état appareil PathAnim

**État : fonctionnel, validation interactive finale à effectuer**

Le visualisateur de `Device Map` permet désormais de sélectionner une variable
ou un bit nommé, puis de l’exposer explicitement sur le bloc :

- `Piloter` crée un port d’entrée, destiné par exemple à une source `Ramp Source Animation` ;
- `Observer` crée un port de sortie qui republie la valeur courante vers un moniteur ou un futur widget ;
- aucun port n’est créé par défaut, afin que les appareils comportant de nombreux registres restent lisibles ;
- les connexions sont conservées par identifiant stable lorsque la liste des ports évolue ;
- une connexion est supprimée seulement si le champ correspondant cesse d’être exposé.

Le cœur PathAnim possède maintenant un état numérique par variable d’appareil.
À chaque tick, les entrées `Piloter` modifient cet état et les sorties `Observer`
le republient. Pour un bit, une valeur d’entrée inférieure à `0,5` l’efface et
une valeur supérieure ou égale à `0,5` le positionne. La fenêtre affiche aussi
la valeur courante afin de vérifier immédiatement le fonctionnement.

Le bloc `Device Map` a été légèrement agrandi et volontairement épuré : il
’affiche que le nom complet de l’appareil, puis sa photo en dessous. Les
informations techniques restent dans le visualisateur afin d’éviter toute
redondance sur le canevas.
Les JSON de démonstration de l’iTrans 2 et du Schneider Electric PM5100 sont
stockés dans `static/devices`. L’iTrans 2 référence sa photo par une URL locale
dans `assets.image`, tandis que le PM5100 incorpore directement son PNG sous
forme de `data:image/png;base64` afin que le JSON soit autonome. Le modèle
accepte également `assets.thumbnail` ; ces propriétés prennent priorité sur
l’ancien repli spécifique à l’iTrans 2. Le PM5100 prépare aussi la future prise
en charge des valeurs occupant plusieurs registres (`float32` et `int64`), qui
ne sont pas encore décodées par la pile Modbus 16 bits actuelle.

**Décision à préserver :** le choix des ports est stocké dans les paramètres du
nœud (`_deviceMapExposures`) et fait partie du projet sauvegardé. Les ports ne
doivent pas être reconstruits à partir de toutes les variables du catalogue.

**Zones principales :** modèle Device Map, gestion des ports du graphe,
visualisateur, résumé du bloc et cœur PathAnim.
### MOD-016 — Bloc appareil portrait, adresse et topologie de bus

**État : fonctionnel, validation visuelle finale à effectuer**

Le bloc `Device Map` adopte un format portrait plus proche d’une fiche capteur.
Il présente uniquement le nom de l’appareil, sa photo puis son adresse. L’adresse
est modifiable directement sur le canevas et enregistrée dans le paramètre
`deviceAddress`. Pour le prototype Modbus, elle est limitée de 1 à 247.

Chaque appareil possède désormais une entrée et une sortie permanentes `BUS`,
distinctes des ports de variables créés avec `Piloter` et `Observer`. Une liaison
BUS ne peut être créée qu’entre une sortie BUS et une entrée BUS. Elle est
représentée sans flèche par un trait turquoise, épais et pointillé.

Lorsque `Run Animation` est actif, les pointillés se déplacent. Cette animation
signale actuellement que le runtime fonctionne ; elle ne prouve pas encore
qu’une trame protocolaire a été transmise. Une évolution ultérieure pourra la
cadencer à partir des événements réels WebSerial, WebHID ou d’un codec Modbus.

La ligne BUS possède maintenant une position verticale fixe près du haut des
blocs. Les ports `Piloter` et `Observer` sont distribués uniquement dans la zone
inférieure : leur ajout ne déplace donc plus le BUS. Le rendu des handles et le
routeur orthogonal partagent le même calcul, ce qui supprime les petits défauts
d’alignement aux extrémités. Les dimensions spécifiques des blocs appareil et
Serial sont désormais des multiples de 20 px ; le BUS est placé à 20 px du haut
et les ports de signaux utilisent des décalages fixes multiples de 10 px. Le
placement antérieur en pourcentage, susceptible de produire des coordonnées
fractionnaires hors grille, a été supprimé.

Le bloc `Serial Device` est standardisé comme extrémité du PC avec une unique
sortie `BUS`. Les ports `tx`, `rx`, `connected` et l’ancienne entrée BUS
symétrique ont été retirés du canevas ; les informations de réception et de
connexion restent visibles dans le gestionnaire de communication. Le bloc
adopte le même format compact 120 × 40 px que `USB HID Device`.

Les anciens blocs sauvegardés sont normalisés automatiquement à l’affichage.
Une connexion déjà placée sur la sortie BUS est préservée grâce à sa clé métier
stable ; les connexions devenues sans objet sur `tx`, `rx`, `connected` ou
l’ancienne entrée BUS sont supprimées.

**Zones principales :** bloc Device Map, types et gestion des ports/connexions,
convertisseur SvelteFlow, arête orthogonale et adaptateur PathAnim.
### MOD-017 — Correction du gel lors de l’ajout de `Serial Device`

**État : corrigé**

L’ajout d’un bloc `Serial Device` pouvait figer l’éditeur lorsque son panneau
d’information était déjà ouvert dans la bibliothèque. Deux causes concomitantes
ont été supprimées : le bloc ne reconstruit plus inutilement ses ports statiques
au premier montage lorsque leurs noms correspondent déjà, et la bibliothèque ne
redimensionne plus son panneau pendant qu’un glisser-déposer natif est actif.
Le panneau informatif est refermé à la fin du geste. La migration des anciens
blocs Serial auxquels il manque réellement les ports BUS reste assurée.

**Zones principales :** bloc graphique commun et bibliothèque de blocs.
### MOD-018 — Compensation de la bordure pour l’alignement du BUS

**État : corrigé**

Le port BUS à position verticale fixe était décalé d’un pixel par rapport à la
coordonnée du routeur orthogonal : le CSS mesurait ses 20 px depuis l’intérieur
de la bordure du bloc, tandis que le routeur les mesurait depuis son bord
extérieur. Le handle est maintenant placé à 19 px dans le conteneur, soit 20 px
depuis le bord extérieur après prise en compte de la bordure de 1 px. Le dernier
segment du BUS reste ainsi horizontal et aligné sur la grille.

**Zone principale :** utilitaire partagé de placement des ports.
### MOD-019 — Stabilisation du déplacement des blocs et des routes BUS

**État : corrigé, validation visuelle prolongée recommandée**

La synchronisation de secours qui enregistre les positions toutes les deux
secondes est désormais suspendue pendant qu’un bloc est tenu par la souris. Elle
ne peut donc plus réinjecter une position dans le graphe au milieu du geste et
perturber temporairement le point d’accroche géré par SvelteFlow.

La surveillance des nœuds masqués ne reconstruit plus toutes les arêtes à chaque
émission du store des nœuds. Elle compare maintenant uniquement l’ensemble des
identifiants visibles. Un changement de position conserve ainsi l’instance de
l’arête et sa route mise en cache. Pendant le déplacement, seules les liaisons
réellement raccordées aux blocs déplacés sont recalculées aux pas de la grille.

**Zones principales :** canevas SvelteFlow et synchroniseur `FlowUpdater`.
### MOD-020 — Esclaves virtuels Modbus RTU reliés aux Device Maps

**État : prototype fonctionnel, validé avec un maître physique**

Le bloc `Serial Device` propose désormais un mode `modbus_rtu_soft_slave`. Dans
ce mode, WebSerial reçoit les requêtes d’un véritable maître Modbus RTU et sert
les blocs `Device Map` appartenant au même BUS graphique.

La première pile prend en charge :

- le découpage arbitraire des paquets WebSerial et l’accumulation des octets ;
- le contrôle CRC16 Modbus ;
- FC03 et FC04 pour lire des registres ;
- FC06 et FC16 pour écrire les variables autorisées par le JSON ;
- les réponses d’exception pour fonction, adresse ou valeur non autorisée ;
- plusieurs appareils d’adresses différentes sur un même BUS ;
- la conversion des registres 16 bits, champs MSB/LSB, champs de bits, valeurs
  signées et facteurs d’échelle ;
- des compteurs de requêtes, réponses et erreurs CRC dans le gestionnaire de
  communication.

Les valeurs servies sont celles du store d’appareil PathAnim : une source
Animation raccordée à un port `Piloter` modifie donc la valeur lue par le maître,
et une écriture Modbus est visible par un port `Observer` au tick suivant.

Ce mode reste un outil de laboratoire. Le premier test de changement d’onglet a
confirmé que Chrome pouvait ralentir les ticks `setInterval` du thread principal
et figer temporairement la valeur servie. Cette limitation a conduit à
l’isolation décrite en MOD-022. Le mode navigateur reste sans garantie temps
réel ; la version professionnelle devra exécuter la pile et les scénarios dans
la carte intermédiaire déterministe.

**Zones principales :** codec `modbus-rtu`, PathAnim Core, Browser Host,
adaptateur PathView, définition Serial et Communication Manager.

### MOD-021 — Outil maître Modbus RTU de validation

**État : fonctionnel, validé sur liaison physique COM6/COM13**

Ajout d’un script Python indépendant permettant de tester le mode Soft Slave
sans dépendre d’un logiciel Modbus tiers :

- mode `read` : lecture répétée par FC03 d’un registre configurable ;
- mode `write` : écriture répétée par FC06 d’une valeur incrémentée ;
- port COM, paramètres série, adresse esclave, registre, cadence et nombre de
  transactions configurables ;
- calcul et contrôle du CRC16 Modbus ;
- contrôle de l’adresse, du code fonction et de l’écho FC06 ;
- affichage horodaté des trames TX/RX et des valeurs décimales/hexadécimales ;
- mode `--self-test` utilisable sans port série ni dépendance externe.

L’accès au port repose sur `pyserial`, installé séparément avec
`python -m pip install pyserial`. Le script est destiné au diagnostic et aux
essais de laboratoire, pas à l’exécution du produit PathAnim.

**Zone principale :** `scripts/modbus_rtu_test.py`.

### MOD-022 — Worker PathAnim pour le Soft Slave Modbus

**État : fonctionnel, validé physiquement en lecture/écriture et en arrière-plan**

Le mode `modbus_rtu_soft_slave` tente désormais d’ouvrir et de traiter le port
série dans un `DedicatedWorker`. La fenêtre principale conserve uniquement la
sélection du périphérique, imposée par l’autorisation utilisateur WebSerial.
Le Worker possède sa propre instance de PathAnim Core, le décodeur Modbus RTU,
la boucle de lecture/écriture et une horloge monotone synchronisée avec Run,
Pause et Stop.

Avant de traiter chaque requête du maître, le Worker évalue les sources
analytiques (rampe, sinus, créneau, etc.) à l’instant courant. La valeur servie
ne dépend donc plus d’un tick de rafraîchissement Svelte. Les écritures du maître
sont renvoyées vers le Core principal afin que les blocs Observer et Register
Monitor les affichent lorsque l’interface peut se rafraîchir.

Si WebSerial n’est pas exposé dans le Worker, le Browser Host reprend
l’implémentation historique sur le thread principal. Le gestionnaire de
communication affiche `Modbus RTU Soft Slave / Worker` lorsque l’isolation est
active. Le Worker réduit les interférences de l’interface et le gel observé lors
d’un changement d’onglet, sans fournir de garantie de délai Modbus ni de temps
réel dur.

La validation a couvert FC03/FC06, une source Ramp, le changement d’onglet,
ainsi que Pause, Reprise et Stop de l’animation.

**Zones principales :** `pathanim-worker`, protocole/client Worker, PathAnim
Core, Browser Host et adaptateur PathView.

### MOD-023 — Distinction visuelle des blocs PathAnim

**État : intégré au fork**

Les blocs des domaines `animation`, `fieldbus` et `communication` conservent le
fond standard des blocs PathView. Leur titre utilise le même accent vert que le
bouton `Run animation`, avec une teinte adaptée au thème pour garantir sa
lisibilité. Leur bordure continue emploie un gris légèrement teinté de ce vert,
plus discret que le titre. Les blocs PathSim conservent leur apparence
d’origine.

La photo du bloc `Device Map` est placée dans une zone média carrée blanche de
taille fixe (96 × 96 px), sans cadre ni ombre. `object-fit: contain` conserve
les proportions sans déformer ni recadrer l’image. Le catalogue d’appareils
doit fournir des visuels préparés sur fond blanc pour garantir un rendu
homogène.

**Zone principale :** composant de base des nœuds.

### MOD-024 — Stabilité des connexions lors du rechargement d’un Device Map

**État : corrigé et validé dans le fork**

Le rechargement d’un JSON déjà associé à un bloc `Device Map` conserve désormais
la géométrie de ses connexions, notamment le BUS. Les ports strictement
identiques ne sont plus recréés inutilement. Lorsqu’un changement réel de ports
se produit, PathView rafraîchit leurs points d’ancrage avant de recalculer les
fils.

La mise à jour des données d’un bloc préserve aussi les dimensions mesurées par
le moteur graphique. Le routeur ne retombe donc plus sur une taille générique
susceptible de produire un BUS déformé.

La création animée d’un bloc attend désormais la fin de l’effet `fly-in` avant
de mesurer définitivement ses ports. Auparavant, le facteur d’échelle
temporaire de l’animation pouvait être mémorisé par SvelteFlow : la pointe d’un
fil classique visait alors le coin supérieur du port au lieu de son centre. La
fin de l’animation déclenche maintenant la mesure des handles puis le recalcul
du routage.

**Zones principales :** synchronisation du canevas, routage et remplacement des
ports dynamiques.

### MOD-025 — Terminaux de communication épurés et symbole BUS

**État : intégré et validé dans le fork**

Les blocs de communication sont représentés comme les extrémités physiques du
PC plutôt que comme des blocs de traitement. `Serial Device` ne conserve que
son raccordement BUS. `USB HID Device` ne conserve que la sortie
`input report` ; les ports `output report` et `connected` ont été retirés du
graphe, leurs fonctions restant accessibles au gestionnaire de communication.

Le texte `BUS` n'est plus affiché à côté des ports. Tous les raccordements BUS
utilisent désormais un connecteur hexagonal horizontal à deux pointes, sans
modifier leur point d'ancrage ni le routage des fils. Les deux couches du
connecteur natif PathView sont remplacées, afin que son ancien pentagone ne
reste pas visible sous la forme BUS.

La résolution des images déclarées dans un Device Map accepte les images
embarquées en `data:` et ajoute automatiquement le chemin de base de
déploiement aux chemins relatifs du catalogue. L'image reste donc visible en
local, après rechargement du projet et lorsque PathView est publié dans un
sous-répertoire.

**Zones principales :** rendu des nœuds, résolution des médias Device Map.

### MOD-026 — Synchronisation des ports observables avec le Worker

**État : corrigé dans le fork**

L’ajout successif de plusieurs ports `Observer` ou `Piloter` sur un bloc
`Device Map` pouvait transmettre au runtime un descripteur conservant son proxy
réactif Svelte. Ce type d’objet n’étant pas transférable vers le Worker, celui-ci
continuait à utiliser une ancienne copie de la map mémoire. Un maître Modbus
pouvait alors recevoir l’exception `02 — Illegal Data Address` pour un registre
pourtant présent dans le JSON.

Les expositions de variables sont désormais normalisées en objets de données
simples avant de franchir la frontière entre PathView et PathAnim. La map
mémoire et ses ports dynamiques restent ainsi synchronisés avec le Soft Slave
Modbus, quel que soit le nombre de valeurs rendues observables ou pilotables.

**Zone principale :** normalisation des expositions du Device Map.

### MOD-027 — Processus de collaboration et suivi des chantiers

**État : intégré au fork**

Le dépôt contient désormais des consignes communes pour les contributeurs et
leurs agents de codage. Elles imposent la lecture de la documentation du projet,
le travail par branche et Pull Request, la réservation préalable des chantiers,
la préservation des modifications locales et la vérification proportionnée des
changements.

Un tableau partagé distingue les chantiers actifs, les prochains sujets
candidats, les dépendances et les zones à fort risque de conflit. Un fichier
`AGENTS.md` placé à la racine demande explicitement aux agents de lire ces règles
avant toute intervention.

**Zones principales :** `AGENTS.md`, `CONTRIBUTING.md` et tableau des chantiers.

## Fonctions envisagées mais non encore réalisées

Les éléments suivants font partie de la direction du projet mais ne doivent pas
être considérés comme déjà implémentés :

- chargement d’un catalogue JSON depuis un VPS ;
- sélecteur graphique de modèles d’appareils ;
- schéma de catalogue versionné et validation JSON complète ;
- représentation des variables Modbus occupant plusieurs registres ;
- pile Modbus étendue (bits/coils, diagnostics), codecs HART et autres protocoles ;
- envoi d’un JSON complet vers un appareil externe ;
- envoi et exécution de scénarios structurés ;
- acquisition et affichage des logs d’un appareil sniffeur ;
- jauges, voyants, chronogrammes et courbes PathAnim ;
- passerelle contrôlée entre PathSim et PathAnim ;
- chargement dynamique de plugins PathAnim.

## Ordre conseillé pour réappliquer les modifications

Si une nouvelle version de PathView rend un rebase difficile, réappliquer les
évolutions dans cet ordre :

1. extensions du modèle de nœud et domaines d’exécution ;
2. filtrage de la génération PathSim/Pyodide ;
3. répertoire autonome `pathanim` ;
4. définitions des blocs Animation, Communication et Fieldbus ;
5. affichages spécialisés dans les blocs ;
6. commandes Animation et outils de la barre supérieure ;
7. Communication Manager ;
8. correction du panneau de bibliothèque ;
9. tests manuels et validation Svelte/TypeScript.

## Zones de conflit probables avec une future version amont

| Zone | Risque | Raison |
|---|---:|---|
| Page de l’éditeur | élevé | ajout de boutons, états et dialogues |
| Composant de base des nœuds | moyen | affichages spécialisés |
| Registre et types de nœuds | moyen | nouveaux domaines et catégories |
| Génération PathSim/Pyodide | moyen | filtrage des blocs navigateur |
| Gestion des connexions | moyen | contrôle de compatibilité des domaines |
| Panneau redimensionnable | faible à moyen | correction du défilement |
| Répertoire `pathanim` | faible | fichiers propres au fork |

## Règle de maintenance de ce document

Pour toute nouvelle évolution du fork :

1. ajouter une entrée `MOD-xxx` ou mettre à jour l’entrée concernée ;
2. indiquer clairement son état : amorce, prototype, fonctionnel ou validé ;
3. décrire le résultat visible et la raison de la modification ;
4. citer seulement les principales zones de code ;
5. signaler toute incompatibilité ou décision à préserver lors d’un rebase ;
6. mettre à jour la référence Git lorsqu’un ensemble est commité.

Dernière mise à jour : 29 juillet 2026.
