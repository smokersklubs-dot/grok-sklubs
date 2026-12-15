# Écritures externes dans le Workflow Studio — design à valider

Statut : **proposition, aucun code écrit.** Ce document décrit une nouvelle fonctionnalité. Le périmètre actuel
(CLAUDE.md, FIN03) n'en autorise aucune : rien n'est implémenté sans un ordre explicite du propriétaire.

## 1. Objectif et non-objectifs

Permettre à un workflow planifié d'**écrire** dans un service externe (envoyer un e-mail, poster un message Slack,
créer un événement, appeler un POST/PUT d'un connecteur HTTP, un outil MCP non destructif), **sans jamais** agir sans
accord humain explicite sur l'action exacte, ni la rejouer, ni la déclarer réussie quand son résultat est inconnu.

Hors périmètre de la V1 : actions destructives (suppression, révocation, paiement), écritures en boucle ou en lot,
écriture déclenchée par un agent IA du graphe, nouveau connecteur, nouvelle dépendance, dépense.

## 2. Ce qui existe déjà et qu'on réutilise (pas de second moteur)

| Besoin | Mécanisme existant | Fichier |
|---|---|---|
| Identité d'une action | `actionHash(tool, args)`, JSON canonique | `agent/executions.ts` |
| Approbation liée à l'action, à usage unique | approbation consommée une fois (`approvals.consume`) | `agent/executions.ts`, `store.ts` |
| Réservation avant écriture | `executions.begin` (statut `running`) → `done` / `failed` / `uncertain` | `agent/executions.ts` |
| Résultat inconnu = jamais rejoué | `outcomeUnknown`, `markUncertain`, carte « Est-ce passé ? » | `agent/executions.ts` |
| Reprise après redémarrage | `sweepUncertain` au démarrage | `agent/executions.ts` |
| Approbation qui attend le propriétaire | cartes en attente, `parkApproval` | `agent/approval-wait.ts` |
| Chaîne autorisation → liaison → exécution | `authorize` → `bindCall` → `runReserved` | `agent/universal-read-dispatch.ts` |
| Règles du propriétaire (`needs_approval`, `blocked`) | `policies` | `store.ts` |

Le nœud d'écriture n'invente ni statut, ni table de réservation, ni circuit d'approbation : il appelle cette chaîne.

## 3. Le nœud `connector_write`

Même forme que `connector_read` (déjà livré), avec un type distinct :

```
operation: { kind: "connector_write", capability_id, schema_hash, input: <modèle d'arguments> }
```

- **Épinglage** : l'opération doit être déclarée `write-declared`. `destructive-declared` et `unknown` sont refusés à
  l'épinglage. Le `schema_hash` est vérifié comme pour les lectures : un contrat modifié refuse l'exécution.
- **Arguments** : un modèle où chaque champ est soit une **valeur fixe**, soit une **référence** à la sortie d'un nœud
  (`/chemin`). Aucune évaluation de code, aucun appel de modèle.
- **Position** : un seul nœud d'écriture par exécution en V1, placé après toutes les lectures. Pas de boucle.
- **Exigence d'épinglage** : le graphe doit se terminer par un rapport après l'écriture, pour que le reçu dise ce qui
  s'est passé.

## 4. Déroulement d'une exécution (V1 : une approbation par exécution)

1. Le planificateur lance la routine ; le moteur évalue le graphe (lectures épinglées comprises) jusqu'au nœud d'écriture.
2. Le moteur **résout les arguments exacts** et calcule `actionHash`. Il n'écrit rien.
3. Il crée une **approbation en attente** liée à ce hash : une carte montre le service, l'opération, les arguments
   résolus (champs issus de données externes **surlignés** : destinataire, texte, montant) et la routine d'origine.
4. L'exécution se termine à l'état **`awaiting_approval`** : ni succès, ni échec. Le reçu le dit.
5. Le propriétaire répond depuis la carte :
   - **Refuser** → état `refused`, rien n'est écrit, aucune relance.
   - **Approuver** → le moteur lance **cette action exacte** par la chaîne existante : `executions.begin` (réservation),
     appel, puis `done` / `failed`. Si le résultat est inconnu (délai, coupure, redémarrage) → **`uncertain`**, carte
     « Est-ce passé ? », **jamais de relance automatique**.
   - **Sans réponse** → l'approbation expire (durée à fixer, proposition : 24 h). Rien n'est écrit.
