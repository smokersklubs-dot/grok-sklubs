# App Store et Google Play : notifications push et conformité

Ce document dit ce que l'appli mobile (`mobile/`) fait pour être publiée sur l'App Store et Google Play **en restant dans
leurs règles**, ce qui est fait dans le code, et ce que la personne qui publie doit encore faire avec ses comptes. Le pas à
pas de l'envoi est dans [`BOUTIQUES.md`](BOUTIQUES.md), la fiche Play détaillée et les permissions dans
[`mobile/STORE.md`](../mobile/STORE.md).

Règles lues le 9 décembre 2026 : [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/),
[Règles du programme Google Play](https://support.google.com/googleplay/android-developer/topic/9858052).

## 1. Notifications push (vraies, appli fermée)

### Comment ça marche

```text
serveur Sklubot ── push.ts sendPush (types, heures calmes, sourdine, cloche) ──┬── Web Push (navigateurs, RFC 8030/8291/8292)
                                                                              └── mobilepush.ts → Expo Push API → FCM (Android) / APNs (iOS)
```

- **Un seul notifieur** : `server/src/push.ts` décide *quoi* et *quand* pour tous les appareils (interrupteurs par type,
  heures calmes, sourdine d'un salon, journal de la cloche) ; `server/src/mobilepush.ts` livre aux téléphones, Web Push
  (`push.ts`) aux navigateurs. Les deux reçoivent la même notification.
- **Service d'Expo** : le serveur envoie à `https://exp.host/--/api/v2/push/send`
  ([doc](https://docs.expo.dev/push-notifications/sending-notifications/)), qui transmet à Firebase Cloud Messaging
  (Android) et au service d'Apple (iOS) avec les identifiants rangés dans le projet Expo. C'est la voie recommandée pour
  une appli Expo : aucun code natif en plus, conforme aux deux boutiques. Le jeton `ExponentPushToken[…]` de chaque appli
  installée est enregistré par `POST /api/push/mobile` (table `mobile_push_tokens`, migration 33), effacé à la
  déconnexion, quand Expo répond `DeviceNotRegistered`, et avec le compte.
- **Types** (Réglages → Notifications dans l'appli et sur le site) : un bot attend ton accord (`needs`), réponses
  (`reply`), **appels des bots** (`call`, nouveau), pépites (`gem`), routines, ordinateur, annonces ; le **résumé du
  matin** (`digest`) a son propre réglage (Aujourd'hui). Heures calmes : début, fin, fuseau du téléphone.
- **Canaux Android** : `bots`, `approvals` (contenu et boutons cachés sur l'écran verrouillé), `calls`, `summary`.
- **iOS** : niveau d'interruption `time-sensitive` pour les appels et les accords (entitlement
  `com.apple.developer.usernotifications.time-sensitive`), `passive` pour le résumé du matin, `active` sinon.
- **Repli** : la vérification toutes les ~15 minutes (`mobile/src/notify/index.ts`) ne tourne plus que si le push n'est
  pas enregistré sur ce téléphone (build local sans numéro de projet EAS, notifications refusées, serveur ancien) ou si
  le dernier enregistrement date de plus d'une semaine.
- **Variable serveur facultative** : `EXPO_ACCESS_TOKEN` si « Enhanced security for push notifications » est activée
  dans le projet Expo (sinon rien à régler). `EXPO_PUSH_URL` ne sert qu'aux tests.

Limite connue : les « reçus » d'Expo (seconde étape qui signale les erreurs FCM/APNs après coup) ne sont pas encore lus ;
seuls les tickets immédiats le sont (`DeviceNotRegistered` efface le jeton).

### Boutons dans les notifications

| Notification | Boutons | Sécurité |
|---|---|---|
| Un bot demande une autorisation | **Autoriser** / **Refuser** | La notification ne porte qu'une **action signée** (HMAC-SHA-256, clé dérivée de `SESSION_SECRET`) : un compte, une demande, 15 minutes, **un seul usage** (table `push_action_uses` ; un second appui renvoie le premier résultat). L'appli la renvoie **avec sa session** à `POST /api/push/action`. Aucun secret dans la charge utile. iOS : `isAuthenticationRequired` (téléphone déverrouillé), Android : canal `approvals` en visibilité privée (pas de bouton sur l'écran verrouillé sécurisé). Une action **irréversible** ou derrière le second facteur (`floorapproval.ts`) n'a pas de boutons : la notification ouvre l'appli. |
| Un bot a répondu | **Répondre** (texte dans la notification) | Envoyé avec la session de l'appli à `POST /api/bots/:id/messages`. |
| Un bot t'appelle | **Répondre** / **Refuser** | Répondre ouvre la discussion et lance l'appel vocal de l'appli. |

Sur iOS chaque bouton ouvre l'appli (un bouton qui ne l'ouvre pas est perdu si l'appli était fermée, limite
d'expo-notifications) ; sur Android ils marchent appli fermée grâce à la tâche de notification en arrière-plan.

### Appels entrants d'un bot (choix documenté)

Un bot peut appeler son propriétaire **dans l'appli** avec l'outil `call_owner_in_app` (`server/src/voice/appcall.ts`) :
seulement le propriétaire, refusé après un contenu extérieur (page, mail), au plus un appel toutes les 10 minutes et 5
par jour, soumis aux heures calmes et à l'interrupteur « Appels des bots ».

- **Android** : message « data only » ; l'appli affiche l'appel (`IncomingCall.kt` du module `sklubot-voice`) avec la
  catégorie CALL, la sonnerie, Répondre / Refuser, 45 secondes. **Plein écran** seulement si Android le permet : la
  permission `USE_FULL_SCREEN_INTENT` n'est déclarée que dans la version « complet » (hors Play) ou avec
  `SKLUBOT_FULL_SCREEN_CALLS=1`. Depuis Android 14, Google ne l'accorde par défaut qu'aux applis d'appel ou de réveil et
  demande une déclaration dans la Play Console ; Sklubot n'est pas d'abord une appli d'appel, donc la version store
  utilise une **notification prioritaire** sur le canal `calls` (permise à toute appli). Le code vérifie
  `canUseFullScreenIntent()` à l'exécution.
- **iOS** : notification **time-sensitive** avec Répondre. **Pas de push VoIP ni de CallKit** : Apple exige que chaque push
  VoIP signale un appel CallKit (sinon l'appli est coupée), et l'appli n'a pas d'écran d'appel CallKit ; les appels vocaux
  eux-mêmes ne sont pas encore sur iPhone (`src/voice/call.ts`, Android). Répondre ouvre la discussion du bot.

## 2. Règles des boutiques : ce qui est fait

| Règle | Ce que fait Sklubot | Où |
|---|---|---|
| **Apple 5.1.1(v)** suppression de compte dans l'appli | Réglages → Supprimer mon compte : confirmation par le mot de passe, ou par l'adresse e-mail pour un compte sans mot de passe (Google, lien e-mail) ; le serveur efface le compte et tout ce qu'il contient (bots, ordinateurs, applis connectées, dossiers). | `mobile/src/screens/Settings.tsx`, `server/src/routes.ts` `DELETE /api/account`, `GET /api/account/deletion` |
| **Google Play** lien web de suppression | Page publique sans session : `/account-deletion` (anglais) et `/suppression-compte` (français) : les étapes, et un formulaire qui envoie un lien de suppression valable 1 h (même réponse pour toute adresse). À donner dans Play Console → Contenu de l'appli → Sécurité des données → URL de suppression. | `server/src/accountdeletion.ts` |
| **Apple 3.1.1 / 3.1.3, Google Play Paiements** | Les versions App Store et Google Play n'affichent **aucun prix, aucun bouton d'achat ni lien vers un paiement** ; « Ajouter du crédit » disparaît ; le site ouvert depuis l'appli reçoit `?app=store` et cache tarifs et boutons d'achat pendant cette session. Les abonnés gardent tout ; ils gèrent leur abonnement sur le site, ouvert d'eux-mêmes. Pas de phrase du type « achète sur notre site ». | `mobile/src/lib/storeRules.ts`, `mobile/src/lib/web.ts`, `web/src/lib/storeApp.ts`, `app.config.ts` `extra.purchaseUi` |
| **Google Play contenu généré par IA, Apple 1.2 contenu des utilisateurs** | « Signaler » sur **chaque réponse d'un bot** (ses bots et ceux partagés avec soi) et, dans un salon partagé, sur **le message d'une autre personne** ; « **Bloquer** » cette personne (ses messages disparaissent pour soi, elle n'est pas prévenue ; liste dans Réglages → Personnes bloquées). Les signalements sont gardés masqués sur le serveur. | `server/src/reports.ts`, `server/src/moderation.ts`, `mobile/src/components/ReportSheet.tsx`, `NotifyPrefs.tsx` |
| **Manifeste de confidentialité iOS** | `store/privacy-manifest.json` → `ios.privacyManifests` (PrivacyInfo.xcprivacy) ; ajout de l'identifiant d'appareil (jeton push) en 1.3.0. | `mobile/store/` |
| **Textes des permissions iOS** | Appareil photo, photos, micro, en français (base) et en anglais (`mobile/locales/`). Pas de texte pour les notifications (iOS n'en demande pas). Le micro n'est jamais demandé sur iPhone (pas d'appel vocal là-bas) ; le texte le dit. | `app.config.ts`, `mobile/locales/*.json` |
| **Permissions Android** | Revue : Internet, notifications (`POST_NOTIFICATIONS`, demandée à l'exécution sur Android 13+), FCM (`c2dm.RECEIVE`), vibreur, démarrage et état réseau (repli WorkManager), appareil photo, micro + service de premier plan **typé `microphone`** (Android 14) pendant un appel. Aucun `READ_SMS`, `CALL_LOG`, `QUERY_ALL_PACKAGES`, localisation, contacts ; **pas de service d'accessibilité** dans la version store (exclu de l'autolinking) ; `SYSTEM_ALERT_WINDOW`, stockage externe, biométrie et badges bloqués. | `app.config.ts`, `store/permissions.json`, `npm run store:check` |
| **Apple 4.8 Sign in with Apple** | **Pas exigé** : l'appli ne propose aucune connexion tierce (e-mail + mot de passe seulement ; Google et les clés d'accès restent sur le site). Si un bouton Google arrive un jour dans l'appli iOS, ajouter Sign in with Apple (`expo-apple-authentication`) en même temps. | `mobile/src/screens/Welcome.tsx` |
| **Fonctionnalité minimale, pas d'écran vide** | Appli native complète (discussions en direct, cartes d'accord, tâches, bibliothèque, appels Android) ; pas d'écran « bientôt ». | — |
| **Chiffrement (export)** | `ITSAppUsesNonExemptEncryption = false` (`ios.config.usesNonExemptEncryption: false`) : seulement le HTTPS du système. | `app.config.ts` |
| **Classification par âge** | Réponses dans `mobile/STORE.md` ; avec des modèles d'IA qui répondent librement et les salons partagés, choisir **18+** (Apple : « Override to Higher Age Rating ») et public cible 18+ sur Play. | `mobile/STORE.md` |

### Modération (note pour les relecteurs et la personne qui gère le serveur)

- Chaque serveur Sklubot est géré par son propriétaire (ou l'opérateur en mode hébergé). Les signalements arrivent sur sa
  page **Surveillance** (`GET /api/reports`), avec une copie masquée du message (secrets, e-mails, téléphones, numéros de
  carte cachés) et l'auteur pour un message de salon partagé ; il les marque « traités ».
- Engagement à prendre dans la fiche (Apple 1.2 demande d'agir vite) : **traiter un signalement sous 24 heures** ; retirer
  le contenu (effacer le message, ou réinitialiser la conversation) et, pour une personne abusive, la retirer de l'espace
  de travail (sur le site, réglages de l'espace de travail).
- Les modèles d'IA sont ceux choisis par le serveur ; leurs filtres de sécurité s'appliquent. Il n'y a pas d'échange avec
  des inconnus : un salon partagé ne réunit que les membres invités d'un même espace de travail.
- Contact publié : l'adresse de contact de la fiche des boutiques et celle de la page de confidentialité du serveur.

## 3. Confidentialité : réponses aux formulaires (d'après le code)

### Google Play — Sécurité des données

| Question | Réponse |
|---|---|
| Collecte ou partage ? | **Collecte**, envoyée au serveur choisi par l'utilisateur. **Aucun partage** (Expo, Google FCM et Apple APNs n'acheminent les notifications que comme prestataires). |
| Chiffré en transit ? | Oui. |
| Suppression possible ? | Oui : dans l'appli, sur le site, et l'URL publique `/account-deletion`. |
| Informations personnelles | Adresse e-mail (obligatoire), nom (facultatif) — gestion du compte. |
| Messages | Autres messages dans l'appli — fonctionnalités de l'appli. |
| Photos, fichiers | Seulement les pièces jointes choisies — facultatif. |
| Audio | Pendant un appel vocal lancé par l'utilisateur (Android) — facultatif. |
| Position précise | Seulement « Partager ma position » sur une demande d'un bot — facultatif. |
| **Identifiants de l'appareil ou autres** | **Oui (nouveau en 1.3.0)** : le jeton de notification push (FCM via Expo), pour livrer les notifications — fonctionnalités de l'appli ; effacé à la déconnexion. Aucun identifiant publicitaire. |
| Contacts, agenda, santé, finance, historique web, journaux d'appels, SMS | Non collectés. |

### Apple — Confidentialité de l'app (App Store Connect)

Données utilisées pour vous suivre : **aucune**. Données liées à vous, finalité « Fonctionnalités de l'app », sans pistage :
Coordonnées (e-mail, nom), Contenu utilisateur (photos ou vidéos, autre contenu), Localisation (précise), **Identifiants
→ Identifiant de l'appareil** (jeton push). Pas d'audio sur iPhone (pas d'appel vocal), pas de diagnostics, pas de données
d'usage.

## 4. Fiches (brouillons)

Les textes complets des 7 langues sont dans `mobile/store/listing.json` (contrôlés par `npm run store:check`). Français
et anglais :

| | Français | English |
|---|---|---|
| Nom (30) | Sklubot – équipe de bots IA | Sklubot – Your AI bot team |
| Sous-titre Apple (30) | Tes bots IA, sur ton serveur | Your AI bots, on your server |
| Description courte Play (80) | Tes bots IA hébergés chez toi : réponses en direct, tâches et fichiers. | Chat with the AI bots you host yourself: live answers, tasks and files. |
| Mots-clés Apple (100) | assistant,chatbot,bot,agent,productivité,tâches,serveur,auto-hébergé,chat,équipe,automatisation | assistant,chatbot,bot,agent,productivity,tasks,server,self-hosted,chat,team,automation |

Ajouts à la description pour la 1.3.0 (les deux langues) :

> • Des notifications même appli fermée : accorde ou refuse une action depuis la notification, réponds à un bot sans
> ouvrir l'appli, et laisse un bot t'appeler quand tu le lui demandes. Choisis les types de notification et des heures
> calmes.
> • Signale une réponse ou un message, bloque une personne dans un salon partagé.

> • Notifications even when the app is closed: allow or deny an action from the notification, reply to a bot without
> opening the app, and let a bot call you when you ask it to. Choose the kinds of notification and quiet hours.
> • Report a reply or a message, block a person in a shared chat.

Pas de prix ni d'abonnement dans les textes des boutiques pour l'appli.

**Captures** (`mobile/store/shots/<langue>/iphone-6.9/` et `…/android-phone/`, 5 par langue) : connexion, liste des bots,
discussion, détails d'un bot, tâches. À ajouter avant l'envoi de la 1.3.0 : une **notification d'autorisation avec ses
boutons**, l'écran **Réglages → Types de notifications et heures calmes**, et la feuille **Signaler / Bloquer**.

### Notes pour la relecture (Apple « App Review Information », Play « Accès aux applis »)

> Sklubot est le client de serveurs Sklubot auto-hébergés. Compte de démonstration : saisir l'adresse du serveur
> `https://<serveur-de-démo>`, puis e-mail `<compte-de-test>` et mot de passe `<mot-de-passe>`. Le serveur de démonstration
> répond sans clé d'IA (DEMO_MODE=1). Une demande d'autorisation arrive quand un bot veut agir (par exemple envoyer un
> e-mail par une appli connectée) ; sa notification porte Autoriser / Refuser. Suppression du compte : Réglages → Supprimer mon compte. Signaler :
> bouton « Signaler » sous chaque réponse. L'appli ne vend rien et n'affiche aucun prix.

Procédure du compte de démonstration : sur un serveur public en https lancé avec `DEMO_MODE=1` et `OPEN_SIGNUP=0`, créer
le compte de test depuis le site, lui donner un bot « Démo », vérifier la connexion depuis l'appli, puis surveiller le
serveur pendant toute la relecture (`cd mobile && npm run demo:watch -- https://<serveur> --every 5`). Recréer le compte
après chaque relecture (le relecteur peut le supprimer : c'est voulu).

## 5. Builds EAS et signature

Profils (`mobile/eas.json`) : **`preview`** (variante store, APK Android et build iOS en distribution interne, APNs de
production) et **`production`** (variante store, AAB pour Play, build App Store, APNs de production). Aucun identifiant de
compte n'est dans le dépôt.

Ce que la personne qui publie doit créer (une fois) :

1. **Compte Expo** et projet : `npx eas-cli@latest init` → numéro de projet dans `SKLUBOT_EAS_PROJECT_ID` (variables
   d'environnement EAS). Sans ce numéro, l'appli ne peut pas obtenir de jeton push (repli sur la vérification périodique).
2. **Apple Developer** (99 $/an) et **App Store Connect** : créer l'identifiant `fr.sklubot.app` avec les capacités *Push
   Notifications* et *Time Sensitive Notifications* ; une **clé API App Store Connect** (pour `eas submit`) ; une **clé APNs
   (.p8)** — `npx eas-cli credentials -p ios` la crée ou l'importe et la range chez Expo.
3. **Google Play Console** (25 $) : l'appli `fr.sklubot.app`, Play App Signing (clé d'importation = celle du build, gérée par
   EAS ou `keystore.properties`), un **compte de service** pour `eas submit` (facultatif).
4. **Firebase** : un projet (gratuit) avec l'appli Android `fr.sklubot.app` ; télécharger `google-services.json` et le donner
   à EAS comme variable « fichier » `GOOGLE_SERVICES_JSON` (ou le poser dans `mobile/`, ignoré par git) ; créer une **clé de
   compte de service FCM V1** et l'importer dans Expo (`npx eas-cli credentials -p android` → *Google Service Account Key for
   Push Notifications (FCM V1)*).
5. Formulaires des consoles : Sécurité des données et Confidentialité (section 3), URL de suppression
   `https://<serveur>/account-deletion`, classification (18+), accès pour la relecture (section 4), déclaration du service de
   premier plan *microphone* (Play, voir `mobile/STORE.md`). Ne **pas** déclarer d'intention plein écran (la version store ne
   la demande pas) sauf si `SKLUBOT_FULL_SCREEN_CALLS=1`.

Puis : `npx eas-cli build -p android --profile production`, `npx eas-cli build -p ios --profile production`,
`npx eas-cli submit -p android|ios --profile production`.

## 6. Ce qui n'est pas faisable dans les règles (et pourquoi)

- **Appel iOS plein écran (CallKit / push VoIP)** : Apple impose un appel CallKit pour chaque push VoIP ; sans écran d'appel
  CallKit réel dans l'appli, ce serait un rejet (et iOS couperait l'appli). Remplacé par une notification time-sensitive.
- **Plein écran Android dans la version Play** : réservé aux applis d'appel ou de réveil ; activable seulement après
  déclaration (`SKLUBOT_FULL_SCREEN_CALLS=1`), à ses risques.
- **Achat dans l'appli** : pas d'achat intégré (StoreKit / Play Billing) ; vendre des crédits dans l'appli demanderait ces
  systèmes de paiement et leur commission. Les achats restent sur le site, sans lien depuis l'appli.
- **Contrôle du téléphone** (service d'accessibilité) : jamais dans la version store (règles Play sur l'accessibilité) ;
  seulement dans l'APK « complet ».
