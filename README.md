# Cas pratique — Noter des cibles d'acquisition

Groupe Poncelet · Application full-stack TypeScript de notation de PME candidates à un rachat, selon des critères pondérés.

Une donnée **inconnue** n'est pas une donnée qui **ne correspond pas** : les critères sans valeur sont retirés du calcul, les autres poids sont renormalisés, et le score est toujours affiché avec sa **complétude** (« 84 % calculé sur 71 % des critères »).

## Lancer le projet (une commande)

Prérequis : **Docker** (Docker Desktop) uniquement. Node, PostgreSQL et tous les packages sont installés dans les conteneurs au premier build — rien à installer manuellement.

> **Windows uniquement — étape préalable obligatoire.** Avant même d'installer/lancer Docker Desktop, activez la plateforme de machine virtuelle de Windows (PowerShell **administrateur**) : c'est elle qui permet à Docker de tourner sous WSL2 sur Windows. Redémarrez si Windows le demande.
>
> ```powershell
> Enable-WindowsOptionalFeature -Online -FeatureName VirtualMachinePlatform
> ```

```bash
git clone <ce dépôt>
cd target-scoring-ts
docker compose up --build
```

### Vérifier que les conteneurs tournent bien

Après le lancement, ouvrez **Docker Desktop → Containers** : les conteneurs du projet doivent y apparaître **en cours d'exécution** (point vert), et l'indicateur en bas à gauche de la fenêtre doit afficher **« Engine running »**. Si vos conteneurs ne s'affichent pas, ils ne tournent pas (encore) : vérifiez que le moteur a bien démarré — son démarrage prend en général 30 secondes à 2 minutes, jusqu'à ~5 minutes au tout premier lancement (création de l'environnement WSL2). L'erreur `failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine` signifie simplement que le moteur n'est pas encore prêt : attendez le statut « Engine running », puis relancez la commande. Si `docker` est « introuvable » dans un terminal ouvert avant l'installation, fermez-le et rouvrez-le (le PATH n'est pris en compte que par les nouveaux terminaux).

![Conteneurs du projet en cours d'exécution dans Docker Desktop](docs/docker-desktop-containers.png)

Puis :

| Service | URL |
|---|---|
| Frontend Next.js | http://localhost:3000 |
| API NestJS | http://localhost:4000 |
| Documentation Swagger | http://localhost:4000/api/docs |
| Registre fictif (source externe) | http://localhost:4001/registre/444444444 |

Au premier démarrage, l'API applique les migrations Prisma, puis importe automatiquement `apps/api/data/targets.csv` (les 5 cibles fictives de l'énoncé) et calcule leurs scores.

### Comptes de démonstration

| Entité | Jeton (en-tête `Authorization: Bearer …`) |
|---|---|
| Horus | `horus-token-poncelet` |
| Strong | `strong-token-poncelet` |

Sur le frontend, le sélecteur **Horus / Strong** en haut à droite bascule d'entité (jeton stocké dans `localStorage`). Le contrôle d'accès est fait **côté serveur** : un appel direct à l'API sur une cible d'une autre entité est refusé (403), pas seulement masqué dans l'UI.

### Arrêter / repartir de zéro

```bash
docker compose down        # arrête les conteneurs (données conservées)
docker compose down -v     # arrête et supprime la base (re-seed au prochain démarrage)
```

## Fonctionnement

### Notation

| Critère | Poids | Correspond si |
|---|---|---|
| Chiffre d'affaires | 30 | entre 500 k€ et 2 M€ |
| Effectif | 20 | entre 5 et 30 salariés |
| Code NAF | 25 | commence par 62 ou 63 |
| Région | 15 | Grand Est |
| Résultat net | 10 | positif |

- `score = Σ poids des critères qui correspondent ÷ Σ poids des critères connus × 100`
- `complétude = Σ poids des critères connus ÷ Σ poids de tous les critères × 100`
- Tous les critères inconnus → score **`null`** (pas 0 %) et complétude 0 %.
- Poids et seuils modifiables via `PATCH /scoring-params` ou la page « Paramètres de notation » du frontend — aucune modification de code.

Chaque critère a un statut : `correspond`, `ne correspond pas`, **`inconnu`** (donnée vide, jamais récupérée) ou **`indisponible`** (le registre a été interrogé et a échoué). Dans ce dernier cas, le score l'indique (« Score incomplet : source indisponible ») et les critères concernés sont exclus du dénominateur.

### Historique des calculs

Chaque calcul est enregistré dans `score_calculations` avec un **snapshot complet de ses entrées** (valeurs + origine + date de chaque valeur) et des **paramètres utilisés** (poids, seuils), ainsi que le détail par critère et le déclencheur (`import`, `enrichment`, `manual`, `params_change`, …). Un calcul passé peut donc être rejoué à l'identique même après une modification des poids : on ré-applique la fonction pure de notation aux deux snapshots.

### Permissions par entité

Un garde NestJS résout l'entité depuis le jeton fixe, puis **toutes** les requêtes sont filtrées côté serveur par cette entité (liste, détail, import, enrichissement, recalcul). Accès à une cible d'une autre entité → `403 Forbidden` ; cible inexistante → `404`.

### Source externe : le registre fictif

`GET /registre/{siren}` (service séparé, `apps/registre`, zéro dépendance) renvoie l'effectif et le résultat net. Il peut tomber en panne de façon déterministe :

- variable d'environnement `REGISTRE_FORCE_FAIL=true` (toutes les requêtes en 503),
- `GET /registre/{siren}?fail=1` ou en-tête `x-simulate-failure: 1` (une requête),
- `REGISTRE_RANDOM_FAIL_RATE=0.2` (aléatoire, désactivé par défaut).

Côté API, l'enrichissement :

- ne complète **que les données vides** (jamais d'écrasement) ;
- conserve l'origine et la date de chaque valeur obtenue (`registre`, date de récupération) ;
- en cas de panne (timeout 2,5 s, 503, 404), **ne bloque pas le reste de l'application** : la tentative échouée est enregistrée, les champs encore vides passent en `indisponible`, et le score est recalculé sur les critères connus.

Dans l'UI, la case « Simuler une panne du registre » du volet de détail permet de démontrer ce comportement en un clic.

## API REST

Documentée en OpenAPI sur http://localhost:4000/api/docs (Swagger UI). Tous les endpoints ci-dessous sauf `/health` exigent un jeton.

| Méthode | Route | Description |
|---|---|---|
| `GET` | `/health` | État de l'API |
| `GET` | `/targets` | Cibles de l'entité, triées par score décroissant (scores `null` en dernier), avec score, complétude et alerte « source indisponible » |
| `GET` | `/targets/:id` | Détail : statut, valeur et origine de chaque critère + dernier calcul |
| `POST` | `/targets/import` | Import CSV (`multipart/form-data`, champ `file`) ; seules les lignes de l'entité de l'appelant sont importées, upsert par SIREN |
| `POST` | `/targets/:id/enrich` | Enrichir depuis le registre (`?fail=1` simule une panne) puis recalculer |
| `POST` | `/targets/:id/recalculate` | Recalculer une cible avec les paramètres actuels |
| `POST` | `/targets/recalculate-all` | Recalculer toutes les cibles de l'entité |
| `GET` | `/scoring-params` | Poids et seuils actuels |
| `PATCH` | `/scoring-params` | Modifier poids/seuils ; toutes les cibles sont recalculées (les anciens calculs gardent leur snapshot) |

Exemples :

```bash
curl -H "Authorization: Bearer horus-token-poncelet" http://localhost:4000/targets
curl -X POST -H "Authorization: Bearer horus-token-poncelet" http://localhost:4000/targets/4/enrich?fail=1
curl -X PATCH -H "Authorization: Bearer horus-token-poncelet" -H "Content-Type: application/json" \
  -d '{"poidsChiffreAffaires": 40}' http://localhost:4000/scoring-params
```

## Frontend

Next.js (App Router), interface volontairement simple et classique, type outil métier :

- tableau des cibles de l'entité connecté, trié par score, score toujours affiché avec sa complétude (« 100 % calculé sur 70 % des critères » + barre de complétude) ;
- un clic ouvre un **volet latéral** détaillant chaque critère : statut (correspond / ne correspond pas / inconnu / indisponible), valeur, origine et date ;
- boutons **Enrichir depuis le registre**, **Recalculer**, **Recalculer toutes les cibles**, **Importer un CSV** ;
- page **Paramètres de notation** pour modifier poids et seuils sans toucher au code.

## Structure du dépôt

```
docker-compose.yml        # db + registre + api + web, `docker compose up --build`
apps/
  api/                    # NestJS + Prisma + PostgreSQL
    prisma/schema.prisma  # targets, scoring_params, score_calculations
    prisma/migrations/    # migration initiale
    data/targets.csv      # les 5 cibles fictives de l'énoncé (seed)
    src/
      scoring/            # fonction pure de notation + tests
      auth/               # garde d'entité (jetons démo) + décorateur
      targets/            # service + contrôleur (import, enrich, recalcul, params)
  registre/               # service fictif de registre (Node http, zéro dépendance)
  web/                    # Next.js (tableau + volet de détail + paramètres)
```

## Tests

```bash
cd apps/api && npm test
```

10 tests Jest, sans base de données (Prisma est remplacé par un faux en mémoire dans les tests de service) :

- **Notation** (`scoring.spec.ts`) : critère qui correspond / ne correspond pas, renormalisation sur les critères connus (cas « Beta Conseil » : 58 % calculé sur 60 %), **tous les critères inconnus → score `null`**, distinction `indisponible`/`inconnu` exclue du dénominateur, provenance registre conservée, seuils modifiés pris en compte.
- **Permissions** (`targets.service.spec.ts`) : accès à une cible d'une autre entité refusé (`ForbiddenException` → 403) en lecture, recalcul et enrichissement ; la liste ne contient que les cibles de l'entité appelante.
- **Source en panne** : enrichissement avec registre en 503 → critères concernés en `UNAVAILABLE`, score recalculé sur les critères connus et indicateur « incomplet » positionné ; enrichissement nominal → seules les valeurs vides sont complétées, avec origine `registre` et date.

Pour lancer l'API hors Docker il faut un PostgreSQL local (`DATABASE_URL`) : `npx prisma migrate deploy && npm run start:dev` dans `apps/api`. Les tests unitaires, eux, n'en ont pas besoin.

## Choix techniques

- **Fonction pure de notation** (`computeScore`) séparée de la persistance : testable sans base, réutilisable pour rejouer les calculs historiques, et c'est elle qui garantit la règle « inconnu ≠ ne correspond pas ».
- **Snapshots JSONB** (entrées + paramètres) à chaque calcul : l'historique reste fidèle même si les poids changent ensuite ; pas besoin de versionner les tables de paramètres.
- **`indisponible` après tentative échouée uniquement** : avant toute tentative, un champ vide est `inconnu`. Le statut de la dernière tentative est persisté sur la cible pour que l'affichage survive à un redémarrage.
- **Registre en service séparé** (même repo, `node:http` natif) plutôt qu'un endpoint du même processus : la panne est réelle (HTTP, timeout, connectivité) et simulable de façon déterministe pour la démo et les tests.
- **Prisma** plutôt que TypeORM : schéma lisible, migration SQL versionnée, typage fort — adapté à la taille de l'exercice.
- **Paramètres globaux au groupe** : les poids sont partagés par Horus et Strong ; les modifier recalcule toutes les cibles (conséquence système d'une configuration globale), sans jamais exposer les données d'une entité à l'autre.
- Authentification réduite à deux jetons fixes, comme autorisé par l'énoncé ; tout le reste (filtrage, refus d'accès) est du vrai contrôle d'accès serveur.

## Avec plus de temps

- Authentification réelle (JWT/OIDC, utilisateurs en base, rôles admin/lawyer/analyste, audit des accès).
- Paramètres de notation **par entité** ou par mandat client, avec versionnage explicite.
- File d'attente (BullMQ/Redis) pour l'enrichissement en masse et les recalculs, avec progression visible dans l'UI.
- Cache et déduplication des appels registre, circuit breaker sur la source externe.
- Import CSV asynchrone avec rapport d'erreurs ligne par ligne téléchargeable.
- Tests E2E complets (API + DB réelle via Testcontainers), CI (lint, tests, build Docker).
- Édition inline des valeurs d'une cible, historique des modifications de valeurs (qui/quand/ancienne valeur).

## Questions bonus

### Enrichir 50 000 cibles sans bloquer l'API ni dépasser les limites de la source

1. **Ne jamais enrichir dans la requête HTTP.** `POST /enrichments` créerait un **job asynchrone** (BullMQ sur Redis, ou table PG + worker) et répondrait `202 Accepted` avec un identifiant de suivi ; un endpoint de statut/progression permettrait de suivre l'avancement. L'API reste réactive.
2. **Respecter les limites de la source** : token bucket / rate limiter côté worker (ex. plafond concurrent et débit configurables), concurrence bornée, respect des en-têtes `Retry-After`.
3. **Backoff exponentiel + jitter** sur les 503/timeout, compteur de tentatives, puis **dead-letter queue** pour les échecs répétés (avec alerte), plutôt qu'un retry infini.
4. **Idempotence et déduplication** : clé d'unicité sur le SIREN, enrichissement « ne remplir que les vides » déjà en place ; un même SIREN n'est jamais demandé deux fois en parallèle. Cache (Redis ou table dédiée avec TTL) des réponses du registre pour ne pas re-solliciter la source.
5. **Circuit breaker** : si la source échoue massivement, le worker met les jobs en pause et sonde périodiquement la santé (`GET /health`) avant de reprendre.
6. **Traitement par lots** : jobs paginés (ex. 500 cibles), journalisation des provenances comme aujourd'hui, recalcul des scores dans la même transaction que l'écriture des valeurs enrichies, observabilité (métriques de débit, taux d'erreur, temps de traitement).

### Intégrer une note d'activité classée par IA sans fausser le score avant validation humaine

1. **Séparer la proposition de la validation** : la note IA est stockée comme une *valeur proposée* (provenance `ia`, date, modèle/version, score de confiance, extrait du site web utilisé), avec un statut `pending_validation`. Elle n'alimente **pas** le champ utilisé par le calcul tant qu'elle n'est pas validée.
2. **Le calcul ignore les valeurs non validées** : le critère concerné reste `inconnu` (ou garde sa valeur validée précédente) dans le calcul officiel ; la complétude n'est pas gonflée par une donnée non fiable. On peut afficher la suggestion dans l'UI avec un badge distinct (« Suggestion IA — non validée, confiance 72 % »), jamais mélangée aux valeurs confirmées.
3. **Validation humaine explicite** : un analyste accepte / corrige / rejette la proposition. L'acceptation crée la valeur validée (provenance conservée : `ia`, validée par X le …), déclenche un recalcul versionné avec snapshot, et l'historique garde la trace proposition → décision.
4. **Traçabilité et qualité** : journaliser les désaccords humain/IA pour mesurer la précision du modèle, fixer des seuils de confiance (au-dessus de X, validation en un clic ; en dessous, relecture systématique), et permettre de retirer une valeur validée (retour à `inconnu` + recalcul).
