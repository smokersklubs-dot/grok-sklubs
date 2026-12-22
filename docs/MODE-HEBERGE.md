# Mode hébergé (commercial)

Le mode hébergé transforme une installation Sklubot en **service vendu à d'autres personnes** : offres, abonnements,
budget IA par compte, limites, page d'administration, pages publiques (tarifs, CGU, mentions légales).

Tout est derrière **`HOSTED_MODE=1`**. Sans lui (valeur par défaut), Sklubot se comporte exactement comme une
installation personnelle : pas d'offre, pas de case à cocher, pas de limite, les routes du mode hébergé répondent
comme une adresse inconnue (404) et `/tarifs`, `/cgu`… affichent l'application comme n'importe quelle autre adresse
(`server/test/hosted-off.test.ts`, et toute la suite de tests, qui tourne mode éteint).

Code : `server/src/hosted.ts` (règles), `server/src/hostedroutes.ts` (routes), `server/src/hostedpages.ts` (pages
publiques), `server/src/billing/provider.ts` (paiement), `server/src/migrations/004-hosted.ts` (tables),
`web/src/components/Hosted.tsx` (écrans). Tests : `server/test/hosted.test.ts`, `hosted-off.test.ts`,
`isolation-hosted.test.ts` (la suite d'isolation entre comptes rejouée mode allumé).

## L'activer (Coolify)

1. Dans Coolify → ton application Sklubot → **Environment Variables**, ajoute `SKLUBOT_HOSTED_MODE` = `1`
   (`docker-compose.coolify.yml` le passe au serveur comme `HOSTED_MODE`). Sur un VPS installé avec l'installateur,
   ajoute `SKLUBOT_HOSTED_MODE=1` au fichier `.env` à côté de `docker-compose.vps.yml`.
2. Pour que des visiteurs puissent s'inscrire seuls, mets aussi `SKLUBOT_OPEN_SIGNUP=1`. Sinon, invite les gens avec
   un lien d'invitation (Administration → Invitations), qui fonctionne même inscriptions fermées.
3. **Redeploy**. La migration 4 (additive : nouvelles tables, trois colonnes, les trois offres par défaut) passe au
   démarrage, après une copie automatique de la base.
4. Connecte-toi avec ton compte (le plus ancien du serveur : il est **opérateur**, sans offre ni limite).
   Réglages → **Administration** :
   - **Offres** : vérifie les prix, budgets IA et limites des offres « Gratuit », « Tout inclus », « J'apporte ma clé ».
   - **Réglages** : taux USD → EUR, jours d'essai, jours de grâce, budget pendant l'essai, adresse de contact
     (`mailto:` ou `https://`, utilisée par les boutons « Changer d'offre » / « Recharger »), offre par défaut,
     abonnements Claude Code / Codex des clients, estimations des services sans prix, **informations légales**.
   - **Clés prêtées** : prête un de tes fournisseurs d'API (par exemple DeepSeek, ajouté dans Réglages → Modèles) aux
     comptes « Gratuit » / « Tout inclus ».
5. Sur le serveur, pose le **pare-feu des ordinateurs des bots** (obligatoire en mode hébergé, à faire en SSH : Coolify ne
   le pose pas) : [DEPLOIEMENT.md](DEPLOIEMENT.md), « Isoler les ordinateurs des bots du serveur ». Réglages → Docteur le
   vérifie.
6. Ouvre `/tarifs`, `/cgu` et `/mentions-legales` pour relire. **Les pages légales sont des modèles** marqués
   « Brouillon — à faire valider par un professionnel » : remplis les informations légales et fais-les relire avant
   d'encaisser quoi que ce soit. Une information manquante n'apparaît jamais comme un trou : la page dit qu'elle n'est
   pas encore publiée, et la liste de ce qui manque s'affiche en haut de l'Administration et au démarrage du serveur.

Pour ouvrir le service à tout le monde (page d'accueil publique, vérification des adresses e-mail, Turnstile, ordinateurs
gratuits de l'offre « Gratuit », première prise en main), voir [OUVERTURE-PUBLIQUE.md](OUVERTURE-PUBLIQUE.md).

## Comment ça marche

### Comptes et rôles
- **Opérateurs** : la personne propriétaire (le compte le plus ancien) et les comptes qu'elle nomme opérateurs
  (Administration → Clients → Gérer → « Opérateur du serveur » ; colonne `users.server_role`). Ils voient
  l'administration, n'ont ni offre ni limite, et leurs dépenses ne sont comptées dans aucun budget.
- **Clients** : tous les autres comptes, avec une offre et un statut. Un compte créé avant l'activation du mode
  hébergé reçoit l'offre « Gratuit » la première fois qu'il est regardé ; change-la dans Administration.

### Offres (modifiables, Administration → Offres)
| Type | Clés d'IA | Budget | Défaut |
|---|---|---|---|
| `free` (Gratuit) | celles du service (`.env` du serveur, ou tes fournisseurs prêtés) | petit budget mensuel en € | 2 €, 2 bots, ordinateurs gratuits jetables (voir OUVERTURE-PUBLIQUE.md), 1 Go, 3 routines |
| `included` (Tout inclus) | celles du service | budget mensuel en € | 39 €/mois, 20 € d'IA, 10 bots, 1 ordinateur allumé à la fois, 10 Go, 30 routines |
| `byok` (J'apporte ma clé) | **uniquement celles du client** (Réglages → Modèles) — jamais celles du service | aucun | 15 €/mois, mêmes limites |

Les prix par défaut sont des **exemples à remplacer**.

### Inscription (« Connexion ou inscription »)
Un seul écran pour se connecter et s'inscrire : **« Continuer avec Google »** en premier (bouton plein, seulement si
Google est configuré), puis l'adresse e-mail → **le même écran pour tout le monde** (on ne dit jamais si un compte
existe) : le mot de passe, ou **« Recevoir un lien de connexion par e-mail »** (`server/src/emaillink.ts` : lien unique,
15 minutes, seule son empreinte SHA-256 est gardée ; pour une adresse nouvelle, le lien crée le compte après une
dernière étape : prénom + case CGU), « Mot de passe oublié ? », et « Créer un compte avec un mot de passe ». La double
authentification s'applique à toutes ces entrées. Plus de choix d'offre : **tout le monde démarre sur l'offre par
défaut** (`signupDefaultPlan`, « Gratuit ») ; un lien `?plan=` ou une invitation `/?plan_invite=…` fixe encore l'offre.
La case **CGU** reste obligatoire (refusée côté serveur sans elle) ; avec Google, si elle n'a pas été cochée, **le compte
n'est pas créé** au retour de Google : une étape (prénom repris de Google + case CGU) le crée
(`/api/auth/google/pending`, `/api/auth/google/finish`). Une offre payante démarre en **essai** (`trialDays`, budget
IA plafonné à `trialBudgetEur`, plafond gardé après l'essai tant qu'aucun paiement n'a été enregistré). « Le premier bot » se nomme pendant la première prise en main, plus à l'inscription.
Pas de connexion par SMS ni par Apple pour l'instant.

### Crédits (Réglages → Crédits)
Le compte est gratuit ; pour que les bots travaillent, la personne choisit (première étape de la prise en main, puis
Réglages → Crédits) : **son abonnement Claude ou ChatGPT** (connexion sur l'ordinateur de son bot : réglages du bot →
Cerveau ; mets `FREE_PLAN_COMPUTER=personal` pour que la connexion reste), **sa clé d'API** (Réglages → Modèles), ou
**des crédits** prépayés en € dépensés sur les clés d'IA du service. Code : `server/src/credits.ts`,
`server/src/billing/paddle.ts`, `hosted.ts` (« Prepaid credits »), migration 21, `web/src/components/Credits.tsx`.
- **Ordre de dépense** chaque mois : le budget de l'offre (0 € pour « Gratuit »), puis les recharges du mois, puis les
  crédits. Les crédits **ne s'arrêtent pas à la fin du mois** (le reste est reporté). Sans crédit, la carte d'arrêt
  propose « Acheter des crédits », « Connecter mon abonnement », « Utiliser ma propre clé ».
- **Packs** : Administration → Réglages → Crédits (5, 10, 20 € par défaut ; de 1 à 6 montants). Le client envoie un
  identifiant de pack, jamais un montant.
- **À la main** : Administration → Clients → Gérer → « Ajouter des crédits IA » (case « Crédits durables » cochée :
  ils se reportent ; décochée : budget de ce mois seulement, comme avant).
- **Sans Paddle** (tant que les variables ne sont pas posées) : les boutons « Acheter » affichent « Paiement en ligne
  bientôt disponible » et ton adresse de contact.
- **Remboursements** : un remboursement (ou une contestation bancaire) **approuvé** par Paddle retire du solde les
  crédits correspondants **encore disponibles**, une seule fois, jamais plus que le pack payé. Ce qui a déjà été
  dépensé sur les clés d'IA du service ne peut pas être repris : le solde reste à 0 € et le journal d'administration
  affiche une ligne « refund-unrecovered » avec le montant. Un remboursement « en attente d'approbation » ne change rien
  (ligne « refund-pending ») ; une contestation finalement gagnée (« chargeback_reverse ») n'est **pas** recréditée
  automatiquement (ligne « refund-reversed ») : à toi de décider avec « Ajouter des crédits IA ».
- **Réconciliation des paiements** : un remboursement approuvé reçu avant sa confirmation de paiement, ou un montant/devise incohérent, répond 503 (`adjustment_reconciliation_required`) sans marquer l’événement comme traité. Paddle le retente ; après épuisement des tentatives, vérifier la transaction dans le tableau de bord Paddle, corriger la cause et rejouer la notification depuis Paddle. Ne pas ajouter/retirer les crédits manuellement en parallèle d’un rejeu non résolu. Avant ouverture, vérifier en sandbox l’ordre inversé, les doublons, les remboursements partiels et complets, la réception des alertes et la comparaison des écritures avec Paddle. Un paiement d’abonnement récurrent reste distinct de l’achat de crédits ; ne pas l’annoncer automatisé tant que son cycle complet n’est pas qualifié.


### Statuts (le planificateur les fait avancer toutes les 10 minutes)
`trial` → fin de l'essai : `active` si un paiement couvre la suite, sinon `past_due` → après `graceDays` (7 par défaut)
sans paiement : `suspended`. `active` avec une date de fin payée → `past_due` à cette date. « Gratuit » n'expire jamais.

**Tant que rien ne peut être payé** (abonnement Paddle non branché) : les offres payantes restent affichées, sans essai ni
bouton d'inscription (« Nous contacter » si l'adresse de contact est remplie, sinon « Bientôt disponible »), l'inscription
sur ces offres est refusée, et « Gratuit » reste ouvert. Une invitation d'offre faite par un opérateur marche toujours.
Un client en essai qui n'a aucun moyen de régler (ni paiement en ligne, ni paiement passé ; une adresse de contact seule
n'en est pas un) n'est ni relancé ni suspendu : son essai continue, avec le budget IA de l'essai. Quand le paiement ouvre,
il reçoit d'abord ses `graceDays` jours de délai. Une suspension faite par un opérateur n'est jamais levée toute seule.
**Paiement à la main** (virement, facture) : passe toi-même le client en « Paiement en retard » (Administration → Clients → Gérer) pour
lui demander de régler ; il a alors `graceDays` jours, puis il est suspendu. « Enregistrer le paiement » le remet en « Actif ».
Chaque changement : une ligne au journal d'administration, une au journal du compte, une notice dans son chat.

**Suspendu = lecture seule** : connexion, consultation, export, changement de mot de passe / adresse, suppression du
compte restent possibles ; tout le reste est refusé (403 clair) ; aucun bot ne tourne, les routines sont sautées
(notées « skipped »), les objectifs se mettent en pause.
Les tours en cours s'arrêtent, les ordinateurs du compte se mettent en veille et rien ne les rallume (`suspension.ts`).
Quand c'est l'opérateur qui a suspendu (Administration → Clients), les pages et les liens publics du compte répondent
aussi 410 ; un retard de paiement ne les coupe pas. Rien n'est supprimé : lever la suspension rend tout.

### Pages publiques des clients (Administration → Pages)
- Un visiteur qui ouvre la page d'un client dans une fenêtre la voit dans un cadre du service : « Page créée par un
  utilisateur » et « Signaler » (formulaire `/p/<jeton>/~report`, 5 envois par connexion et par quart d'heure). Pas de
  cadre pour son auteur connecté, les aperçus de l'application et les pages d'un opérateur (`pagepublic.ts`).
- Les signalements se lisent dans Administration → Pages ; Surveillance prévient qu'il y en a. Gardés 12 mois au plus.
- « Retirer la page » coupe toutes ses adresses (410), même après un nouveau lien ou une nouvelle version ; son contenu
  est gardé, son auteur est prévenu, et « Remettre la page » l'annule. Chaque geste est au journal (`pagemoderation.ts`).

### Budget IA et coupure
- Chaque ligne de consommation dit qui paie (`usage.payer`) : `operator` (clés du service, fournisseurs prêtés,
  images, vidéos, voix et outils tiers payants faits avec les clés du serveur), `own` (clé du client), `subscription`
  (abonnement Claude / ChatGPT du client).
- Une réponse interrompue avant la fin (arrêt, changement d'IA, coupure) laisse aussi une ligne, dès qu'un morceau en a
  été reçu : le compte donné par le fournisseur s'il est déjà connu, sinon une estimation (contexte envoyé, texte et
  réflexion reçus) au prix du modèle, marquée `estimated`. Un modèle gratuit reste à 0.
- Le budget du mois civil (UTC) = budget de l'offre + recharges du mois. Les dépenses `operator` sont converties avec
  le taux USD → EUR ; un prix inconnu compte à son estimation prudente (`est_cost_usd`), comme partout dans Sklubot.
  Images, vidéos sans prix annoncé, voix et recherches (X, Brave) comptent aux **estimations de l'opérateur**
  (Réglages), qui ne sont pas des prix de fournisseur. Quand l'offre arrête les clés du service, la recherche X est
  refusée et la recherche web passe à la source suivante ; une offre « clé du client » n'a pas ces clés. Le jeton X et
  la clé Brave du client ne sont ni comptés ni arrêtés.
- **Coupure nette** : quand le budget est atteint, l'appel suivant sur les clés du service n'a pas lieu (même au milieu
  d'un tour). Les appels encore en cours sur ces clés comptent dès leur départ, à une estimation (contexte envoyé et
  réponse ordinaire) : plusieurs bots ensemble ne dépassent pas le budget chacun de leur côté. Rien n'est retenu pour
  la clé du client ni pour un modèle gratuit. Le tour s'arrête avec une carte : « Recharger / changer d'offre », « Utiliser ma propre clé », ou
  attendre le 1er du mois suivant (date affichée). Si la chaîne de modèles du bot contient une clé du client, elle
  prend le relais. Le travail de fond (routines, objectifs, mémoire, points quotidiens, titres) s'arrête de la même
  façon, avec une seule notice par jour.
- **Recharge** : Administration → Clients → Gérer → « Recharger le budget IA de ce mois ».
- **Plafonds d'usage par client** (Administration → Clients → Gérer) : par jour ou par mois, en dollars ou en tokens,
  sur ce que paient les clés du service ; ils s'ajoutent au budget de l'offre sans le remplacer. Le client les voit
  et ne peut pas les changer. Voir `docs/PLAFONDS.md`.

### Abonnements Claude Code / Codex
L'abonnement personnel de l'opérateur n'est **jamais** utilisé par les bots d'un autre compte : un bot « abonnement »
tourne toujours avec la connexion faite sur l'ordinateur de son propre compte, et en mode hébergé un membre d'un espace
d'équipe d'un autre compte ne peut pas le faire travailler (carte « engines »). L'opérateur peut aussi interdire
complètement aux clients d'utiliser leur propre abonnement (Réglages → case dédiée).

### Limites (appliquées côté serveur)
Bots, routines actives, ordinateurs allumés en même temps (**1 par client quelle que soit l'offre**, décision « 1 pour
tous » : le champ de l'offre est plafonné à 1, 0 = sans ordinateur ; l'ordinateur inactif du compte se met en veille d'abord) et
stockage (bibliothèques des bots et dossier d'équipe sur le serveur). Au-delà : refus clair en français ou en anglais
(`code: "plan_limit"`, `limit`), avec la façon d'avancer (supprimer, mettre en pause, changer d'offre).
Les copies gardées hors des bibliothèques (versions précédentes d'un fichier, rendus d'une création) ne comptent pas dans
ce stockage, mais ne prennent jamais plus de place que lui : au-delà, les plus anciennes partent (`keptcopies.ts`).

Offre Gratuite avec un ordinateur personnel (`FREE_PLAN_COMPUTER=personal`) : ses comptes ensemble ne prennent qu'une part
des places du serveur (`FREE_PLAN_DESKTOPS`, la moitié de `MAX_DESKTOPS` par défaut), le reste est gardé aux comptes
payants, qui passent d'abord. Une tâche de fond y dure 1 h au plus (`FREE_PLAN_JOB_HOURS`). Code : `server/src/freeshare.ts`.

Deux interrupteurs par offre (Réglages → Administration → Offres ; colonnes `shared_agents` et `meetings`, migration 34) :
**Bots partagés avec une équipe** (activé par défaut) et **Réunions** (les bots rejoignent une visio ; **désactivé par
défaut**). Éteint, le partage d'un bot (`PUT /bots/:id/share`) ou l'entrée en réunion (`POST /bots/:id/meeting-bots`)
est refusé avec `code: "plan_feature"` et la façon d'avancer (changer d'offre, ou demander à l'opérateur). Un opérateur
et un serveur non hébergé ne sont jamais limités. Les partages déjà faits restent en place. La page Tarifs affiche
les deux lignes quand l'offre les comprend.

Tâches en même temps par bot (`server/src/agent/lanes.ts`) : une offre de type `free` (Gratuit) fait une tâche à la
fois par bot (la file d'avant, dans l'ordre) ; les offres `included` et `byok` et les opérateurs en font jusqu'à 3
(`BOT_PARALLEL_TASKS`, 3 au plus). Choix fait d'après le type d'offre, sans nouvelle colonne : le serveur gratuit garde
la même charge qu'avant, et une offre payante a le bénéfice entier.

## Paiement

### Crédits payés par Paddle (revendeur officiel)
Paddle est le **vendeur officiel** (« merchant of record ») des crédits : c'est lui qui vend au client en son nom,
encaisse, facture, applique la TVA et verse ensuite l'argent sur ton compte bancaire (moins ses frais). Ses propres
conditions (pays acceptés, activités autorisées, vérification de l'entreprise, frais, délais de versement)
s'appliquent : lis-les avant de t'engager. Ce n'est pas un conseil juridique ni fiscal : fais valider par ton
comptable. Documentation suivie : <https://developer.paddle.com> (liens précis dans `server/src/billing/paddle.ts`).

Comment ça marche : le client choisit un pack ; le serveur crée chez Paddle une **transaction** au prix du pack (prix
TTC fixé par le serveur, quantité 1, en euros), puis l'envoie sur **`https://<ton domaine>/paiement`**, une petite page
qui charge Paddle.js : la fenêtre de paiement Paddle s'ouvre par-dessus. Une fois payé, Paddle prévient le serveur
(webhook signé) et les crédits arrivent. Le prix du pack est **toutes taxes comprises** : 10 € payés = 10 € de crédits ;
Paddle prélève la TVA et ses frais sur ce montant.

**D'abord en test (sandbox), puis en réel** — les deux comptes Paddle sont séparés (clés, produit, webhook, réglages) :
1. **Compte de test** : inscris-toi sur <https://sandbox-vendors.paddle.com/signup> et confirme ton adresse e-mail
   (pas de vérification d'entreprise en sandbox).
2. **Produit** : Paddle → **Catalog → Products** → nouveau produit, par exemple « Crédits IA Sklubot », avec la
   **catégorie de taxe** qui convient (à confirmer avec ton comptable). Copie son identifiant **`pro_…`**. Pas besoin de
   créer un prix par pack : le serveur envoie le prix de chaque achat (« prix hors catalogue » rattaché à ce produit).
   Si tu changes tes packs (Administration → Réglages → Crédits), rien à changer chez Paddle.
3. **Clé d'API** : Paddle → **My account → Settings → Authentication** → onglet **API keys** → « New API key », avec la
   permission **`transaction.write`** (créer des transactions) ; note la date d'expiration (90 jours par défaut, un an
   au plus) pour la renouveler à temps. La clé commence par `pdl_sdbx_apikey_` (test) ou `pdl_live_apikey_` (réel).
4. **Jeton côté client** (pour la page `/paiement`) : même écran, onglet des **client-side tokens** → nouveau jeton.
   Il commence par `test_` (sandbox) ou `live_` (réel). Ce jeton est public par nature ; la clé d'API, elle, reste
   secrète (jamais dans le navigateur).
5. **Lien de paiement par défaut** : Paddle → **Checkout → Checkout configuration → Default payment link** :
   **`https://<ton domaine>/paiement`**. Paddle l'exige avant toute transaction. En réel, ton domaine doit d'abord être
   **approuvé** : Paddle → **My account → Settings → Website approval** (en sandbox, rien à approuver).
6. **Webhook** : Paddle → **Events → Notifications** → « New destination » : type **URL**, adresse
   **`https://<ton domaine>/api/billing/paddle/webhook`**, version d'API **1**, événements **`transaction.paid`**,
   **`transaction.completed`**, **`adjustment.created`** et **`adjustment.updated`**. Enregistre, puis rouvre la
   destination (« Edit destination ») et copie la **clé secrète** (`pdl_ntfset_…`). Ne supprime pas une destination
   pour la recréer : cela change la clé.
7. **Coolify** (ou le `.env` du VPS) — les cinq, sinon le paiement reste éteint :
   `SKLUBOT_PADDLE_ENV=sandbox` (puis `production`), `SKLUBOT_PADDLE_API_KEY`, `SKLUBOT_PADDLE_WEBHOOK_SECRET`,
   `SKLUBOT_PADDLE_CLIENT_TOKEN`, `SKLUBOT_PADDLE_PRODUCT_ID`, puis **Redeploy**. Les fichiers compose
   (`docker-compose.coolify.yml`, `docker-compose.vps.yml`) transmettent ces variables au conteneur sous les
   noms `PADDLE_ENV`, `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_CLIENT_TOKEN`, `PADDLE_PRODUCT_ID` —
   ce sont ces noms-là (sans préfixe) que le serveur lit directement et que la liste des variables manquantes
   affiche. Administration → Réglages → Crédits
   affiche « Fournisseur : Paddle », le mode (test ou réel) et « Branché » — ou la liste des variables qui manquent
   (une clé de test avec `production`, ou l'inverse, est refusée).
8. **Teste un achat** (sandbox) avec la carte **`4242 4242 4242 4242`** (sans 3-D Secure ; `4000 0038 0000 0446` avec),
   n'importe quel nom et une date future : le solde augmente dans Réglages → Crédits, une ligne apparaît au journal
   d'administration et une notice dans le chat du client. Teste aussi un remboursement depuis le tableau de bord Paddle
   (en sandbox, Paddle approuve les remboursements toutes les 10 minutes) : le solde diminue. Les e-mails de Paddle en
   sandbox ne partent qu'aux adresses de ton domaine ; les autres sont renvoyés vers ton adresse principale.
9. **Passage en réel** : inscris-toi sur <https://vendors.paddle.com/signup>, fais la **vérification de l'entreprise et
   de l'identité** demandée par Paddle et l'**approbation du domaine** ; Paddle regarde aussi que le site montre des
   conditions de vente, une politique de confidentialité et une politique de remboursement. Refais les étapes 2 à 7
   dans le compte réel (nouveaux identifiants : rien n'est partagé avec la sandbox), mets
   `SKLUBOT_PADDLE_ENV=production`, redéploie, puis fais un vrai petit achat et rembourse-le.

Sécurité : signature `Paddle-Signature` (`ts=…;h1=…`, HMAC-SHA256 de `ts:corps brut` avec la clé secrète de la
destination) vérifiée sur le corps brut, 5 minutes de tolérance ; seules les transactions créées par ce serveur sont
créditées, au compte inscrit dans la transaction (données personnalisées vérifiées), du montant et en euros comme fixé
par le serveur, **une seule fois** (identifiant d'événement et de transaction). Un écart (autre montant, autre devise,
code de réduction, autre compte) n'est pas crédité et apparaît au journal (« credit-refused »). La page `/paiement` est
la seule à charger un script tiers (Paddle.js, depuis `cdn.paddle.com`), avec sa propre politique de sécurité ; le
reste de l'application garde la sienne. Les codes de réduction sont masqués dans la fenêtre de paiement.

### Abonnements mensuels Paddle

Le mode manuel reste disponible pour les comptes qui n'ont pas de facturation en ligne ouverte. Les offres mensuelles se raccordent maintenant aux abonnements natifs, au même webhook signé Paddle et à la même page `/paiement` que les crédits. Aucun deuxième moteur de facturation n'est installé.

Activation explicite après recette sandbox : `SKLUBOT_PADDLE_SUBSCRIPTIONS=1` et `SKLUBOT_PADDLE_SUBSCRIPTION_PRODUCT_ID=pro_…`, en plus des cinq paramètres Paddle existants. Utiliser un produit adapté à l'abonnement, pas implicitement celui des crédits. En lancement direct Node, enlever le préfixe `SKLUBOT_`. Le mode est désactivé par défaut ; aucune clé ni aucun paiement réel ne fait partie du dépôt.

La clé demande `transaction.write` pour créer/annuler un checkout, `transaction.read` pour rapprocher une réponse d'annulation perdue ou une demande sans réponse et `subscription.read` pour obtenir les liens de gestion. Ne pas accorder `Customer portal session (Write)` à cette intégration. Les URLs de gestion sont reconstruites sans token : Paddle vérifie lui-même l'identité de son client avant de montrer sa facturation. L'adresse e-mail saisie au checkout n'est pas considérée comme preuve d'accès à ses autres achats.

Ajouter à la destination existante `subscription.created` et `subscription.updated` (les événements de cycle de vie activated/trialing/past_due/paused/resumed/canceled sont également compris). Le serveur vérifie la transaction initiale créée par lui, le compte, le produit, le prix mensuel en EUR, la quantité et l'environnement. Les événements sont ordonnés à la microseconde et dédupliqués. Les changements de droits, la liaison et le journal obligatoire sont dans la même transaction SQLite. Un événement non réconciliable reçoit 503 pour permettre sa relivraison ; il ne valide pas un abonnement.

Dans Réglages → Mon abonnement, le client choisit l'offre et confirme le montant récurrent avant d'ouvrir Paddle. Le retour navigateur ne donne aucun droit : seul le webhook signé le fait. Le choix crée un checkout durable réutilisable ; une requête au résultat incertain ne peut pas être rejouée automatiquement. Un checkout non payé peut être annulé depuis cette vue ; sa liaison n'est libérée qu'après confirmation de Paddle. Une demande incertaine sans identifiant fournisseur nécessite un rapprochement opérateur, jamais une suppression aveugle de la ligne.

**Demande refusée ou sans réponse.** Un refus net de Paddle (400, 401, 403, 404, 422 ou 429, avec sa réponse d'erreur) ferme la demande : rien n'existe chez lui et le client peut recommencer (10 demandes au plus par quart d'heure). Le refus est inscrit au journal (`subscription-checkout-refused`) avec son code : un 401 ou un 403 répété désigne la clé ou ses permissions. Un délai dépassé, une coupure, un 408, un 5xx ou une réponse illisible laisse la demande en attente de vérification. Si la transaction a été créée avec un lien inutilisable, son identifiant est gardé et le client peut l'annuler. Une demande coupée par un arrêt du serveur passe elle aussi en attente de vérification, au démarrage puis toutes les dix minutes (`subscription-checkout-cut`).

**Vérifier avec Paddle** (Administration → Clients → Gérer, ou `POST /api/admin/customers/:uid/reconcile-checkout`) : le serveur lit chez Paddle les transactions créées dix minutes autour de la demande et reconnaît la sienne à `custom_data.sklubot_checkout`. Aucune transaction (et une demande de plus de dix minutes) ou transaction annulée : la demande est fermée. Transaction non payée : elle est annulée chez Paddle, puis la demande est fermée. Transaction payée ou en cours : elle est rattachée à la demande, qui reste ; renvoyer ses notifications depuis Paddle ouvre l'offre. Liste incomplète ou absence de réponse : rien ne change. Chaque conclusion est inscrite au journal (`subscription-checkout-check`).

**Remboursements et contestations d'un abonnement** (`adjustment.created` et `adjustment.updated`, `server/src/billing/subscription-refunds.ts`). Le paiement est reconnu par l'abonnement ou par la transaction du premier paiement. Chaque ajustement laisse une ligne au journal d'administration, une seule fois par état : `subscription-refund`, `subscription-dispute` ou `subscription-adjustment`, avec le montant, « total » ou « partial », l'état chez Paddle et ce qui a été fait.
- Remboursement **total et approuvé de la période en cours** (ou plusieurs remboursements partiels qui atteignent le montant payé) : le budget IA de l'offre s'arrête à ce qui était déjà dépensé, et ne revient qu'à la prochaine période payée. Le compte reste ouvert, les crédits achetés à part restent utilisables.
- Remboursement partiel, en attente ou refusé, contestation bancaire, période déjà finie ou inconnue : rien ne change tout seul. À toi de décider, par exemple avec « Changer le statut ».
- Le remboursement seul ne résilie pas l'abonnement : sans résiliation chez Paddle, il se renouvelle.
La période d'un renouvellement vient de sa transaction (`transaction.paid` ou `transaction.completed`, déjà demandés pour les crédits). Un remboursement reçu avant son abonnement répond 503, et Paddle le renvoie.

Une annulation prévue en fin de période préserve l'accès payé. L'annulation effective ou la pause suspend l'offre. Les impayés gardent la même échéance de grâce, même après suspension ; un nouvel événement impayé ne repart pas de zéro. Une suspension décidée par l'administrateur reste active jusqu'à sa levée explicite. Le paiement manuel, le changement manuel d'offre et la promotion opérateur sont refusés tant que cette facturation est ouverte. La suppression de compte est protégée dans l'API et dans SQLite jusqu'à clôture ou rapprochement de la facturation, pour ne pas effacer une liaison encore prélevée.

Migration additive 050 : métadonnées des checkouts/abonnements Paddle, protections d'unicité et de suppression. Les droits et le verrou de suspension opérateur restent dans `subscriptions`. Pour les comptes déjà suspendus en v49, l'origine de la suspension n'est pas fiable : la migration conserve un verrou jusqu'à vérification et levée explicite dans l'administration. Un achat ne lève jamais ce verrou. Retour à une ancienne version : restaurer la sauvegarde pré-migration dans un environnement isolé ; ne pas abaisser `user_version` sur la base active.

Recette obligatoire avant ouverture commerciale : achat sandbox, renouvellement, impayé, paiement régularisé, résiliation programmée/effective, jetons de gestion absents, compte suspendu, duplication et ordre des notifications, redémarrage, isolation et suppression. Les tests de `server/test/paddle-subscriptions.test.ts` utilisent les vraies routes et une vraie base, avec un fournisseur simulé. Ils ne constituent pas une recette du compte Paddle réel. Les documents légaux et l'offre publiée doivent être renseignés et vérifiés avant activation.

Sources officielles : [création de transaction](https://developer.paddle.com/api-reference/transactions/create-transaction/), [annulation d'une transaction](https://developer.paddle.com/api-reference/transactions/update-transaction/), [liste des transactions](https://developer.paddle.com/api-reference/transactions/list-transactions), [pagination](https://developer.paddle.com/api-reference/about/pagination), [ajustements](https://developer.paddle.com/webhooks/adjustments/adjustment-created), [paiement d'un renouvellement](https://developer.paddle.com/webhooks/transactions/transaction-completed), [provisionnement](https://developer.paddle.com/build/subscriptions/provision-access-webhooks/), [lecture d'abonnement](https://developer.paddle.com/api-reference/subscriptions/get-subscription/), [liens de gestion sans token](https://developer.paddle.com/changelog/2025/subscription-management-links-customer-portal/).

## Décisions qui restent à la propriétaire / au propriétaire
- **Prix** et contenu des offres (les valeurs par défaut sont des exemples), taux USD → EUR, estimations.
- **Informations légales** : raison sociale, forme, capital, adresse, SIREN/SIRET/RCS, TVA, directeur·rice de la
  publication, e-mail, téléphone, hébergeur, médiateur de la consommation, et **relecture juridique** des CGU / CGV, des
  mentions légales et de la politique de confidentialité. Les pages ne disent que ce que fait le logiciel ; un
  professionnel doit décider s'il faut y ajouter : âge minimal et usage professionnel (CGU 3), dénomination de l'entité
  Paddle (CGU 4), formulaire et modalités de remboursement (CGU 6), engagement et préavis (CGU 7 et 14), usages interdits
  précis (CGU 8), limites de responsabilité et disponibilité (CGU 10), propriété des contenus (CGU 12), juridiction
  (CGU 15) ; pour la confidentialité : bases légales, contrats de sous-traitance, transferts hors UE, durées. Le bandeau
  « Brouillon » (`server/src/hostedpages.ts`) ne se retire qu'après cette relecture.
- **Confidentialité** : en mode hébergé, `/confidentialite` et `/privacy` décrivent le service (`privacyhosted.ts`) : elles
  nomment l'éditeur et l'hébergeur des informations légales, et les services réellement configurés (fournisseurs d'IA des
  clés du service, Paddle, Turnstile, Google, e-mail, sauvegarde). Un service ajouté au code doit y être ajouté aussi.
- **Paddle** : ouvrir les comptes (test puis réel), vérification de l'entreprise, choix de la catégorie de taxe du
  produit, montant des packs (prix TTC), prix mensuels et recette réelle des abonnements avant leur activation explicite.
- Vérifier les **conditions d'utilisation commerciale** des fournisseurs de modèles et des outils Claude Code / Codex.

## Routes (toutes en 404 quand `HOSTED_MODE` n'est pas à 1)
| Route | Qui | Rôle |
|---|---|---|
| `GET /api/plans` | public | offres proposées (formulaire d'inscription) |
| `GET /api/plan-invites/:token` | public (le jeton est le secret) | offre d'une invitation |
| `POST /api/billing/webhook/:provider` | public | `paddle` : le webhook Paddle une fois configuré (501 avant) ; `stripe` → 501 |
| `POST /api/billing/paddle/webhook` | public (signature Paddle) | crédite les transactions, rapproche les remboursements (crédits et abonnements) et les cycles des abonnements mensuels ; 503 sans les variables |
| `GET /paiement` | public | page de paiement (Paddle.js ouvre la transaction `?_ptxn=…`) ; seulement quand Paddle est configuré |
| `GET /api/billing/credits`, `POST /api/billing/credits/checkout` | compte connecté | Réglages → Crédits ; `{ pack }` → `{ url }` (503 `payments_off` sans Paddle) |
| `GET /api/billing` | compte connecté | « Mon abonnement » |
| `GET /api/billing/subscription` | compte connecté | état de la facturation récurrente et du checkout |
| `POST /api/billing/subscription/checkout` | compte connecté | choix d'offre avec accord explicite au montant mensuel et au renouvellement |
| `POST /api/billing/subscription/checkout/cancel` | compte connecté | annulation confirmée d'un checkout non payé ; ne résilie pas un abonnement actif |
| `POST /api/billing/subscription/portal` | compte connecté | lien de gestion de son abonnement, sans authentification automatique |
| `GET /api/admin/overview`, `/admin/customers`, `/admin/plans`, `/admin/settings`, `/admin/invites`, `/admin/audit` | opérateurs | lecture |
| `PUT /api/admin/customers/:uid/plan`, `/status`, `/operator` ; `POST …/paid`, `…/credit`, `…/trial` | opérateurs (`/operator` : propriétaire seulement) | actions sur un client, chacune journalisée |
| `POST /api/admin/plans`, `PUT /api/admin/plans/:planId`, `PUT /api/admin/settings` | opérateurs | offres et réglages |
| `POST /api/admin/invites`, `DELETE /api/admin/invites/:inviteId` | opérateurs | liens d'invitation avec offre |
| `PUT /api/admin/providers/:pid/lend` | opérateurs | prêter un de ses fournisseurs d'API |
| `POST /api/admin/customers/:uid/reconcile-checkout` | opérateurs | vérifie auprès de Paddle une demande d'abonnement sans réponse connue, puis la ferme ou la garde (journalisé) |
| `GET /api/admin/pages`, `POST /api/admin/pages/block`, `DELETE /api/admin/pages/block/:id`, `POST /api/admin/pages/reports/:id/done` | opérateurs | pages publiques signalées ou retirées (journalisé) |
| `GET`, `PUT /api/admin/customers/:uid/caps` | opérateurs | plafonds d'usage du client (journalisés) |
| `GET`, `POST /p/:token/~report` | public | « Signaler » une page publique d'un client |
| `/tarifs`, `/pricing`, `/cgu`, `/terms`, `/mentions-legales`, `/legal-notice` | public | pages sans script, CSP stricte |
| `/sitemap.xml` (et sa ligne dans `/robots.txt`) | public | pages publiques pour les moteurs de recherche, seulement une fois les informations légales remplies |

Inscription : `POST /api/auth/signup` accepte en plus `plan`, `planInvite` et `acceptTerms` (obligatoire en mode
hébergé, sauf pour le tout premier compte) ; `POST /api/auth/google/start` les transmet de la même façon.
L'activité du compte et le journal d'administration gardent la version des CGU acceptées, leur langue et l'empreinte
SHA-256 de la page servie à ce moment ; chaque texte accepté est gardé dans `DATA_DIR/terms`. À chaque changement du
texte, changer aussi `TERMS_VERSION` (`server/src/termsversion.ts`).
