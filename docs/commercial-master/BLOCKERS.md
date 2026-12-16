# Blocages et décisions

- Version déployée et configuration commerciale réelles non vérifiées.
- ~~Paiement récurrent non implémenté dans l'adaptateur inspecté~~ (constat historique, antérieur au 14/12/2026); qualification sandbox à planifier sous autorisation.
  - **Mise à jour du 16/12/2026 (main `e725fc7a`) : CODED_NOT_TESTED en conditions réelles.** Les abonnements Paddle récurrents sont codés (`server/src/billing/subscriptions.ts:64` `startSubscriptionCheckout`, événements dans `server/src/billing/subscription-events.ts`, routes enregistrées par `server/src/hostedroutes.ts:107`), introduits par le commit `c7e971a8` (14/12). Ils sont **désactivés par défaut** : `subscriptionsOn()` exige `PADDLE_SUBSCRIPTIONS=1`, les clés Paddle et un produit d'abonnement (`server/src/billing/subscriptions.ts:33`). Les 21 tests de `server/test/paddle-subscriptions.test.ts` (premier test ligne 76) réussissent hors ligne, avec un faux Paddle, dans la [CI de `e725fc7a`](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/49865139666) (PASS_LOCAL). **Jamais testés en sandbox Paddle** ; configuration de production non vérifiée. Restent : compte Paddle sandbox, recette en préprod (achat, renouvellement, annulation, remboursement) et décision du propriétaire sur la vente d'abonnements en V1 ([audit du 16/12](../release/AUDIT-SORTIE-2026-12-16.md), sections A3 et B5).
- Barèmes, coûts d'infrastructure, capacité et limites à mesurer et faire valider.
- Réconciliation des branches et qualification indépendante à réaliser.
- DeepSeek Harness doit être lancé dans un environnement ayant accès au dépôt; ce dossier ne déclenche pas son exécution.
- Ne pas consigner ici de secrets, données clients ou informations sensibles.
