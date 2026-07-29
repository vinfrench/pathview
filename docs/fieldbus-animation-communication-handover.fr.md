# Passation technique — extensions Animation, Communication et Fieldbus de PathView

> État du prototype au 26 juillet 2026  
> Dépôt de travail : `https://github.com/vinfrench/pathview.git`  
> Dépôt amont : `https://github.com/pathsim/pathview.git`  
> Branche de travail : `refactor/pathanim-architecture`
>
> Version PathView de départ : `0.16.1`
>
> Mise à jour architecture : le moteur navigateur est désormais isolé dans
> `src/lib/pathanim` selon le découpage Core / Browser Host / Adapter.

## 1. Objet du projet

Ce fork de PathView explore l'ajout d'un second moteur d'exécution, côté navigateur, destiné à des usages de banc de test et de terrain :

- animation pseudo-temps-réel d'une maquette ;
- communication avec des appareils physiques par WebSerial et WebHID ;
- représentation future de capteurs et appareils de terrain décrits par JSON ;
- visualisation et modification de registres, champs de bits et énumérations ;
- génération future de scénarios envoyés à un appareil capable d'émuler un capteur réel ;
- lecture future d'un appareil « sniffeur » et affichage de journaux de bus.

L'objectif du prototype n'est pas de transformer PathSim en simulateur temps réel. PathSim conserve son fonctionnement normal, fondé sur un temps de simulation numérique. Le nouveau runtime TypeScript utilise le temps du navigateur et cohabite avec PathSim sans partager son solveur.

## 2. Résultat actuellement obtenu

Le prototype permet actuellement de :

1. démarrer, mettre en pause, reprendre et arrêter une horloge d'animation ;
2. afficher son temps écoulé au format `hh:mm:ss:S`, avec `S` au dixième de seconde ;
3. produire des signaux côté navigateur : constante, sinus, échelon, carré, triangle et rampe ;
4. relier ces signaux aux blocs exécutés côté navigateur ;
5. ajouter un bloc `Register Monitor` affichant une valeur numérique ;
6. ajouter des blocs `Serial Device` et `USB HID Device` ;
7. sélectionner et ouvrir un périphérique physique avec WebSerial ou WebHID ;
8. conserver la connexion physique pendant que l'animation est en pause ;
9. lire des données pendant `Run Animation` et observer les compteurs RX/TX ;
10. transmettre une valeur numérique entre un bloc USB HID et un `Register Monitor`.

Un test réel WebHID a été effectué avec un appareil `Vtronick USB HID`. La sélection, l'ouverture et la réception fonctionnent depuis `http://localhost:5173`.

## 3. Architecture générale

### 3.1 Deux moteurs indépendants

Le graphe PathView contient désormais quatre domaines d'exécution :

| Domaine | Moteur | Rôle |
|---|---|---|
| `pathsim` | Python, PathSim, généralement dans Pyodide | Simulation numérique officielle |
| `animation` | TypeScript dans le thread navigateur | Sources pseudo-temps-réel |
| `communication` | TypeScript + WebSerial/WebHID | Entrées/sorties physiques |
| `fieldbus` | TypeScript dans le navigateur | Consommateurs et futurs modèles d'appareils |

Les domaines `animation`, `communication` et `fieldbus` sont considérés comme des domaines navigateur compatibles entre eux.

Le domaine `pathsim` est isolé des trois autres. Une liaison directe entre un bloc PathSim officiel et un bloc navigateur est actuellement refusée.

```mermaid
flowchart LR
    subgraph Python["Moteur PathSim / Pyodide"]
        P1["Blocs PathSim"]
        PS["Solveur PathSim"]
        P1 --> PS
    end

    subgraph Browser["Runtime navigateur pseudo-temps-réel"]
        Clock["Horloge 100 ms"]
        A["Animation Sources"]
        C["Communication\nWebSerial / WebHID"]
        F["Fieldbus\nRegister Monitor"]
        Clock --> A
        Clock --> C
        A --> F
        A --> C
        C --> F
    end

    Python ~~~ Browser
```

Il n'existe volontairement aucun échange de données entre les deux sous-graphes à ce stade.

### 3.2 Choix architectural

Les nouveaux blocs ne sont pas des classes Python PathSim. Ils sont enregistrés dans le registre graphique de PathView comme des types de nœuds natifs, puis évalués par du TypeScript.

Pour cinq sources d'animation, la définition graphique et les paramètres sont clonés depuis les définitions PathSim déjà extraites. Le comportement, en revanche, est réimplémenté en TypeScript :

- le clonage évite de recopier les noms de ports et paramètres ;
- le nouveau `type` distingue le bloc d'animation du bloc PathSim original ;
- `executionDomain: "animation"` empêche son export vers Python ;
- le runtime TypeScript calcule sa valeur à chaque tick.

`Ramp Source Animation` est entièrement défini dans le fork, car il n'est pas cloné depuis un bloc PathSim existant.

## 4. Horloge d'animation

### 4.1 Fichier

`src/lib/pathanim/pathanim-browser-host.ts`

### 4.2 État

```ts
type AnimationClockStatus = 'stopped' | 'running' | 'paused';

interface AnimationClockState {
    status: AnimationClockStatus;
    elapsedMs: number;
    tick: number;
}
```

### 4.3 Fonctionnement

- période nominale : `100 ms` ;
- cadence : `setInterval()` ;
- mesure du temps : `performance.now()` si disponible, sinon `Date.now()` ;
- `start()` démarre ou reprend sans réinitialiser le temps accumulé ;
- `pause()` mémorise le temps écoulé et arrête l'intervalle ;
- `stop()` arrête l'intervalle et remet le temps à zéro ;
- `tick` est incrémenté à chaque publication, y compris lors d'une pause ou d'un arrêt.

