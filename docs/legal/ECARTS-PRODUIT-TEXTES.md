# Écarts entre le produit et les textes juridiques

> Relevé du 15/12/2026 sur `main` (commit `16db5a0`), pour le propriétaire et le juriste.
> « Écart » = ce que le code fait aujourd'hui diffère de ce qu'un texte publié devrait promettre, ou une obligation
> n'a pas de support dans le produit. Rien n'a été corrigé dans le code sur cette branche (périmètre FIN03 :
> stabilisation, pas de nouvelle fonctionnalité). Chaque correctif demande un lot séparé avec tests.

| # | Gravité | Écart | Preuve dans le code | Conséquence pour les textes |
|---|---|---|---|---|
| 1 | **Bloquant** | Le cryptogramme (CVC) des cartes confiées aux bots est **encore chiffré et conservé** dans le coffre, avec le numéro, l'expiration et le titulaire. La consigne reçue dit qu'il ne l'est plus ; aucune branche distante ne montre ce correctif. La conservation du CVC après autorisation est interdite par le standard PCI DSS. | `server/src/agent/payments.ts:14,25,50-65` ; `server/src/routes.ts:1898-1903` | Ne pas écrire « le CVC n'est pas conservé » avant le correctif. Les brouillons laissent un `[À COMPLÉTER]` à cet endroit. |
| 2 | ~~Bloquant~~ **Corrigé sur `claude/nuee-d-legal`** | *Correctif : en mode hébergé, `/confidentialite` et `/privacy` servent maintenant `hostedPrivacyPage` (`server/src/hostedpages.ts`), brouillon avec bandeau et champs `[À COMPLÉTER]` ; hors mode hébergé, la politique auto-hébergée reste servie ; test dans `server/test/hosted.test.ts`.* Avant : en mode hébergé, `/confidentialite` et `/privacy` servent la politique de l'installation **auto-hébergée** : elle dit que le responsable est « la personne qui gère ton serveur », ne cite aucun sous-traitant et affirme « aucun service de notification tiers » (faux dès que les notifications push passent par Apple/Google/navigateur). | `server/src/privacy.ts:1-74` ; `server/src/routes.ts:221-222` ; `server/src/push.ts:11-23` ; `server/src/nativepush-provider.ts:8` ; constat déjà noté dans `docs/MODE-HEBERGE.md:235-237` | Le brouillon `POLITIQUE-CONFIDENTIALITE.md` doit remplacer cette page en mode hébergé après relecture. |
| 3 | Important | L'export « Réglages → Compte → Exporter » ne contient pas les **fichiers** (envoyés ou produits, espaces de travail des bots) ni les données d'**abonnement/crédits**. Portabilité (art. 20 RGPD) partielle. | `server/src/routes.ts:1391-1409` | La politique annonce l'export tel qu'il est et signale le manque. |
| 4 | Important | Le **journal d'administration** (`admin_audit`) n'a pas de lien de suppression avec le compte et ne peut pas être modifié : la ligne d'inscription garde l'**e-mail** du client **après suppression du compte**, sans durée limite. Idem pour la ligne écrite au journal du propriétaire quand un compte non confirmé est purgé. | `server/src/migrations/004-hosted.ts:59-64` ; `server/src/hosted.ts:783` ; `server/src/publicsignup.ts:346-348` | Fixer une durée de conservation (ou pseudonymiser l'e-mail) et l'écrire dans la politique. |
| 5 | Important | L'acceptation des CGU n'enregistre **ni la version ni le texte** acceptés ; la seule trace (journal d'activité du compte) disparaît avec le compte. Pas de case distincte pour la politique de confidentialité (pas indispensable si la base légale est le contrat). | `server/src/hosted.ts:760-785` | Prévoir un numéro de version des CGU et sa conservation pour la preuve. |
| 6 | Important | Le parcours d'achat ne recueille **ni la demande d'exécution immédiate pendant le délai de rétractation, ni la renonciation** au droit de rétractation (contenu numérique / crédits consommés). | `server/src/billing/subscriptions.ts:73` (seule confirmation : montant et renouvellement) ; `server/src/credits.ts` | Sans ce recueil, les crédits restent rétractables 14 jours ; à trancher par le juriste avant d'ajouter une case. |
| 7 | Important | **Âge minimal incohérent** : le modèle de CGU exige la majorité (ou l'accord parental), la politique actuelle parle de 13 ans ; aucun contrôle d'âge à l'inscription. | `server/src/hostedpages.ts:107` ; `server/src/privacy.ts:35` | Décision du propriétaire puis alignement des textes. |
| 8 | Moyen | Les **sauvegardes** gardent les données d'un compte supprimé jusqu'à leur rotation (7 quotidiennes + 4 hebdomadaires par défaut) ; trois copies pré-migration sont gardées sur le serveur. | `server/src/autobackup.ts:3-13,484-485` ; `server/src/migrations/index.ts:137,161` | Écrit tel quel dans la politique ; confirmer le réglage réel en production. |
| 9 | Moyen | **Journal d'activité du compte** et sessions expirées : aucune purge automatique par durée. | `server/src/auth.ts:52` ; table `audit` | Fixer une durée ou l'écrire « tant que le compte existe ». |
| 10 | Moyen | Les **sous-traitants réels** dépendent des clés configurées en production (modèles d'IA, voix, recherche, SMTP, sauvegardes). Le code n'en fixe aucun ; aucun pays d'hébergement n'est écrit dans les documents. Les modèles gratuits via OpenRouter peuvent conserver ou utiliser les données pour l'entraînement si `FREE_DATA_COLLECTION=deny` / `FREE_ZDR=1` ne sont pas réglés. | `server/src/modelpresets.ts` ; `docs/DEPLOIEMENT.md:115-132` ; `server/src/accountmail.ts:5-11` | Le propriétaire dresse la liste effective avant publication. |
| 11 | Moyen | Le modèle de CGU servi à `/cgu` ne mentionne Paddle **que pour les crédits** ; les abonnements mensuels Paddle existent désormais (activables par `SKLUBOT_PADDLE_SUBSCRIPTIONS=1`). | `server/src/hostedpages.ts:108` ; `docs/MODE-HEBERGE.md:211-227` | Le brouillon `CGV.md` couvre les deux. |
| 12 | Faible | Aucune **procédure de signalement de contenus illicites** ni point de contact (règlement sur les services numériques) n'est prévu dans le produit. | — | `[À COMPLÉTER]` dans les CGU ; avis du juriste sur les obligations applicables. |
| 13 | Faible | Les conversations, souvenirs et fichiers **ne sont pas chiffrés au repos** au niveau applicatif (seuls les secrets le sont) ; base SQLite non chiffrée. | `server/src/db.ts:12` ; `server/src/datakey.ts:1-3` | Ne rien promettre de plus que « secrets chiffrés » ; préciser le chiffrement disque de l'hébergeur s'il existe. |

## Ce qui est conforme à ce que disent les brouillons

- Suppression de compte immédiate et en cascade, protégée tant qu'un abonnement en ligne est ouvert
  (`server/src/routes.ts:1369-1386`, `server/src/billing/subscriptions.ts:34-45`).
- Export de compte en JSON dans Réglages → Compte (`web/src/components/AppSettings.tsx:1225-1233`).
- Aucun outil de mesure d'audience ni traceur dans l'application web ; cookies strictement techniques.
- Mots de passe en scrypt, jetons stockés sous forme d'empreinte, secrets en AES-256-GCM, sauvegardes chiffrées `age`.
- Paddle encaisse en tant que vendeur officiel ; la page `/paiement` est la seule à charger un script tiers.
- Remboursement de crédits : retrait des crédits non consommés après approbation Paddle (`server/src/credits.ts:200-204`).
- Accord explicite pour chaque paiement par carte, avec plafonds (`server/src/agent/payments.ts:16-22`).
- Aucune mémoire collective inter-clients ; mémoire d'équipe limitée à l'espace (`server/src/teammemory.ts:1-20`).

## Sources

Fichiers lus pour les brouillons : `server/src/hostedpages.ts`, `server/src/privacy.ts`, `server/src/hosted.ts`,
`server/src/routes.ts`, `server/src/auth.ts`, `server/src/datakey.ts`, `server/src/agent/payments.ts`,
`server/src/billing/{paddle,subscriptions,subscription-events,provider}.ts`, `server/src/credits.ts`,
`server/src/publicsignup.ts`, `server/src/googlelogin.ts`, `server/src/newdevice.ts`, `server/src/twofactor.ts`,
`server/src/convs.ts`, `server/src/agent/memorybook.ts`, `server/src/vaultaccess.ts`, `server/src/autobackup.ts`,
`server/src/push.ts`, `server/src/teammemory.ts`, `server/src/workspaces.ts`, `server/src/migrations/*`,
`docs/MODE-HEBERGE.md`, `docs/DEPLOIEMENT.md`.
