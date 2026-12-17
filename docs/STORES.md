# App Store et Google Play : notifications et conformité

Ce document dit ce que l'appli mobile (`mobile/`) fait pour être publiée sur l'App Store et Google Play **en restant dans
leurs règles**, ce qui est fait dans le code, et ce que la personne qui publie doit encore faire avec ses comptes. Le pas à
pas de l'envoi est dans [`BOUTIQUES.md`](BOUTIQUES.md), la fiche Play détaillée et les permissions dans
[`mobile/STORE.md`](../mobile/STORE.md), le push natif dans [`LIVE01-NATIVE-EXPERIENCE.md`](LIVE01-NATIVE-EXPERIENCE.md).

Règles lues le 17 décembre 2026 : [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/),
[Règles du programme Google Play](https://support.google.com/googleplay/android-developer/topic/9858052).

Origine : ce travail reprend le chantier « mobile-stores » (branche `claude/mobile-stores`), adapté au push natif déjà
présent sur `main`. Ce qui en a été gardé, et ce qui ne l'a pas été (et pourquoi), est à la section 6.

## 1. Notifications

Le push de l'appli est celui de `main` (LIVE01) ; ce chantier n'ajoute ni table, ni route, ni service de push.

```text
serveur Sklubot ── push.ts sendPush (types, heures calmes, sourdine, historique) ──┬── Web Push (navigateurs)
                                                                                  └── nativepush.ts → APNs (iOS) / FCM HTTP v1 (Android), en direct
```

- **Un seul notifieur** : `server/src/push.ts` décide *quoi* et *quand* pour tous les appareils ; `server/src/nativepush.ts`
  et `nativepush-provider.ts` livrent aux téléphones **directement** chez Apple et Google (pas de service Expo). Jetons
  chiffrés sur le serveur, liés à la session (`native_push_devices`, migration 49), bail de 7 jours.
- **Contenu** : une alerte **sans contenu** (« Une activité t'attend dans SKLUBOT », dans la langue du compte) ; ni message,
  ni nom de bot, ni identifiant de compte ne passent par Apple ou Google. Toucher la notification ouvre le centre de
  notifications de l'appli (`App.tsx`, `isNativeNotification`).
- **Choix de la personne** : le push distant est une option volontaire (Réglages → Notifications → interrupteur natif,
  `mobile/src/notify/NativePushSettings.tsx`) ; types de notifications et heures calmes du compte dans le même écran
  (`mobile/src/notify/PushPreferences.tsx`, `GET /api/push`, `PUT /api/push/settings`), les mêmes que sur le site.
- **Builds** : désactivé par défaut. `SKLUBOT_NATIVE_APNS=1` (iOS) et `SKLUBOT_NATIVE_FCM=1` +
  `SKLUBOT_GOOGLE_SERVICES_FILE` (Android) à la compilation ; `NATIVE_APNS_PUSH`, `NATIVE_FCM_PUSH`,
  `NATIVE_FCM_SERVICE_ACCOUNT_FILE`, `NATIVE_FCM_APP_IDS` côté serveur. Sans eux : notifications locales et vérification
  périodique (~15 min) comme avant.

## 2. Règles des boutiques : ce qui est fait

| Règle | Ce que fait Sklubot | Où |
|---|---|---|
| **Apple 5.1.1(v)** suppression de compte dans l'appli | Réglages → Supprimer mon compte, dans l'appli et sur le site : confirmation par le mot de passe, ou par l'adresse e-mail pour un compte **sans mot de passe** (Google, lien e-mail). Le serveur efface le compte et tout ce qu'il contient. | `mobile/src/components/AccountSafety.tsx`, `web/src/components/DeleteAccount.tsx`, `server/src/accountdeletion.ts` (`DELETE /api/account`, `GET /api/account/deletion`) |
| **Google Play** URL web de suppression | Page publique sans session, en 10 langues : `/account-deletion` (`?l=<langue>`, sinon la langue du navigateur) et `/suppression-compte` (français) ; les étapes, et un formulaire qui envoie un lien de suppression valable 1 h (même réponse pour toute adresse ; le lien ne supprime qu'après confirmation). À donner dans Play Console → Contenu de l'appli → Sécurité des données → URL de suppression. | `server/src/accountdeletion.ts`, `accountdeletion-text.ts` |
| **Apple 3.1.1 / 3.1.3, Google Play Paiements** | Les versions App Store et Google Play n'affichent **aucun prix, aucun bouton d'achat ni lien vers un paiement** : « Ajouter du crédit » disparaît ; le site ouvert depuis l'appli reçoit `?app=store` et cache, pendant cette session de l'onglet, les packs de crédits, le lien des tarifs et le paiement d'abonnement. Les abonnés gardent tout ; ils gèrent leur abonnement sur le site, ouvert d'eux-mêmes. | `mobile/src/lib/storeRules.ts`, `mobile/src/lib/web.ts`, `web/src/lib/storeApp.ts`, `mobile/app.config.ts` `extra.purchaseUi` (`SKLUBOT_PURCHASE_UI`) |
| **Google Play contenu généré par IA, Apple 1.2 contenu des utilisateurs** | « Signaler » sur **chaque réponse d'un bot** (ses bots et ceux partagés avec soi) et, dans un salon partagé, sur **le message d'une autre personne** ; « **Bloquer** » cette personne (ses messages disparaissent pour soi, en direct comme à la relecture ; elle n'est pas prévenue ; liste dans Réglages → Personnes bloquées). Les signalements sont gardés masqués sur le serveur, avec l'auteur d'un message de salon. En mode « conversation privée » (par défaut), une personne de l'espace ne peut signaler que ce qu'elle voit. | `server/src/reports.ts`, `server/src/moderation.ts`, `mobile/src/components/ReportSheet.tsx`, `mobile/src/components/AccountSafety.tsx` |
| **Manifeste de confidentialité iOS** | `store/privacy-manifest.json` → `ios.privacyManifests` ; l'identifiant d'appareil (jeton push) y est déclaré. | `mobile/store/` |
| **Textes des permissions iOS** | Appareil photo, photos, micro, dans les 10 langues de l'appli (`mobile/locales/`, `zh-Hans` pour le chinois), le français des plugins restant la base. | `mobile/app.config.ts` `locales`, `mobile/locales/*.json` |
| **Permissions Android** | Revue par `npm run store:check` (`store/permissions.json`) : `c2dm.RECEIVE` n'est présente que dans un build FCM. | `mobile/app.config.ts`, `mobile/store/permissions.json` |
| **Politique de confidentialité** | `/confidentialite` et `/privacy` décrivent le push natif sans contenu, la page de suppression, les signalements et le blocage. | `server/src/privacy.ts` |
| **Chiffrement (export)** | `usesNonExemptEncryption: false` : seulement le HTTPS du système. | `mobile/app.config.ts` |

### Modération (note pour les relecteurs et la personne qui gère le serveur)

- Les signalements arrivent sur la page **Surveillance** du serveur (`GET /api/reports`), avec une copie masquée du
  message et, pour un message de salon partagé, son auteur ; la personne qui gère le serveur les marque « traités ».
- Engagement à prendre dans la fiche (Apple 1.2) : **traiter un signalement sous 24 heures** ; retirer le contenu et, pour
  une personne abusive, la retirer de l'espace de travail (réglages de l'espace sur le site).
- Un salon partagé ne réunit que les membres invités d'un même espace de travail : pas d'échange avec des inconnus.

## 3. Confidentialité : réponses aux formulaires (d'après le code)

**Google Play — Sécurité des données** : collecte envoyée au serveur choisi par l'utilisateur, aucun partage (Apple et
Google n'acheminent qu'une alerte sans contenu, comme prestataires) ; chiffré en transit ; suppression possible (appli,
site, `/account-deletion`). Adresse e-mail et nom (compte), messages, photos et fichiers joints (facultatif), audio pendant
une fonction vocale lancée par l'utilisateur (facultatif), position seulement si l'utilisateur la partage, **identifiant
d'appareil** (jeton push, seulement si le push distant est activé). Pas d'identifiant publicitaire.

**Apple — Confidentialité de l'app** : aucune donnée de pistage ; données liées à l'utilisateur pour « Fonctionnalités de
l'app » : coordonnées, contenu utilisateur, localisation (si partagée), identifiant de l'appareil (jeton push).

## 4. Ce que la personne qui publie doit faire

1. **Apple Developer** et **App Store Connect** : identifiant de l'appli avec la capacité *Push Notifications* ; une **clé
   APNs (.p8)** donnée au serveur (`NATIVE_APNS_PUSH`, voir LIVE01) — jamais dans le dépôt.
2. **Firebase** : projet avec l'appli Android ; `google-services.json` donné au build par `SKLUBOT_GOOGLE_SERVICES_FILE`
   (le fichier est ignoré par git) ; un **compte de service FCM** donné au serveur (`NATIVE_FCM_SERVICE_ACCOUNT_FILE`).
3. **Expo / EAS** : projet et identifiants de build (`SKLUBOT_EAS_PROJECT_ID`, signature Android, certificats iOS).
4. Consoles : Sécurité des données et Confidentialité (section 3), URL de suppression `https://<serveur>/account-deletion`,
   classification 18+, compte de démonstration pour la relecture.
5. Essais sur de vrais téléphones : réception appli fermée, refus de permission, déconnexion, suppression du compte.
6. Nouvelles captures (Réglages → Notifications, feuille Signaler / Bloquer) et fiches : `mobile/store/listing.json` n'a
   encore que 7 langues (pas `ja`, `ar`, `hi`).

## 5. Contrôles

- `cd mobile && npm run qa` (types, Jest dont `__tests__/report.test.ts` et `__tests__/storerules.test.ts`, scripts des
  boutiques) et `npm run store:check`.
- `server/test/store-rules.test.ts` (bloquer, signaler un message de salon, page publique en 10 langues, lien de
  suppression, suppression sans mot de passe), `server/test/isolation.test.ts` (`/blocks/:userId`).
- `web/scripts/store-app.test.mjs` (mode « appli des boutiques » du site).

## 6. Repris de la branche « mobile-stores », ou laissé de côté

| Élément de l'ancienne branche | Décision | Pourquoi |
|---|---|---|
| Push par le service d'Expo (`mobilepush.ts`, migration 33, `POST /push/mobile`, `mobile/src/notify/push.ts`) | **Non repris** | `main` a son push natif direct (APNs / FCM, migration 49) : une seconde voie doublerait les jetons et passerait par un tiers. |
| Boutons Autoriser / Refuser et Répondre dans la notification (`pushRules.ts`, `POST /push/action`) | **Non repris** | Le push de `main` est volontairement sans contenu : aucune demande, aucun bot ni action signée ne quitte le serveur. Les accords se donnent dans l'appli. |
| Appel entrant d'un bot (`call_owner_in_app`, `IncomingCall.kt`, `withIncomingCalls.js`, type `call`) | **Non repris** | Repose sur un push porteur de données (bot, appel) contraire à ce choix ; pas d'écran d'appel natif dans le module vocal de `main`. |
| Écran « Types de notifications et heures calmes » (`NotifyPrefs.tsx`) | **Remplacé** | `main` a déjà `PushPreferences.tsx` sur les mêmes routes. |
| Suppression de compte sans mot de passe, page publique de suppression | **Repris**, page en 10 langues | |
| Signaler un message de salon, Bloquer une personne, liste des personnes bloquées | **Repris**, table `user_blocks` créée au chargement (comme `message_reports`), sans migration numérotée ; le nom affiché n'est jamais tiré des comptes | |
| Aucun prix ni achat dans les versions des boutiques (appli et site) | **Repris**, étendu au paiement d'abonnement de `main` | |
| Textes des permissions iOS traduits | **Repris**, 10 langues au lieu de 2 | |
| Manifeste de confidentialité, `c2dm.RECEIVE`, version 1.3.0 | Déjà sur `main` | |