Le temps n'est donc pas calculé en ajoutant arbitrairement 100 ms à chaque tick. Il est recalculé à partir d'une horloge monotone, ce qui limite l'accumulation de dérive lorsque le callback est retardé.

Il s'agit malgré tout de pseudo-temps-réel :

- aucune garantie de latence ;
- aucune garantie d'une période exacte ;
- ralentissement possible si l'onglet passe en arrière-plan ;
- blocage possible par une tâche JavaScript longue ;
- aucune priorité temps réel du système d'exploitation.

### 4.4 Affichage et commandes

Dans `src/routes/editor/+page.svelte` :

- l'horloge est affichée dans la barre supérieure, à droite des nouveaux outils ;
- le format est `hh:mm:ss:S` ;
- un point coloré indique l'état ;
- les commandes Animation sont tout en haut de la barre gauche ;
- le bouton principal alterne entre Run, Pause et Resume ;
- le bouton Stop remet le compteur à zéro ;
- le groupe porte l'étiquette `ANIMATION` et un cadre vert discret.

Les commandes appellent simultanément :

```ts
communicationManager.start();
animationClock.start();
```

ou les équivalents `pause()` et `stop()`. L'horloge cadence donc aussi l'échantillonnage des valeurs de communication dans le graphe.

## 5. Runtime d'animation et propagation dans le graphe

### 5.1 Fichiers

- `src/lib/pathanim/pathanim-core.ts`
- `src/lib/pathanim/pathanim-adapter.ts`
- `src/lib/pathanim/index.ts`

### 5.2 Cycle d'un tick

À chaque publication de l'horloge :

1. tous les nœuds du graphe courant sont lus ;
2. les sources du domaine `animation` sont évaluées ;
3. l'état courant des blocs Communication est ajouté aux sorties ;
4. les connexions compatibles sont parcourues ;
5. les valeurs sont copiées dans une table d'entrées indexée par `nodeId:portIndex` ;
6. les entrées destinées aux blocs Communication sont transmises ;
7. un snapshot global est publié dans `animationValuesStore`.

Les sorties sont stockées ainsi :

```ts
Map<nodeId, readonly number[]>
```

Les entrées sont stockées ainsi :

```ts
Map<`${nodeId}:${portIndex}`, number>
```

Le prototype transporte donc uniquement des scalaires JavaScript de type `number`. Il ne transporte pas encore de trame, tableau d'octets, objet typé, chaîne, booléen distinct ou structure de registre.

### 5.3 Durée de vie

`startPathAnimRuntime()` est appelé dans le `onMount()` de la page éditeur. La fonction utilise un comptage de références et retourne une fonction de nettoyage. L'abonnement à l'horloge est supprimé lorsque le dernier utilisateur du runtime est démonté.

## 6. Toolbox `Animation Sources`

### 6.1 Fichier

`src/lib/nodes/animationSources.ts`

### 6.2 Blocs

| Type interne | Nom affiché | Origine graphique |
|---|---|---|
| `ConstantSourceAnimation` | Constant Source Animation | clone de `Constant` |
| `SinusoidalSourceAnimation` | Sinusoidal Source Animation | clone de `SinusoidalSource` |
| `StepSourceAnimation` | Step Source Animation | clone de `StepSource` |
| `SquareWaveAnimation` | Square Wave Animation | clone de `SquareWaveSource` |
| `TriangleWaveAnimation` | Triangle Wave Animation | clone de `TriangleWaveSource` |
| `RampSourceAnimation` | Ramp Source Animation | définition spécifique |

### 6.3 Formules actuelles

Avec `t = elapsedMs / 1000` :

#### Constante

```text
y(t) = value
```

#### Sinus

```text
y(t) = amplitude × sin(2π × frequency × t + phase)
```

#### Échelon

```text
y(t) = 0          si t < tau
y(t) = amplitude  si t ≥ tau
```

La version TypeScript actuelle ne gère qu'un échelon scalaire. Les tableaux d'amplitudes et de délais acceptés par la classe PathSim originale ne sont pas implémentés.

#### Carré

```text
y(t) = +amplitude  si sin(2π × frequency × t + phase) ≥ 0
y(t) = -amplitude  sinon
```

La sortie est bipolaire, entre `-amplitude` et `+amplitude`.

#### Triangle

```text
y(t) = (2 × amplitude / π)
       × asin(sin(2π × frequency × t + phase))
```

#### Rampe

```text
y(t) = initialValue
       + slope × max(0, t - startTime)
```

Paramètres :

| Paramètre | Défaut | Signification |
|---|---:|---|
| `slope` | `1` | variation par seconde |
| `initialValue` | `0` | valeur avant le départ |
| `startTime` | `0` | instant de départ en secondes |

### 6.4 Héritage réel et limites

Le mot « clone » est plus exact que « héritage » :

- il n'existe aucune instance de classe Python PathSim pour ces blocs ;
- la définition graphique du registre est copiée ;
- les tableaux de ports et paramètres sont copiés pour éviter les références partagées ;
- le comportement est un évaluateur TypeScript séparé ;
- les docstrings PathSim sont retirées pour ne pas laisser croire que le moteur Python est utilisé.

## 7. Toolbox `Fieldbus`

### 7.1 Fichiers

- `src/lib/nodes/fieldbus.ts`
- `src/lib/components/nodes/FieldbusValueDisplay.svelte`

### 7.2 Bloc actuellement disponible

`FieldbusRegisterMonitor`, affiché comme `Register Monitor`.

Entrée :

- `value` : scalaire numérique.

