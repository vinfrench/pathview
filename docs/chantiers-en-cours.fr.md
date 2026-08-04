# Tableau des chantiers PathView / PathAnim

Dernière mise à jour : 4 août 2026

Ce document sert à coordonner les contributeurs et leurs agents de codage. Il
ne remplace ni l’inventaire des fonctions intégrées ni la feuille de route.

## Mode d’emploi

Avant de commencer un travail :

1. choisir un identifiant de chantier stable ;
2. vérifier qu’aucune ligne active ne recouvre le même périmètre ;
3. renseigner le responsable, la branche et les fichiers sensibles ;
4. passer le statut à `ACTIF` ;
5. ajouter la Pull Request dès sa création ;
6. à la fusion, passer à `TERMINÉ` puis déplacer la ligne dans l’historique.

Statuts autorisés :

| Statut | Signification |
|---|---|
| `À ATTRIBUER` | Chantier prêt, sans responsable |
| `RÉSERVÉ` | Responsable choisi, travail non commencé |
| `ACTIF` | Implémentation en cours |
| `EN REVUE` | Pull Request ouverte |
| `BLOQUÉ` | Dépendance ou décision manquante, précisée dans Notes |
| `TERMINÉ` | Fusionné et documenté |
| `DIFFÉRÉ` | Conservé sans échéance immédiate |

## Chantiers actifs et réservés

Il n’y a actuellement aucun chantier actif. La branche `main` au commit
`7c4ab88` constitue la base technique fonctionnelle antérieure à la mise en
place de ce processus collaboratif. Le commit ajoutant les présents documents
constitue la nouvelle base de départ pour le travail à plusieurs.

| ID | Chantier | Statut | Responsable | Branche | Périmètre / fichiers sensibles | Dépendances | PR | Dernière mise à jour | Notes |
|---|---|---|---|---|---|---|---|---|---|
| — | Aucun chantier actif | — | — | — | — | — | — | 2026-08-04 | Ajouter une ligne avant de coder |

## Prochains chantiers candidats

Ces lignes proviennent de la feuille de route. Elles servent à choisir le
prochain travail, mais ne valent pas réservation.

| ID | Chantier candidat | Priorité | Statut | Périmètre principal | Dépendances / raison d’attendre |
|---|---|---:|---|---|---|
| DMAP-001 | Schéma Device Map v1 et validateur | Haute | `À ATTRIBUER` | `src/lib/fieldbus/deviceMap.ts`, schéma JSON, appareils de référence | Première fondation recommandée |
| CAT-001 | Catalogue VPS minimal | Haute | `À ATTRIBUER` | bouton Catalogue, sélecteur, index distant, cache | Dépend de DMAP-001 |
| ARCH-001 | Interfaces Transport / Protocole / BUS | Haute | `À ATTRIBUER` | PathAnim Core, Adapter, Browser Host, types | Conception à valider avant de séparer Modbus de Serial Device |
| MBUS-001 | Soft Slave Modbus multi-appareils | Moyenne | `À ATTRIBUER` | Worker, codec RTU, diagnostics et tests | À coordonner avec ARCH-001 |
| CONF-001 | Configuration et Memory Snapshot | Moyenne | `BLOQUÉ` | loader, valeurs brutes, dump sûr | Attend DMAP-001 |
| SCEN-001 | Moteur de scénarios | Moyenne | `DIFFÉRÉ` | actions, conditions, temporisations, JSON | Interfaces du Core à stabiliser |
| WIDG-001 | Widgets PathAnim | Moyenne | `DIFFÉRÉ` | jauges, voyants, chronogrammes | À coordonner avec SCEN-001 |
| HID-001 | Protocole applicatif Vtronick WebHID | Moyenne | `À ATTRIBUER` | report `0x3F`, commandes, acquittements | Format d’échange à définir |
| SNIFF-001 | Import et affichage des logs sniffeur | Basse | `DIFFÉRÉ` | réception, décodage, liste et chronogramme | Dépend des codecs de protocole |
| BRIDGE-001 | Pont contrôlé PathAnim / PathSim | Basse | `DIFFÉRÉ` | sampling, buffers, unités, données manquantes | Politique temporelle à concevoir |
| SCPI-001 | Agent local SCPI / LXI | Opportunité | `DIFFÉRÉ` | programme natif, TCP brut, banc de test | Étude séparée, ne doit pas retarder DMAP-001 |

## Matrice des zones sensibles

Cette matrice aide à identifier les conflits avant de réserver deux chantiers.

| Zone | Risque de conflit | Chantiers typiques | Règle de coordination |
|---|---:|---|---|
| Page de l’éditeur | Élevé | Catalogue, commandes, dialogues | Une branche à la fois ou découpage par composants |
| Rendu des blocs et canevas | Élevé | Widgets, ports, BUS | Relecture croisée et essai visuel obligatoire |
| Graphe, ports et connexions | Élevé | Device Map, BUS, scénarios | Ne pas modifier en parallèle |
| PathAnim Core | Élevé | Scénarios, pont PathSim, protocoles | Stabiliser l’interface avant les consommateurs |
| Browser Host / Worker | Élevé | WebSerial, WebHID, Modbus | Un responsable d’intégration commun |
| Device Map et schéma JSON | Élevé | Catalogue, config loader, Modbus | DMAP-001 doit précéder ses consommateurs |
| Contenus `static/devices` | Faible | Ajout d’appareils | Identifiants et noms de fichiers uniques |
| Documentation | Faible | Tous | Résoudre les conflits sans supprimer l’historique utile |

## Modèle de ligne active

Copier cette ligne dans la table des chantiers actifs :

```markdown
| DMAP-001 | Schéma Device Map v1 | ACTIF | Prénom / agent | feature/device-map-v1 | deviceMap.ts, schéma et JSON de référence | Aucune | — | 2026-08-04 | Hors périmètre : Browser Host |
```

## Historique des chantiers terminés

| ID | Résultat | Responsable | Branche / PR | Commit de fusion | Date | Suites éventuelles |
|---|---|---|---|---|---|---|
| BASE-001 | Prototype PathAnim, Fieldbus, WebSerial/WebHID et Soft Slave Modbus constituant la base collaborative | Équipe initiale | `main` | `7c4ab88` et antérieurs | 2026-08-04 | Voir l’inventaire détaillé |