6. L'approbation n'est valable que pour ce hash : si les données changent au prochain cycle, les arguments changent,
   le hash change, il faut une nouvelle approbation. Une approbation ne sert **qu'une fois**.

Le reçu et l'historique n'emploient « réussi » que pour `done`. `uncertain`, `refused`, `expired` et `awaiting_approval`
ont chacun leur libellé. Aucun ne compte comme un succès.

## 5. Garde-fous (tous testables hors ligne)

- **Aucune exécution sans approbation en V1.** Le chemin « sans carte » n'existe pas dans cette version.
- **Données externes non fiables** : les arguments dérivés d'une lecture sont marqués comme tels sur la carte. Aucun
  texte lu n'est interprété comme instruction : le graphe est déterministe, sans modèle.
- **Ni destructif, ni lot** : refus à l'épinglage ; un seul appel par exécution.
- **Plafonds par routine** : au plus N cartes en attente et M écritures par jour (valeurs à fixer) ; au-delà, la
  routine se met en pause et le propriétaire en est informé.
- **Interrupteurs** : mettre la routine en pause, désactiver les apps du bot ou bloquer l'outil par règle
  (`blocked`) stoppe toute écriture, y compris une approbation déjà donnée mais pas encore exécutée.
- **Clé d'idempotence** transmise au service quand son API l'accepte, pour réduire le risque d'un doublon après un
  résultat incertain. Elle ne remplace pas la règle « jamais de relance automatique ».
- **Isolation** : l'approbation, la carte et le résultat n'existent que pour le compte propriétaire (matrice
  d'isolation étendue aux nouvelles routes).
- **Données SKLUBS** : aucune donnée propre à SKLUBS dans les tests ; données fictives et faux services locaux seulement.
- **Journal** : chaque étape (carte créée, approuvée, refusée, expirée, exécutée, incertaine) est journalisée sans
  stocker la charge utile brute.

## 6. Évolution possible (V2, non demandée)

Pré-autorisation d'une action **à arguments entièrement fixes** (aucune donnée externe dedans), avec plafond d'usage
et date de fin, approuvée une fois à l'activation. À n'étudier qu'après la V1 qualifiée.

## 7. Plan de tests (faux services locaux uniquement)

1. Écriture sans approbation : jamais exécutée ; état `awaiting_approval` ; 0 appel.
2. Approbation → exactement 1 appel ; approbation consommée ; second usage refusé.
3. Données modifiées après la carte : hash différent, l'ancienne approbation ne s'applique pas.
4. Refus et expiration : 0 appel, état dédié, aucun « succès ».
5. Coupure pendant l'appel, redémarrage du processus : `uncertain`, 0 relance, carte « Est-ce passé ? ».
6. Erreur 5xx du service : `failed` ou `uncertain` selon le cas, jamais de relance.
7. Outil destructif ou `unknown` : refusé à l'épinglage.
8. Contrat modifié, règle `blocked`, apps désactivées, routine en pause : 0 appel, même avec approbation en attente.
9. Plafonds : dépassement → pause de la routine, 0 écriture supplémentaire.
10. Isolation entre comptes sur les nouvelles routes ; SSRF sur un connecteur HTTP d'écriture visant le réseau privé.
11. Interface : carte lisible à 390 / 768 / 1440 px, champs externes surlignés, boutons d'au moins 32 px.

## 8. Étapes de livraison

| Étape | Contenu | Preuve attendue |
|---|---|---|
| W0 | Valider ce design (questions ci-dessous) | réponse du propriétaire |
| W1 | Serveur : nœud, épinglage, état `awaiting_approval`, liaison à l'approbation, reçu | tests 1–9 verts |
| W2 | Interface : carte d'approbation, éditeur du nœud, libellés français | captures Chromium + test i18n |
| W3 | Qualification indépendante (Codex), puis réception design (Claude Design) | rapport sans bloquant |

Chaque étape reste sur la branche commune, sans fusion dans main ni déploiement sans ordre explicite.

## 9. Décisions demandées au propriétaire

1. Feu vert pour sortir du périmètre FIN03 et développer cette fonctionnalité ?
2. Une approbation **à chaque exécution** en V1 (recommandé), ou la pré-autorisation (V2) tout de suite ?
3. Services visés en premier : HTTP POST générique, MCP non destructif, apps intégrées (Gmail, Slack) ?
4. Durée d'expiration d'une carte (24 h proposé) et plafonds N/M ?
5. Un seul nœud d'écriture par exécution en V1 : acceptable ?
6. Qui valide la carte d'approbation côté design : Claude Design, avant le développement ?