Paramètres :

| Paramètre | Défaut | Rôle actuel |
|---|---:|---|
| `registerName` | `demo_register` | nom logique, non encore exploité par le runtime |
| `address` | `0` | adresse, non encore exploitée par le runtime |
| `format` | `decimal` | affichage décimal, hexadécimal ou binaire |

Le composant lit l'entrée `nodeId:0` dans `animationValuesStore` et l'affiche directement dans le bloc. Sa couleur indique si le runtime est en marche ou en pause.

Ce bloc est volontairement indépendant de Modbus. Il constitue seulement une preuve qu'une valeur venant d'une source Animation ou Communication peut atteindre un consommateur Fieldbus.

### 7.3 Bloc `Device Map` et visualiseur JSON

Type interne : `FieldbusDeviceMap`, affiché comme `Device Map`.

Le bloc représente une instance d’appareil et sert à importer puis explorer sa
map mémoire. Un double-clic ouvre un dialogue spécialisé, distinct du dialogue
générique des propriétés.

L’import :

1. lit un fichier JSON local depuis un geste utilisateur ;
2. vérifie la présence des informations appareil, protocoles et variables ;
3. vérifie les identifiants uniques, adresses Modbus et positions de bits ;
4. stocke l’objet JSON validé dans le paramètre interne `_deviceMap` du nœud ;
5. stocke le nom du fichier dans `_deviceMapFileName`.

Ces données internes sont sérialisées avec le graphe `.pvm`. Le fichier JSON
externe n’est donc pas nécessaire pour rouvrir le diagramme. Le remplacement du
JSON produit une mutation enregistrée dans l’historique Undo/Redo.

Le visualiseur propose :

- une vue graphique par registre de 16 bits ;
- le placement automatique des champs MSB et LSB ;
- une cellule par bit pour les `bit_fields` ;
- l’identification des bits réservés ;
- une vue tabulaire ;
- un inspecteur pour le type, l’accès, le code fonction, l’unité, le facteur
  d’échelle et les énumérations ;
- la valeur courante détenue par PathAnim ;
- les commandes `Piloter` et `Observer` pour exposer uniquement les champs utiles.

Aucun port n’est créé par défaut. `Piloter` ajoute une entrée et `Observer` une
sortie pour la variable ou le bit nommé sélectionné. Cette liste est stockée dans
`_deviceMapExposures`. Le remplacement atomique des ports les identifie par le
champ métier, afin qu’une suppression ou un changement d’ordre ne déplace jamais
un câble vers un autre registre.

Le cœur PathAnim conserve un état numérique par variable. Une source Animation
reliée à une entrée `Piloter` modifie cet état à chaque tick ; une sortie
`Observer` republie la même valeur vers un moniteur ou un futur widget. Pour un
bit, le seuil logique est fixé à `0,5`.

Le bloc affiche une vignette. Les propriétés JSON facultatives `assets.image` et
`assets.thumbnail` sont prioritaires. Tant que le catalogue ne les fournit pas,
l’iTrans 2 utilise l’image locale temporaire
`static/devices/fixedgas-itrans2-1-large.png`.
Les URL `data:` restent autonomes dans le JSON ; les chemins relatifs au
catalogue sont résolus avec le chemin de base SvelteKit afin de fonctionner
aussi lorsque PathView est publié dans un sous-répertoire.
Le bloc est présenté au format portrait et affiche sous l’image une adresse
éditable (`deviceAddress`, actuellement 1 à 247 pour Modbus). Deux ports `BUS`
permanents permettent de représenter une chaîne d’appareils. Les connexions BUS
sont turquoise, épaisses, pointillées et sans flèche ; leurs pointillés défilent
pendant `Run Animation`. Cet effet indique seulement l’activité du runtime et
n’est pas encore asservi à la circulation de trames réelles.
Chaque port BUS est identifié sur le canevas par un petit connecteur horizontal
à deux pointes, à la place du libellé textuel `BUS`.

Les blocs `Device Map` et `Serial Device` utilisent des dimensions compatibles
avec la grille PathView de 10 px. Le placement vertical des ports n’est plus
calculé en pourcentage : le BUS est fixé à 20 px du haut et les ports de valeurs
sont espacés par décalages entiers de 10 px. Le même utilitaire calcule la
position CSS des handles et la coordonnée utilisée par le routeur orthogonal.

Fichiers principaux :

- `src/lib/fieldbus/deviceMap.ts` ;
- `src/lib/components/dialogs/DeviceMapDialog.svelte` ;
- `src/lib/components/nodes/DeviceMapSummary.svelte` ;
- `src/lib/stores/deviceMapDialog.ts` ;
- `src/lib/stores/graph/ports.ts` ;
- `src/lib/pathanim/pathanim-core.ts`.

Limite actuelle : la vue graphique suppose qu’une variable tient dans un
registre de 16 bits. Les champs multi-registres et les mappings autres que
Modbus sont conservés dans le JSON mais ne sont pas encore représentés. Le
runtime manipule pour l’instant des nombres bruts ; les contraintes de type,
l’échelle physique et les codecs protocolaires viendront ensuite.
## 8. Toolbox `Communication`

### 8.1 Fichiers

- `src/lib/nodes/communication.ts`
- `src/lib/pathanim/pathanim-browser-host.ts`
- `src/lib/components/dialogs/CommunicationManagerDialog.svelte`
- `src/lib/components/nodes/CommunicationStatusDisplay.svelte`

### 8.2 Bloc `Serial Device`

Type interne : `SerialDevice`.

Ports :

- sortie `BUS`.

