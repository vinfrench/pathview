# Feuille de route PathAnim

Dernière mise à jour : 29 juillet 2026

Cette feuille de route complète l’inventaire des modifications du fork.

Le travail effectivement attribué ou en cours est suivi dans
`docs/chantiers-en-cours.fr.md`.

- `inventaire-modifications-fork.fr.md` décrit ce qui existe réellement dans le
  logiciel et les écarts avec PathView officiel.
- le présent document décrit ce qui reste à consolider, ce qui a été décidé
  mais pas commencé, ce qui a été volontairement différé et les opportunités à
  étudier.

Une fonction ne doit être transférée dans l’inventaire que lorsqu’elle est
effectivement intégrée et vérifiée.

## Signification des états

| État | Signification |
|---|---|
| À consolider | Le prototype fonctionne, mais doit être fiabilisé ou mieux testé |
| Décidé | L’orientation est retenue, mais l’implémentation n’a pas commencé |
| À concevoir | Le besoin est identifié, mais l’architecture reste à préciser |
| Différé | L’idée est conservée, sans priorité immédiate |
| Opportunité | Piste intéressante, sans engagement de réalisation |
| Abandonné | Piste explicitement écartée |

## Principes directeurs retenus

### Séparer les deux moteurs

PathView reste l’application graphique commune, mais PathSim et PathAnim
doivent rester deux domaines d’exécution distincts :

- PathSim : modèles Python, Pyodide, solveur et temps simulé ;
- PathAnim : exécution navigateur, pseudo temps réel, communications,
  scénarios et représentation d’appareils.

Les échanges entre ces domaines devront passer par des blocs d’adaptation
explicites, avec une cadence et une politique d’échantillonnage définies.

### Séparer description, état et scénario

Trois objets JSON différents sont envisagés :

1. **Device Map** : description stable de l’appareil, de ses registres, champs
   de bits, énumérations, unités et contraintes ;
2. **Device Configuration / Memory Snapshot** : valeurs associées à une
   instance réelle ou virtuelle ;
3. **Scenario** : évolution de valeurs dans le temps, conditions et actions.

Le Device Map ne doit donc pas devenir un fichier mêlant description,
configuration courante et déroulement d’un test.

### Séparer transport et protocole

À terme, le choix du protocole ne devrait plus être une simple option interne
du bloc `Serial Device`. Le graphe visé est :

`Transport → Protocole → BUS → Device Map`

Exemples :

- transports : port série, USB HID, passerelle réseau ou agent local ;
- protocoles : Modbus RTU, Modbus TCP, CANopen, HART ;
- BUS : représentation topologique reliant les appareils virtuels.

Le lien entre transport et protocole représentera des trames. Le lien BUS
continuera de représenter la topologie de communication.

## Prochaines étapes recommandées

### Jalon 1 — Stabiliser le format Device Map

**État : priorité haute**

Avant de développer le chargeur de configurations, il faut définir une version
stable du schéma Device Map :

- identifiants stables des appareils, registres et champs ;
- version du schéma et règle de compatibilité ;
- validation JSON et messages d’erreur lisibles ;
- registres sur plusieurs mots ;
- types signés/non signés et flottants ;
- ordre des octets et des mots ;
- échelles, unités, bornes et valeurs par défaut ;
- énumérations et champs de bits ;
- droits et comportements d’accès ;
- chemins d’images et métadonnées de catalogue.

Il faudra aussi préciser, pour chaque registre, des métadonnées utiles au futur
dump d’un appareil :

- `role` : configuration, mesure, état, diagnostic, compteur ou identité ;
- `access` : lecture seule, lecture/écriture ou écriture seule ;
- `readSafe` : lecture sans effet de bord ;
- `persistence` : volatile, persistante ou inconnue.

**Livrable visé :** un schéma Device Map v1, un validateur et au moins deux
appareils de référence compatibles.

### Jalon 2 — Catalogue d’appareils sur VPS

**État : décidé**

Relier le bouton Catalogue existant à un sélecteur graphique capable de :

- récupérer un index depuis le VPS ;
- rechercher et filtrer les appareils ;
- afficher l’image, le constructeur, le modèle, le protocole et la version ;
- télécharger puis valider le Device Map ;
- gérer le cache et le fonctionnement dégradé ;
- signaler clairement les incompatibilités de version.

