# Routine « Paiement Stripe »

Ton bot se réveille quand Stripe lui dit quelque chose d'important, et seulement à ce moment-là :

- **un paiement réussit** (à partir d'un montant que tu choisis, par exemple 1 000 €) ;
- **un abonnement est résilié** ;
- **une facture n'est pas payée** (à partir d'un montant, si tu veux).

## Le créer en une phrase

Dans la discussion, écris par exemple : « Si un client paie plus de 1 000 €, préviens-moi ». Le bot crée la routine
(outil `routine_create`, genre `stripe`, `stripe_event: payment`, `min_amount: 1000`, `currency: eur`) et te donne
l'adresse à coller dans Stripe.

Ou à la main : Réglages du bot → Routines → « Quand Stripe… (paiement, abonnement, facture) ». Choisis l'événement, le
montant et la devise, écris ce que doit faire le bot, puis « Créer la routine Stripe ».

## L'étape à faire dans Stripe (une seule fois)

1. Dans le tableau de bord Stripe : **Développeurs → Webhooks → Ajouter une destination** (« Add destination »).
2. Colle **l'adresse de la routine** (Réglages du bot → Routines → la routine → « Copier »).
3. Coche **un seul événement** :

   | Dans Sklubot | Événement Stripe |
   |---|---|
   | Un paiement réussit | `payment_intent.succeeded` |
   | Un abonnement est résilié | `customer.subscription.deleted` |
   | Une facture n'est pas payée | `invoice.payment_failed` |

4. Stripe affiche la **clé de signature** de la destination (elle commence par `whsec_`). Copie-la, puis dans la
   routine : « Coller la clé du service » → colle → « Enregistrer la clé ».

Tant que cette clé n'est pas collée, **tous les appels sont refusés** (même signés) : personne ne peut réveiller ton bot
en se faisant passer pour Stripe. « Envoyer un exemple » le montre aussi.

Aide de Stripe : [webhooks](https://docs.stripe.com/webhooks), [vérifier la signature](https://docs.stripe.com/webhooks#verify-manually),
[liste des événements](https://docs.stripe.com/api/events/types).

## Ce que Sklubot vérifie à chaque appel

- **La signature** (`Stripe-Signature`, à 5 minutes près), avec la clé collée. Une nouvelle clé garde l'ancienne valable
  24 heures.
- **Le même événement envoyé deux fois** (Stripe réessaie quand il n'a pas eu de réponse) : traité une seule fois.
- **Le type d'événement**, **la devise** et **le montant** : un paiement de 990 € pour un seuil de 1 000 €, une autre
  devise ou un autre événement sont **ignorés** (Stripe reçoit quand même une réponse « ok », il ne réessaie pas) et
  notés dans « Appels refusés ou ignorés » avec la raison.

Le montant se lit dans l'unité de la devise : Stripe envoie des centimes pour l'euro, des yens entiers pour le yen
(devises sans décimales, [liste de Stripe](https://docs.stripe.com/currencies#zero-decimal)). Sklubot fait la conversion :
tu écris toujours « 1000 » pour 1 000 €.

## Pour les développeurs

- Serveur : `server/src/stripetrigger.ts` (table `hook_stripe`, routes `GET/PUT /routines/:id/hook/stripe`,
  `POST /bots/:id/routines/stripe`, outil `routine_create` genre `stripe` dans `server/src/agent/tools-routines.ts`), branché dans `POST /hooks/:token`
  (`server/src/hookroutes.ts`) après la signature (`server/src/hooktrust.ts`).
- Interface : `web/src/components/StripeTrigger.tsx` (création, et réglages dans la protection du webhook,
  `HookSecurity.tsx`).
- Tests : `server/test/stripe-trigger.test.ts` ; `server/test/isolation.test.ts` (le vrai jeton d'une routine Stripe sans
  signature est refusé, 401).