La sortie BUS raccorde visuellement le transport WebSerial à la chaîne des
appareils. Elle est exclue des valeurs transmises au runtime. L'émission série
brute n'est plus pilotée par un port `tx` du graphe et devra passer par le
gestionnaire de communication ou une future action PathAnim. Les valeurs reçues
et l'état de connexion restent disponibles dans le gestionnaire de
communication, mais ne sont plus exposés comme sorties du graphe. Le bloc
possède le même format compact 120 × 40 px que `USB HID Device`.
Paramètres :

| Paramètre | Défaut |
|---|---:|
| `baudRate` | `115200` |
| `dataBits` | `8` |
| `stopBits` | `1` |
| `parity` | `none` |
| `flowControl` | `none` |
| `bufferSize` | `255` |
| `usbVendorId` | `0`, sans filtre |
| `usbProductId` | `0`, sans filtre produit |

Connexion :

1. appel de `navigator.serial.requestPort()` ;
2. ouverture avec les paramètres du bloc ;
3. acquisition d'un reader ;
4. boucle asynchrone sur `reader.read()`.

Réception actuelle :

- les données ne sont comptées que si `Run Animation` est actif ;
- `rxCount` augmente du nombre d'octets reçus ;
- `lastRx` prend le dernier octet du dernier paquet lu.

Émission actuelle :

- la valeur d'entrée est arrondie puis réduite à un octet avec `& 0xff` ;
- un seul octet est écrit ;
- une valeur identique à la précédente n'est pas réémise ;
- un verrou `pendingTx` évite deux écritures simultanées pour un même bloc.

### 8.3 Bloc `USB HID Device`

Type interne : `UsbHidDevice`.

Ports :

- sortie `input report`.

Les ports `output report` et `connected` sont retirés du graphe afin que le bloc
soit perçu comme l'extrémité USB du PC. L'émission HID et l'état de connexion
restent gérés par le Browser Host et le gestionnaire de communication.
`input report` demeure disponible pour raccorder les données HID reçues à un
bloc de traitement ou de visualisation.

Paramètres :

| Paramètre | Défaut | Utilisation |
|---|---:|---|
| `vendorId` | `0` | filtre WebHID facultatif |
| `productId` | `0` | filtre WebHID facultatif |
| `usagePage` | `0` | filtre WebHID facultatif |
| `usage` | `0` | filtre WebHID facultatif |
| `reportId` | `0` | identifiant utilisé pour l'émission |

Une valeur égale à zéro signifie « ne pas filtrer sur ce champ ».

Si tous les filtres sont nuls, le manager envoie :

```ts
navigator.hid.requestDevice({ filters: [] })
```

Il est important de ne pas envoyer `filters: [{}]` : certains navigateurs rejettent ce filtre vide avant d'ouvrir le sélecteur.

Connexion :

1. `navigator.hid.requestDevice()` doit être appelé depuis le clic utilisateur ;
2. le navigateur affiche son sélecteur natif ;
3. le premier appareil choisi est ouvert avec `device.open()` ;
4. un listener `inputreport` est enregistré.

Réception actuelle :

- les rapports ne sont traités que pendant `Run Animation` ;
- `event.data` est converti en `Uint8Array` ;
- `rxCount` augmente de la longueur de `event.data` ;
- `lastRx` prend le dernier octet du rapport ;
- la sortie 0 du bloc publie `lastRx` au tick suivant ;
- la sortie 1 publie `1` si le périphérique est connecté, sinon `0`.

Avec WebHID, `event.reportId` est séparé de `event.data`. Le Report ID ne doit donc pas être supposé présent dans le premier octet du `DataView`.

Émission actuelle :

```ts
device.sendReport(reportId, new Uint8Array([byte]))
```

Comme pour le port série, un seul octet numérique est envoyé et les répétitions sont supprimées.

### 8.4 États d'une session

```ts
type CommunicationStatus =
    | 'unavailable'
    | 'disconnected'
    | 'connecting'
    | 'connected'
    | 'disconnecting'
    | 'error';
```

Chaque bloc possède :

```ts
interface CommunicationSessionState {
    nodeId: string;
    kind: 'serial' | 'hid';
    status: CommunicationStatus;
    active: boolean;
    deviceLabel: string | null;
    rxCount: number;
    txCount: number;
    lastRx: number | null;
    error: string | null;
}
```

La connexion physique et le traitement sont deux notions distinctes :

- `connected` : le port ou périphérique est ouvert ;
- `active` : `Run Animation` autorise le traitement RX/TX.

Une pause n'appelle pas `device.close()` ou `port.close()`. Stop remet l'horloge à zéro mais ne déconnecte pas le matériel.

### 8.5 Gestionnaire graphique

Le bouton avec l'icône de connexion, dans la barre supérieure, ouvre `CommunicationManagerDialog`.

Le dialogue :

- recense les blocs Serial/HID présents dans le graphe ;
- permet de rouvrir leurs paramètres ;
- lance `Select and connect` ;
- permet de déconnecter ;
- affiche le type, l'appareil, l'état, RX, TX, la dernière valeur et les erreurs.

Le sélecteur natif WebSerial/WebHID ne s'ouvre pas en cliquant seulement sur l'icône de la barre supérieure. Il s'ouvre au clic sur `Select and connect`, afin de respecter l'exigence de geste utilisateur des API navigateur.

## 9. Appareil WebHID utilisé pour la validation

### 9.1 Identité

| Propriété | Valeur |
|---|---|
| Nom attendu | `Vtronick USB HID` |
| VID | `0x2047`, soit `8263` |
| PID | `0x0301`, soit `769` |
| Type | HID vendor-defined |
| Report ID | `0x3F`, soit `63` |
| Taille observée par HIDAPI | 64 octets |
| Endianness | little-endian |