Le catalogue pourra ensuite accueillir les images, icônes, documentations,
profils, licences, signatures et métadonnées. Ces fonctions avancées ne sont
pas nécessaires au premier MVP.

### Jalon 3 — Formaliser Transport, Protocole et BUS

**État : à concevoir**

Créer une API interne stable entre :

- les transports exécutés par le Browser Host ;
- les codecs et machines d’état des protocoles ;
- le runtime PathAnim ;
- les Device Maps raccordés au BUS.

Le comportement actuel de `Serial Device` et du soft slave Modbus doit rester
compatible pendant la migration. Un bloc `Modbus RTU` séparé pourra ensuite
remplacer progressivement la liste de protocoles intégrée au transport.

### Jalon 4 — Chargeur de configuration et dump mémoire

**État : décidé, volontairement différé après le Jalon 1**

Le chargeur devra appliquer des valeurs à une instance de Device Map sans
modifier sa description. Ordre de priorité proposé :

1. valeurs d’usine décrites par le Device Map ;
2. configuration ou snapshot chargé ;
3. scénario actif ;
4. valeur pilotée en direct par une source Animation.

Les valeurs brutes des registres feront foi ; les valeurs décodées seront des
vues dérivées.

Deux usages devront rester distincts :

- **Memory Snapshot** : photographie aussi complète que possible de la mémoire ;
- **Device Configuration** : uniquement les valeurs pertinentes pour
  reproduire une configuration.

Une application mobile ou le Browser Host pourra plus tard :

1. charger le bon Device Map ;
2. se connecter au véritable appareil ;
3. construire un plan de lecture sûr ;
4. ignorer les registres en écriture seule ou dont la lecture a un effet de
   bord ;
5. produire un snapshot ou une configuration réutilisable par le jumeau
   virtuel.

Commencer cette fonction avant la stabilisation des identifiants et des types
du Device Map créerait des fichiers de configuration rapidement incompatibles.

### Jalon 5 — Scénarios et widgets

**État : à concevoir**

Créer un moteur de scénarios lisible graphiquement, avec notamment :

- Action : écrire une valeur ou positionner un bit ;
- Condition : tester une valeur, un état ou une plage ;
- Temporisation ;
- branches, boucles et arrêt sur défaut ;
- déclenchement sur événement ou sur temps PathAnim ;
- import, export et validation d’un Scenario JSON.

Widgets envisagés :

- jauges et afficheurs numériques ;
- voyants et alarmes ;
- curseurs et commandes utilisateur ;
- chronogrammes et courbes ;
- journaux d’événements.

`ScopeAnimation` reste différé tant que son rôle par rapport aux
chronogrammes et aux outils PathSim n’est pas suffisamment clair.

## Prototypes à consolider

### Modbus RTU Soft Slave dans le navigateur

**État : prototype validé, à consolider**

Les lectures et écritures ont été validées avec un véritable port série et le
Worker continue de répondre lorsque l’onglet n’est plus actif. Ce mode reste
cependant non déterministe.

Usage retenu pour le mode Découverte :

- démonstration et apprentissage ;
- quelques esclaves virtuels, cible indicative de trois ou quatre ;
- aucune garantie de temps réel ou de disponibilité industrielle.

Travaux restants :

- tests automatisés du codec et de la machine d’état ;
- gestion de plusieurs esclaves et des conflits d’adresse ;
- fonctions Modbus supplémentaires : coils, bits et diagnostics ;
- statistiques d’erreurs et observabilité ;
- documentation claire des limites du navigateur.

### WebHID et appareil Vtronick

**État : communication validée, protocole applicatif incomplet**

La sélection et la réception HID ont été validées. Il reste à :

- décoder complètement le report fournisseur `0x3F` ;
- exposer proprement les champs reçus ;
- envoyer un Device JSON et un scénario à l’appareil ;
- gérer versions, acquittements, erreurs et reprise de transfert.

### Appareil sniffeur

**État : décidé, non commencé**

Recevoir depuis un appareil externe un journal de communications, le décoder
selon le protocole sélectionné et l’afficher sous forme de liste, filtres et
chronogramme.

### Pont PathAnim vers PathSim

**État : à concevoir**

Permettre à des mesures réelles, par exemple issues d’un Arduino en WebSerial,
d’alimenter PathSim. Le pont devra définir explicitement :

- la cadence d’échantillonnage ;
- la mise en tampon ;
- le traitement des données manquantes ;
- la conversion d’unités ;
- la frontière entre temps réel mou et temps simulé.

