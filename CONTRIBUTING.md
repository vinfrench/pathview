# Contribuer au fork PathView / PathAnim

Ce dépôt est développé par plusieurs personnes, potentiellement assistées par
des agents de codage. L’objectif de ces règles est de permettre le travail en
parallèle sans perdre la stabilité de `main`, l’historique des décisions ni les
modifications du projet PathView officiel.

## Documents à lire avant de commencer

Tout contributeur et tout agent doit consulter :

1. [`docs/chantiers-en-cours.fr.md`](docs/chantiers-en-cours.fr.md) pour vérifier
   les responsabilités et les zones déjà occupées ;
2. [`docs/inventaire-modifications-fork.fr.md`](docs/inventaire-modifications-fork.fr.md)
   pour savoir ce qui est réellement intégré ;
3. [`docs/feuille-de-route-pathanim.fr.md`](docs/feuille-de-route-pathanim.fr.md)
   pour distinguer les travaux prévus, différés et exploratoires ;
4. [`docs/fieldbus-animation-communication-handover.fr.md`](docs/fieldbus-animation-communication-handover.fr.md)
   pour les détails techniques de PathAnim, Fieldbus et Communication.

L’inventaire décrit le présent. La feuille de route décrit le futur. Le tableau
des chantiers coordonne le travail en cours. Ces trois fonctions ne doivent pas
être mélangées.

## Principe de collaboration

### `main` est la référence stable

- Ne pas développer directement sur `main`.
- Ne pas pousser un commit sur `main` sans accord explicite du mainteneur.
- Toute évolution collaborative passe normalement par une branche et une Pull
  Request.
- Une Pull Request ne doit pas mélanger correction, refactorisation générale et
  nouvelle fonction sans justification.

### Une branche correspond à un chantier

Convention recommandée :

| Nature | Exemple |
|---|---|
| Fonction | `feature/device-map-v1` |
| Correction | `fix/modbus-worker-sync` |
| Refactorisation | `refactor/transport-protocol` |
| Documentation | `docs/contribution-workflow` |
| Expérimentation | `experiment/scpi-agent` |

Avant de créer une branche :

```bash
git switch main
git pull --ff-only origin main
git switch -c feature/nom-du-chantier
```

Éviter les branches permanentes par personne. Une branche courte et thématique
est plus facile à relire, tester, fusionner ou abandonner.

## Réserver un chantier

Avant de modifier le code :

1. vérifier le tableau des chantiers ;
2. ajouter ou actualiser une ligne avec le responsable, la branche, le périmètre
   et les fichiers sensibles envisagés ;
3. signaler rapidement le chantier à l’autre contributeur ;
4. éviter toute zone déjà marquée comme active.

Pour une évolution importante, une petite Pull Request de réservation ou une
Issue GitHub peut être créée avant l’implémentation. Si deux chantiers doivent
toucher les mêmes fichiers sensibles, ils doivent être séquencés ou confiés à
une même branche.

## Préparer le travail d’un agent

Le message donné à l’agent doit préciser au minimum :

- la branche à utiliser ;
- l’objectif et ce qui est explicitement hors périmètre ;
- les lignes correspondantes du tableau des chantiers ;
- les fichiers ou sous-systèmes qu’il peut modifier ;
- les tests attendus ;
- s’il est autorisé à committer, pousser ou ouvrir une Pull Request.

Exemple :

> Travaille sur `feature/device-map-v1`. Lis `AGENTS.md`, `CONTRIBUTING.md` et
> le chantier DMAP-001. Stabilise uniquement le schéma Device Map et son
> validateur. Ne modifie pas le Browser Host. Mets à jour l’inventaire, la
> feuille de route et le tableau. Exécute `npm run check`. Ne fusionne pas dans
> `main`.

Un agent doit commencer par inspecter l’état Git et ne doit jamais écraser des
changements locaux dont il n’est pas l’auteur.

## Zones à fort risque de conflit

Coordination obligatoire avant de modifier simultanément :

- `src/routes/editor/+page.svelte` ;
- `src/lib/components/nodes/BaseNode.svelte` ;
- `src/lib/components/FlowCanvas.svelte` ;
- `src/lib/stores/graph/ports.ts` et la gestion des connexions ;
- `src/lib/pathanim/pathanim-core.ts` ;
- `src/lib/pathanim/pathanim-browser-host.ts` ;
- `src/lib/pathanim/pathanim-adapter.ts` ;
- le Worker PathAnim et son protocole ;
- `src/lib/fieldbus/deviceMap.ts` et le futur schéma Device Map.

Dans ces zones, préférer une seule branche intégratrice ou fusionner d’abord le
chantier qui fournit les interfaces utilisées par les autres.

## Commits et Pull Requests

Les commits doivent être petits, cohérents et compréhensibles :

```text
Add Device Map schema validation
Fix BUS port migration
Document Modbus soft-slave limitations
```

Avant d’ouvrir une Pull Request :

1. récupérer le dernier `main` et résoudre les conflits sur la branche ;
2. relire le diff complet ;
3. retirer les fichiers temporaires et changements sans rapport ;
4. exécuter les vérifications ;
5. mettre à jour la documentation et le tableau des chantiers ;
6. expliquer les essais manuels, notamment ceux nécessitant du matériel.

Une Pull Request doit indiquer :

- le problème et le résultat attendu ;
- l’architecture ou le compromis retenu ;
- les fichiers ou sous-systèmes importants touchés ;
- les vérifications automatiques et manuelles ;
- les limites restantes ;
- les éventuelles conséquences pour la feuille de route.

## Vérifications

Vérification standard :

```bash
npm run check
```

Sous PowerShell, utiliser `npm.cmd` si la stratégie d’exécution bloque
`npm.ps1` :

```powershell
npm.cmd run check
```

Build applicatif sans régénérer les captures distantes :

```powershell
node_modules\.bin\vite.cmd build
```

Le script `npm run build` commence par régénérer les captures d’exemples et peut
donc être long ou dépendre du réseau. Il n’est pas nécessaire pour chaque petite
modification.

Les évolutions WebSerial, WebHID ou Modbus doivent aussi préciser les essais sur
matériel réel : navigateur, port, paramètres, trames ou fonctions testées et
résultat observé.

## Mise à jour de la mémoire du projet

À la fin d’un chantier :

- ajouter une entrée à l’inventaire si une fonction ou correction est intégrée ;
- actualiser la feuille de route si une orientation est décidée, reportée,
  abandonnée ou transformée en chantier ;
- actualiser la ligne du tableau avec le statut, la Pull Request et les
  éventuelles suites ;
- mettre à jour le document de transfert technique si l’architecture ou une
  interface importante change.

Ne pas déclarer une fonction « intégrée » uniquement parce qu’un prototype a été
écrit. Elle doit être vérifiée au niveau adapté à son risque.

## Définition d’un chantier terminé

Un chantier est terminé lorsque :

- le périmètre annoncé est réalisé ;
- le code est relu et les changements hors sujet sont absents ;
- les vérifications applicables réussissent ;
- les essais manuels nécessaires sont documentés ;
- l’inventaire, la feuille de route et le tableau sont cohérents ;
- la Pull Request est fusionnée ;
- la branche devenue inutile peut être supprimée.

Les avertissements Git `LF will be replaced by CRLF` ne constituent pas à eux
seuls une erreur. Il faut néanmoins éviter les changements massifs de fins de
ligne qui rendraient les diffs illisibles.