Configuration conseillée du bloc pour cibler cet appareil :

```text
vendorId = 8263
productId = 769
usagePage = 0
usage = 0
reportId = 63
```

Pour diagnostiquer un filtre, mettre VID, PID, Usage Page et Usage à zéro afin d'afficher tous les appareils HID éligibles.

### 9.2 Format brut connu côté HIDAPI

| Octets | Champ | Type |
|---:|---|---|
| 0 | report ID = `0x3F` | `uint8` |
| 1 | payload length = `0x3C` | `uint8` |
| 2 | marker 0 = `0xAA` | `uint8` |
| 3 | marker 1 = `0x55` | `uint8` |
| 4–5 | `frameCounter` | `uint16` |
| 6–9 | `currentSampleRateHz` | `uint32` |
| 10–11 | `latestTempRaw` | `uint16` |
| 12–13 | `tempCal30Raw` | `uint16` |
| 14–15 | `tempCal85Raw` | `uint16` |
| 16–17 | `adcBlockSamples` | `uint16`, normalement 256 |
| 18–19 | `adcBlockAverage` | `uint16` |
| 20–21 | `adcBlockMinimum` | `uint16` |
| 22–23 | `adcBlockMaximum` | `uint16` |
| 24–25 | `usbSendErrorCount` | `uint16` |
| 26–27 | `payloadStatusFlags` | `uint16` |
| 28–29 | `acceptedCommandCount` | `uint16` |
| 30–33 | `dmaBlockCount` | `uint32` |
| 34–35 | `adcTriggerMode` | `uint16` |
| 36–61 | `decimatedSamples[0..12]` | 13 × `uint16` |
| 62–63 | footer/résidu observé | ignoré |

Attention : cette table décrit le buffer HIDAPI incluant le Report ID à l'octet 0. Dans l'événement WebHID, `event.reportId` vaut normalement `0x3F` et `event.data` commence après le Report ID. Les offsets devront être ajustés et confirmés avec une capture hexadécimale avant d'écrire le décodeur.

Le prototype ne décode encore aucun de ces champs. La valeur affichée par `Register Monitor` est seulement le dernier octet de `event.data`, raison pour laquelle elle n'a pas de signification métier.

## 10. Séparation avec PathSim et Pyodide

### 10.1 Pyodide continue de fonctionner

Pyodide reste utilisé lorsque l'utilisateur lance la simulation PathSim normale. Il n'est pas utilisé par :

- l'horloge Animation ;
- les sources Animation ;
- le gestionnaire WebSerial/WebHID ;
- le `Register Monitor`.

Ces fonctions sont entièrement côté navigateur et restent utilisables sans démarrer PathSim.

### 10.2 Filtrage avant génération Python

Le fichier `src/lib/nodes/executionDomain.ts` fournit notamment :

- `getNodeExecutionDomain()` ;
- `isPathsimNode()` ;
- `areExecutionDomainsCompatible()` ;
- `filterPathsimNodes()` ;
- `filterPathsimGraph()`.

`src/lib/pyodide/pathsimRunner.ts` filtre maintenant les nœuds et connexions avant :

- la génération du code Python ;
- la génération formatée ;
- la validation de la simulation ;
- la génération d'un bloc isolé.

Les blocs navigateur ne produisent donc pas de classe Python inexistante et ne cassent pas l'export PathSim.

`src/lib/pyodide/mutationQueue.ts` ignore également les blocs non-PathSim lors de la mutation à chaud d'une simulation.

### 10.3 Compatibilité des connexions

`src/lib/stores/graph/connections.ts` refuse une liaison si les domaines sont incompatibles.

Matrice actuelle :

| Source \ Destination | PathSim | Animation | Communication | Fieldbus |
|---|:---:|:---:|:---:|:---:|
| PathSim | oui | non | non | non |
| Animation | non | oui | oui | oui |
| Communication | non | oui | oui | oui |
| Fieldbus | non | oui | oui | oui |

Cette restriction est une décision provisoire de sécurité. Un futur bloc passerelle pourrait transférer explicitement des valeurs entre le solveur PathSim et le runtime navigateur, avec une politique claire d'échantillonnage et de temps.

## 11. Modifications du modèle de nœud PathView

### 11.1 `NodeExecutionDomain`

Ajout dans `src/lib/types/nodes.ts` :

```ts
type NodeExecutionDomain =
    | 'pathsim'
    | 'animation'
    | 'fieldbus'
    | 'communication';
```

`NodeTypeDefinition` accepte désormais :

```ts
executionDomain?: NodeExecutionDomain;
```

L'absence de valeur est interprétée comme `pathsim`, ce qui préserve la compatibilité avec toutes les définitions existantes.

### 11.2 Extension de `defineNode`

`src/lib/nodes/defineNode.ts` accepte désormais :

- `type?: string` : type stable dans le graphe, distinct de `blockClass` ;
- `executionDomain?: NodeExecutionDomain` : `pathsim` par défaut.

Cette séparation est nécessaire pour créer un nœud graphique qui ne correspond pas à une classe Python.

### 11.3 Enregistrement au démarrage

`src/lib/nodes/index.ts` appelle :

```ts
registerAnimationSourceNodes();
registerFieldbusNodes();
registerCommunicationNodes();
```

Ces catégories sont donc intégrées nativement au fork. Elles ne sont pas chargées comme des toolboxes tierces à partir d'un paquet externe.

## 12. Modifications visuelles

### Barre supérieure

À droite du bouton d'affichage du code Python `{ }` :

1. séparateur vertical ;
2. bouton `Device catalogue`, icône livre ;
3. bouton `Communication Manager`, icône prise/connexion ;
4. horloge d'animation.