## Deux niveaux d’utilisation

### Mode Découverte

**Orientation décidée**

Le mode accessible directement depuis le navigateur doit permettre :

- l’acquisition simple depuis Arduino ou un équipement série ;
- la visualisation et l’animation de variables ;
- quelques esclaves Modbus RTU virtuels ;
- la découverte des Device Maps, scénarios et widgets.

Il s’agit d’un mode pédagogique et de prototypage, sans promesse industrielle.

### Mode Professionnel

**Orientation décidée, matériel et architecture à concevoir**

Une passerelle matérielle ou un agent natif prendra en charge les contraintes
que le navigateur ne peut garantir :

- temporisations de protocole ;
- accès série, TCP brut, CAN et autres interfaces ;
- fonctionnement continu ;
- buffering, horodatage et diagnostics ;
- isolation entre le réseau industriel et l’interface utilisateur.

Les cartes USB HID Vtronick pourront également se comporter comme de véritables
esclaves sur l’installation.

## Opportunités à étudier

### Automatisation de bancs SCPI / LXI

**État : opportunité**

PathView/PathAnim pourrait devenir une plateforme d’automatisation de banc :

- pilotage direct d’instruments SCPI accessibles par WebSerial ;
- pilotage d’instruments LXI/SCPI sur TCP via un agent local ou une passerelle ;
- enchaînement d’actions, conditions, temporisations et mesures ;
- affichage de jauges, courbes, résultats et rapports.

Une extension de navigateur seule ne constitue pas une base suffisamment
générale pour le TCP brut des instruments. Un agent local, c’est-à-dire un
petit programme natif installé sur le poste, est la piste privilégiée.

Cette opportunité est commercialement intéressante, mais ne doit pas détourner
les premiers jalons de la stabilisation des Device Maps et du runtime.

### Protocoles supplémentaires

**État : opportunité selon le transport disponible**

| Protocole | Mode navigateur envisageable | Mode professionnel |
|---|---|---|
| Modbus RTU | Oui, en temps réel mou | Oui, via passerelle déterministe |
| Modbus TCP | Via service WebSocket/agent, pas en TCP brut direct | Oui |
| CAN / CANopen | Via WebHID/WebSerial avec matériel intermédiaire | Oui |
| HART | Avec modem/passerelle adaptée | Oui |
| PROFINET | Démonstration abstraite seulement | Passerelle dédiée nécessaire |

### Architecture d’extensions PathAnim

**État : orientation à long terme**

Continuer à isoler progressivement :

- `pathanim-core`, sans dépendance directe à Svelte ;
- `pathanim-host`, pour les API navigateur et le pont avec l’interface ;
- les extensions métier telles que Modbus, HART ou SCPI ;
- les widgets Svelte ;
- le catalogue de contenus, séparé du code exécutable.

L’objectif est de limiter les modifications invasives dans PathView et de
faciliter une éventuelle adoption par le projet amont.

## Travaux transversaux

### Qualité et tests

- tests des migrations de ports et des connexions ;
- tests du routage visuel des fils et du BUS ;
- tests de chargement/rechargement des Device Maps ;
- tests du Worker et des communications Modbus ;
- jeux de Device Maps invalides pour vérifier les diagnostics ;
- procédure de test avec matériel réel.

### Documentation et maintien du fork

- tenir l’inventaire à jour après chaque fonction réellement intégrée ;
- tenir cette feuille de route à jour lorsqu’une décision est prise ;
- conserver des commits fonctionnels et ciblés ;
- documenter les limites et décisions irréversibles ;
- surveiller régulièrement PathView amont avant que les écarts deviennent trop
  importants.

## Ordre global proposé

1. Stabiliser et versionner le Device Map.
2. Livrer un catalogue VPS minimal.
3. Formaliser la séparation Transport / Protocole / BUS.
4. Consolider le soft slave Modbus multi-appareils.
5. Implémenter les configurations et snapshots.
6. Construire le moteur de scénarios et les premiers widgets.
7. Compléter WebHID et le support du sniffeur.
8. Créer le pont contrôlé PathAnim / PathSim.
9. Étudier un agent local pour SCPI/LXI et la passerelle professionnelle.

Cet ordre peut évoluer, mais le chargeur de configuration doit rester dépendant
du schéma Device Map v1 afin d’éviter de bâtir des fichiers persistants sur une
structure encore mouvante.
