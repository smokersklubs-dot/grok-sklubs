# Conditions générales de vente — Sklubot (service hébergé)

> **Brouillon — à faire relire par un juriste avant publication.**
> Rédigé d'après le fonctionnement réel du code (`main`, commit `16db5a0`, fichiers `server/src/billing/*`,
> `server/src/credits.ts`, `server/src/hosted.ts`). Les points marqués `[À COMPLÉTER : …]` relèvent d'une décision
> du propriétaire ou d'un conseil juridique/comptable. Aucun prix, aucune certification et aucune garantie n'ont été inventés.
> Le service actuellement servi (`/cgu`) affiche des CGU et CGV réunies ; ce document les détaille pour relecture.

## 1. Objet et champ d'application

Les présentes conditions générales de vente (« CGV ») régissent la souscription aux offres payantes du service
hébergé Sklubot (le « Service ») et l'achat de crédits d'intelligence artificielle (« crédits IA »), édités par
[À COMPLÉTER : raison sociale] (l'« Éditeur », voir les [mentions légales](MENTIONS-LEGALES.md)). Elles complètent les
[conditions générales d'utilisation](CGU.md). Elles s'appliquent aux clients consommateurs et non professionnels ;
[À COMPLÉTER : préciser si les professionnels sont acceptés et, si oui, les clauses qui leur sont propres].

## 2. Paddle, revendeur et vendeur officiel

Les paiements en ligne sont réalisés par l'intermédiaire de Paddle
([À COMPLÉTER : dénomination exacte de l'entité Paddle, ex. Paddle.com Market Limited]), qui agit comme revendeur
et vendeur officiel (« merchant of record ») :

- Paddle vend en son nom les crédits IA et, lorsqu'ils sont ouverts, les abonnements mensuels ; il encaisse le
  paiement, émet la facture et collecte la TVA ou la taxe applicable ;
- l'achat est également soumis aux conditions d'achat de Paddle, présentées dans la fenêtre de paiement, que le
  client accepte avant de payer ;
- le paiement se fait dans la fenêtre sécurisée de Paddle (page `/paiement` du Service, qui charge le script de Paddle).
  L'Éditeur ne reçoit pas les données de la carte bancaire utilisée pour ce paiement.

[À COMPLÉTER / À VÉRIFIER PAR LE JURISTE : articulation exacte entre les présentes CGV et les conditions de Paddle
— lequel des deux textes prime pour le remboursement et la rétractation.]

## 3. Offres

Les offres, leur contenu et leurs limites (nombre de bots, de routines, budget IA, ordinateur virtuel…) sont décrits
sur la page **Tarifs** (`/tarifs`) au jour de la souscription. Les offres actuellement configurées par défaut dans le
logiciel sont :

- **Gratuit** : sans paiement, avec un budget IA mensuel limité ;
- **Tout inclus** : abonnement payant ; les clés d'IA du Service et un budget IA mensuel sont compris dans le prix ;
- **J'apporte ma clé** : abonnement payant ; seules les propres clés d'API du client sont utilisées et son fournisseur
  d'IA le facture directement, selon ses propres conditions.

Noms, contenus et prix sont réglables par l'Éditeur : [À COMPLÉTER : liste définitive des offres publiées].

## 4. Prix

Les prix sont indiqués en euros, [À COMPLÉTER : TTC / HT], sur la page Tarifs et dans la fenêtre de paiement de Paddle,
qui affiche le montant définitif, taxes comprises, avant confirmation. Le prix applicable est celui affiché au moment
de la commande. [À COMPLÉTER : règles de modification de prix d'un abonnement en cours et délai de prévenance.]

## 5. Essai gratuit

Les offres payantes commencent par une période d'essai de **[À COMPLÉTER : nombre de jours — valeur par défaut du
logiciel : 14 jours]**, avec un budget IA plafonné pendant l'essai ([À COMPLÉTER : montant — valeur par défaut : 2 €]).
Aucun moyen de paiement n'est demandé pour l'essai. À son terme, l'accès à l'offre payante continue seulement si un
paiement la couvre ; sinon le compte passe en retard de paiement (article 8).

## 6. Abonnement mensuel

- **Souscription** : dans Réglages → Mon abonnement, le client choisit l'offre et doit confirmer expressément le
  montant mensuel et le renouvellement automatique avant d'être dirigé vers Paddle. Seule la confirmation du paiement
  reçue de Paddle ouvre les droits.
- **Durée et renouvellement** : abonnement mensuel, renouvelé automatiquement chaque mois jusqu'à résiliation.
  [À COMPLÉTER : sans engagement / engagement minimal.]
- **Résiliation par le client** : à tout moment depuis le lien de gestion de l'abonnement fourni dans Réglages → Mon
  abonnement (portail de Paddle) [À COMPLÉTER : et/ou par e-mail à l'adresse de contact]. Une résiliation programmée
  en fin de période conserve l'accès payé jusqu'à la fin de la période déjà réglée ; la résiliation effective
  suspend l'offre payante. Aucune somme n'est due pour les périodes suivantes.
- **Paiement en attente** : un paiement d'abonnement commencé mais non réglé peut être annulé depuis la même page.

> Note pour relecture : dans le code, l'abonnement mensuel Paddle n'est actif que si l'opérateur l'a activé
> explicitement (`SKLUBOT_PADDLE_SUBSCRIPTIONS=1`) après une recette en environnement de test. Tant qu'il ne l'est pas,
> les offres payantes sont réglées selon des modalités manuelles : [À COMPLÉTER : moyen de paiement et facturation
> hors Paddle, ou suppression de cette possibilité].

## 7. Crédits IA prépayés

- Des recharges de crédits IA (montants proposés par défaut : 5 €, 10 €, 20 € — [À COMPLÉTER : montants publiés])
  permettent de continuer à utiliser les modèles d'IA du Service au-delà du budget mensuel inclus.
- Les crédits sont ajoutés au compte dès que Paddle confirme le paiement, une seule fois par transaction.
- Les crédits sont consommés en fonction de l'usage réel des modèles d'IA, convertis en euros
  ([À COMPLÉTER : méthode de conversion et d'estimation affichée au client ; le logiciel utilise un taux USD → EUR et
  des estimations réglés par l'opérateur]).
- Durée de validité des crédits : [À COMPLÉTER : illimitée tant que le compte existe / durée — le code n'en impose aucune].
- Sort des crédits non utilisés à la suppression du compte : [À COMPLÉTER : le code supprime le compte et ses données
  ; aucun remboursement automatique des crédits restants n'est prévu].

## 8. Défaut de paiement et suspension

En l'absence de paiement à l'échéance (fin d'essai ou renouvellement), le compte passe « en retard de paiement »
pendant **[À COMPLÉTER : nombre de jours — valeur par défaut : 7 jours]**, puis il est suspendu. Un compte suspendu
est en lecture seule : le client peut toujours se connecter, consulter ses données, les exporter et supprimer son
compte ; les bots et routines sont arrêtés. Le règlement de la somme due rétablit l'offre.

## 9. Droit de rétractation

Le client consommateur dispose d'un délai de quatorze (14) jours à compter de la souscription d'un abonnement ou de
l'achat de crédits pour se rétracter, sans avoir à motiver sa décision (articles L221-18 et suivants du Code de la
consommation), en adressant une déclaration dénuée d'ambiguïté à [À COMPLÉTER : adresse e-mail de contact] ou via
[À COMPLÉTER : formulaire / procédure Paddle].

- Si le client demande expressément que le service commence avant la fin du délai, il doit payer un montant
  proportionnel au service fourni jusqu'à la communication de sa rétractation (article L221-25).
- [À VÉRIFIER PAR LE JURISTE : application éventuelle de l'exception de l'article L221-28 (contenu numérique /
  service pleinement exécuté) aux crédits IA déjà consommés. **Le parcours de paiement actuel ne recueille ni la
  demande expresse d'exécution immédiate ni la renonciation au droit de rétractation** : sans ce recueil, l'exception
  ne peut pas être invoquée.]
- [À COMPLÉTER : modèle de formulaire de rétractation (annexe obligatoire), modalités et délai de remboursement
  (14 jours au plus), moyen de remboursement.]

## 10. Remboursements

- Les remboursements sont émis par Paddle, sur le moyen de paiement utilisé. [À COMPLÉTER : politique de
  remboursement de l'Éditeur au-delà du droit légal de rétractation — cas, délais, procédure de demande.]
- Après un remboursement ou une contestation bancaire approuvés par Paddle sur un achat de crédits, les crédits
  correspondants encore disponibles sont retirés du compte ; ceux déjà consommés ne sont pas recrédités ni redemandés
  automatiquement.

## 11. Facturation

Les factures sont émises par Paddle et envoyées à l'adresse e-mail saisie lors du paiement. [À COMPLÉTER : accès aux
factures depuis le portail Paddle ; mentions propres aux clients professionnels.]

## 12. Garanties légales, réclamations et médiation

Le client consommateur bénéficie de la garantie légale de conformité des contenus et services numériques (articles
L224-25-1 et suivants du Code de la consommation). Réclamations : [À COMPLÉTER : adresse e-mail de contact]. En cas de
litige non résolu, recours gratuit au médiateur de la consommation : [À COMPLÉTER : médiateur]. Plateforme européenne
de règlement en ligne des litiges : [À VÉRIFIER PAR LE JURISTE : mention encore requise ou non à la date de publication].

## 13. Droit applicable

Droit français. [À COMPLÉTER : juridiction compétente pour les professionnels ; pour les consommateurs, les règles
légales de compétence s'appliquent.]

## Annexe — modèle de formulaire de rétractation

[À COMPLÉTER : reproduire le modèle de l'annexe à l'article R221-1 du Code de la consommation, avec l'adresse de
l'Éditeur.]