Le bouton Catalogue est seulement graphique et n'a encore aucun handler.

Le bouton Communication :

- est neutre sans connexion ;
- devient orange lorsqu'un appareil est connecté mais en pause ;
- devient vert lorsque la communication est active.

### Barre gauche

Le groupe Animation est placé au-dessus de Run PathSim et aligné sur les boutons existants. Il contient :

- Run/Pause/Resume ;
- Stop/Reset.

### Rendu dans les blocs

`src/lib/components/nodes/BaseNode.svelte` affiche :

- `FieldbusValueDisplay` dans un `Register Monitor` ;
- `CommunicationStatusDisplay` dans un bloc Serial ou USB HID ;
- l'icône de bloc normale dans les autres cas.

Une icône de rampe a été ajoutée dans `src/lib/components/icons/blocks/registry.ts`. Une icône `connect` a été ajoutée dans `src/lib/components/icons/Icon.svelte`.

## 13. Inventaire des fichiers

### Nouveaux fichiers

| Fichier | Responsabilité |
|---|---|
| `src/lib/pathanim/pathanim-browser-host.ts` | horloge navigateur, WebSerial, WebHID et sessions |
| `src/lib/pathanim/pathanim-core.ts` | moteur métier autonome, évaluateurs et propagation |
| `src/lib/pathanim/pathanim-adapter.ts` | conversion du graphe PathView et stores Svelte de façade |
| `src/lib/pathanim/index.ts` | point public unique |
| `src/lib/nodes/animationSources.ts` | toolbox Animation Sources |
| `src/lib/nodes/fieldbus.ts` | toolbox Fieldbus |
| `src/lib/nodes/communication.ts` | toolbox Communication |
| `src/lib/nodes/executionDomain.ts` | domaines, compatibilité et filtrage PathSim |
| `src/lib/pathanim/types.ts` | contrats indépendants entre Core, Host et Adapter |
| `src/lib/components/dialogs/CommunicationManagerDialog.svelte` | interface de sélection/connexion |
| `src/lib/components/nodes/CommunicationStatusDisplay.svelte` | état affiché dans les blocs |
| `src/lib/components/nodes/FieldbusValueDisplay.svelte` | valeur affichée dans Register Monitor |

### Fichiers existants modifiés

| Fichier | Modification |
|---|---|
| `src/routes/editor/+page.svelte` | commandes, horloge, catalogue, communication, dialogue |
| `src/lib/types/nodes.ts` | type `NodeExecutionDomain` |
| `src/lib/nodes/types.ts` | réexport du type |
| `src/lib/nodes/defineNode.ts` | `type` distinct et domaine |
| `src/lib/nodes/index.ts` | enregistrement des trois catégories |
| `src/lib/stores/graph/connections.ts` | contrôle des domaines |
| `src/lib/pyodide/pathsimRunner.ts` | exclusion des blocs navigateur |
| `src/lib/pyodide/mutationQueue.ts` | exclusion des mutations non-PathSim |
| `src/lib/components/nodes/BaseNode.svelte` | affichages Fieldbus/Communication |
| `src/lib/components/icons/Icon.svelte` | icône de connexion |
| `src/lib/components/icons/blocks/registry.ts` | icône Ramp Animation |

## 14. Installation et lancement

### 14.1 Cloner le fork

```bash
git clone https://github.com/vinfrench/pathview.git
cd pathview
git remote add upstream https://github.com/pathsim/pathview.git
git fetch origin
git checkout feature/webserial-poc
npm install
npm run dev
```

Ouvrir ensuite :

```text
http://localhost:5173
```

WebSerial et WebHID nécessitent un contexte sécurisé. `localhost` est accepté par Chrome et Edge comme contexte sécurisé de développement. Pour un VPS, il faudra servir PathView en HTTPS.

### 14.2 Navigateurs

Utiliser une version bureau récente de :

- Google Chrome ;
- Microsoft Edge.

Firefox ne fournit pas actuellement les API WebSerial/WebHID nécessaires.

### 14.3 Validation statique

Commande :

```bash
npm run check
```

Dernier résultat obtenu le 25 juillet 2026 :

```text
svelte-check found 0 errors and 0 warnings
```

## 15. Tests manuels reproductibles

### 15.1 Animation seule

1. ajouter `Square Wave Animation` ;
2. ajouter `Register Monitor` ;
3. relier la sortie du carré à l'entrée du moniteur ;
4. choisir une fréquence suffisamment basse, par exemple `0.5 Hz` ;
5. cliquer sur Run Animation ;
6. vérifier l'alternance entre `-amplitude` et `+amplitude` ;
7. vérifier Pause, Resume et Stop.

### 15.2 WebHID

1. ajouter `USB HID Device` ;
2. ajouter `Register Monitor` ;
3. relier la sortie `input report` à l'entrée du moniteur ;
4. configurer le bloc, ou laisser les filtres à zéro ;
5. ouvrir le Communication Manager ;
6. cliquer sur `Select and connect` ;
7. choisir le périphérique dans la fenêtre du navigateur ;
8. cliquer sur Run Animation ;
9. vérifier que le bloc passe de `Connected` à `Running` ;
10. vérifier que RX augmente dans le manager ;
11. vérifier qu'une valeur apparaît dans le moniteur.

La valeur affichée n'est pas encore un registre décodé.

### 15.3 Émission

Il est possible de relier une source Animation à l'entrée d'un bloc Communication. Attention :

- Serial envoie un octet brut ;
- HID appelle `sendReport(reportId, [octet])` ;
- aucun protocole de commande de l'appareil Vtronick n'est encore implémenté ;
- ne pas tester l'émission sur un équipement réel sans connaître son protocole et les effets des commandes.

## 16. Limites et dette technique

### Fonctionnalités non implémentées

- chargement d'un catalogue JSON depuis le VPS ;
- interface graphique de sélection dans le catalogue ;
- cache, authentification ou CORS du catalogue ;
- schéma JSON officiel d'un appareil ;
- registres Modbus, champs de bits, énumérations et unités ;
- protocoles autres que Serial/HID ;
- décodeur/encodeur de trames ;
- envoi d'un JSON complet vers un appareil ;
- envoi d'un scénario structuré ;
- lecture et affichage d'un journal provenant d'un sniffeur ;
- jauges, voyants et courbes Animation ;
- `ScopeAnimation` ;
- passerelle avec les blocs PathSim ;
- bouton Catalogue fonctionnel.

### Limites du transport actuel

- une sortie est un unique `number` ;
- seule la dernière valeur reçue est conservée ;
- aucune trame complète n'est conservée dans le store ;
- aucun horodatage de trame ;
- aucune file RX ;
- aucune détection de perte de `frameCounter` ;
- aucun contrôle des markers `AA 55` ;
- aucun contrôle de longueur ;
- aucun décodage little-endian ;
- aucun support de plusieurs variables par rapport ;
- l'entrée TX est limitée à un octet ;
- la répétition d'une valeur TX identique est supprimée ;
- aucune politique de reconnexion automatique ;
- pas encore de listener global de débranchement HID/Serial ;
- les compteurs RX/TX ne sont pas réinitialisables depuis l'interface ;
- les rapports reçus pendant Pause/Stop sont ignorés.

### Limites du runtime

- `setInterval(100)` n'est pas temps réel ;
- toutes les connexions sont parcourues à chaque tick ;
- aucune ordonnance par dépendances ou tri topologique ;
- une seule valeur par entrée : la dernière connexion parcourue gagne ;
- pas de détection de boucle algébrique ;
- pas de sous-pas ;
- pas de notion de qualité, validité, timeout ou fraîcheur d'une valeur ;
- pas de types autres que `number`.

### État Git

Au moment de cette passation, les évolutions sont présentes comme modifications et nouveaux fichiers dans le working tree de `feature/webserial-poc`. Elles ne figurent pas encore nécessairement dans un commit disponible sur GitHub.

Avant transmission à un autre développeur :

```bash
git status
git add src docs/fieldbus-animation-communication-handover.fr.md
git commit -m "Add browser animation, fieldbus and communication prototype"
git push origin feature/webserial-poc
```

Examiner le diff avant `git add` afin de ne pas inclure d'autres modifications locales involontaires.

## 17. Suite recommandée

### Étape 1 — conserver la trame complète

Faire évoluer `CommunicationSessionState` avec, par exemple :

```ts
interface ReceivedFrame {
    timestampMs: number;
    reportId?: number;
    bytes: Uint8Array;
}
```

Le manager devrait publier la dernière trame et éventuellement un petit buffer circulaire. Les compteurs doivent continuer à être mis à jour dès la réception, indépendamment de la fréquence d'affichage.

### Étape 2 — séparer transport et codec

Ne pas coder le format Vtronick directement dans `manager.ts`.

Architecture recommandée :

```text
WebHID/WebSerial
    → Transport
    → trame brute horodatée
    → Codec sélectionné par le JSON appareil
    → variables typées
    → store appareil
    → blocs Fieldbus / jauges / scénarios
```

Le transport doit seulement ouvrir, lire et écrire. Le codec doit vérifier et décoder.

### Étape 3 — définir le JSON appareil

Le futur schéma devrait au minimum décrire :

- identité et version du modèle ;
- protocole et paramètres de transport ;
- filtres VID/PID/Usage ou paramètres série ;
- structure de trame ;
- endianness ;
- champs scalaires et tableaux ;
- registres et adresses ;
- masques et champs de bits ;
- énumérations ;
- unités, facteur d'échelle et offset ;
- permissions lecture/écriture ;
- cadence recommandée ;
- commandes et réponses ;
- contrôles de longueur, markers et checksum ;
- scénarios autorisés.

### Étape 4 — blocs de décodage explicites

Éviter de créer une sortie physique par champ sur `USB HID Device`, car le transport deviendrait dépendant d'un appareil précis.

Préférer :

```text
USB HID Device
    → Device Decoder / Device Instance
    → Register / Bit Field / Enum / Gauge
```

Le bloc `Device Decoder` ou `Device Instance` serait configuré par le JSON du catalogue.

### Étape 5 — échantillonnage pour l'interface

Découpler :

- réception physique, potentiellement rapide ;
- mise à jour du modèle d'appareil ;
- rafraîchissement graphique à 10 Hz.

Le timer Animation doit lire un snapshot stable du store, plutôt que déclencher une mise à jour graphique pour chaque paquet. C'est précisément l'objectif initial du prototype : éviter le scintillement des jauges et limiter la charge de rendu.

### Étape 6 — tests automatisés

Ajouter :

- tests unitaires des formules Animation ;
- tests Pause/Resume/Stop avec une horloge injectée ;
- faux `SerialPort` et faux `HIDDevice` ;
- tests du filtrage des domaines ;
- tests du codec Vtronick avec trames binaires connues ;
- test de non-régression de l'export Python ;
- test de sérialisation/désérialisation `.pvm`.

## 18. Synchronisation avec le projet officiel

Le fork conserve un remote `upstream` vers le projet officiel. Mise à jour classique :

```bash
git fetch upstream
git checkout feature/webserial-poc
git rebase upstream/main
```

Avant le rebase :

- commit ou stash des changements ;
- exécuter `npm run check` ;
- sauvegarder un modèle `.pvm` de test.

Les zones les plus susceptibles de créer des conflits sont :

- `src/routes/editor/+page.svelte` ;
- `src/lib/components/nodes/BaseNode.svelte` ;
- `src/lib/nodes/index.ts` ;
- `src/lib/nodes/defineNode.ts` ;
- `src/lib/pyodide/pathsimRunner.ts`.

La majorité de la logique métier se trouve toutefois dans de nouveaux fichiers isolés, ce qui rend les mises à jour amont encore raisonnablement gérables.

## 19. Décisions à conserver ou à rediscuter

Décisions actuellement assumées :

1. PathSim et Animation ont deux temps indépendants.
2. Les blocs navigateur ne sont pas exportés vers Python.
3. Les connexions PathSim ↔ navigateur sont interdites.
4. Run Animation commande aussi l'activation RX/TX.
5. Une connexion matérielle survit à Pause et Stop.
6. L'interface est rafraîchie à environ 10 Hz.
7. Le bloc transport doit rester générique.
8. Le futur JSON doit porter la description métier de l'appareil.

Points à rediscuter avant industrialisation :

- faut-il compter et bufferiser RX même pendant Pause ?
- faut-il un bouton Communication global séparé de Run Animation ?
- faut-il une cadence configurable par projet ou par bloc ?
- quel type de données doit circuler dans les connexions navigateur ?
- comment représenter une trame et plusieurs registres sans multiplier les ports ?
- faut-il une passerelle explicite PathSim ↔ Animation ?
- faut-il intégrer ces fonctions au cœur de PathView ou en faire une extension/fork durable ?

## 20. Conclusion

Le prototype valide le point le plus risqué : PathView peut faire cohabiter, dans une même interface et un même graphe, la simulation PathSim/Pyodide et une activité pseudo-temps-réel navigateur connectée à un appareil physique par WebHID.

La couche actuelle doit être considérée comme une preuve de concept :

- l'horloge et les domaines d'exécution constituent une bonne base ;
- WebHID et WebSerial sont opérationnels au niveau transport ;
- la propagation d'un scalaire entre blocs navigateur est validée ;
- la prochaine difficulté n'est plus l'accès USB, mais la conception du modèle JSON, du store d'appareil et des codecs de trames.

## 21. Mode laboratoire Modbus RTU Soft Slave

Le transport WebSerial peut maintenant servir les `Device Map` raccordés au
même BUS graphique que le bloc `Serial Device`. Le paramètre `protocol` doit
valoir `modbus_rtu_soft_slave`. Les autres blocs Device Map du graphe ne sont pas
visibles depuis ce port série.

Chemin d’exécution :

```text
Maître RTU → adaptateur USB/RS-485 → WebSerial → codec RTU
          → PathAnim Core / état appareil → réponse WebSerial
```

Le codec incrémental accepte les trames réparties sur plusieurs lectures
WebSerial, contrôle le CRC16 et implémente FC03, FC04, FC06 et FC16. Les adresses
esclaves proviennent de `deviceAddress`. Les adresses de registres du PDU sont
celles de `mapping.modbus.address_dec` ; aucune correction automatique 1-based
n’est appliquée.

Les variables partageant un registre sont assemblées selon `byte_target` ou
`bit_offset`/`bit_length`. `scale_factor` convertit la valeur métier PathAnim en
valeur brute Modbus. Une écriture est refusée si le JSON la marque
`read_only` ou si son `function_code` n’autorise pas la fonction demandée.

Le gestionnaire de communication affiche le nombre d’esclaves raccordés ainsi
que les requêtes, réponses et erreurs CRC. Run Animation doit être actif pour
traiter les données. En mode Soft Slave, la fenêtre demande l’autorisation
WebSerial puis un Dedicated Worker tente de reprendre le port, la pile RTU et
une instance de PathAnim Core. Chaque requête provoque une évaluation des
sources à l’heure monotone courante : une rampe ne dépend donc plus du timer de
rafraîchissement Svelte. Le Browser Host conserve l’ancienne exécution sur le
thread principal comme repli si WebSerial n’est pas disponible dans le Worker.
Cette isolation améliore le comportement en arrière-plan mais ne constitue pas
une garantie temps réel.

## 22. Outil Python de test Modbus RTU

`scripts/modbus_rtu_test.py` joue le rôle d’un maître RTU minimal pour valider
un `Serial Device` PathView sans Modbus Doctor. Il nécessite seulement Python et
`pyserial` pour l’accès au port :

```powershell
python -m pip install pyserial
python scripts/modbus_rtu_test.py --self-test
python scripts/modbus_rtu_test.py read --port COM6 --register 100 --interval 1
python scripts/modbus_rtu_test.py write --port COM6 --register 100 --interval 1 --start-value 0 --step 1
```

Les réglages par défaut sont COM6, 9600 bauds, 8N1, esclave 1, registre 100,
timeout 1 s et boucle infinie. `--count N` limite le nombre de transactions et
Ctrl+C arrête proprement la boucle. Les trames TX/RX sont affichées afin de
faciliter le diagnostic des CRC, timeouts et exceptions Modbus.

### 22.1 Validation physique réussie

Le mode laboratoire a été validé sur deux ports série croisés : maître Python
sur COM6 et PathView/WebSerial sur COM13. Une `Ramp Source Animation` pilotant
un registre produit une variation linéaire correctement lue par le maître. Dans
le sens inverse, les écritures FC06 incrémentales du maître modifient le store
d’appareil et sont correctement affichées par un `Register Monitor`. Ce test
valide donc les deux chemins de données autour de la même map JSON.
