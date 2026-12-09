# Téléphonie : appels, SMS et WhatsApp pour tes bots

Réglages → **Téléphonie**. Tes bots peuvent avoir un vrai numéro de téléphone : répondre aux appels, appeler quelqu'un pour toi (avec ton accord), t'appeler pour te demander un accord, échanger par SMS, et répondre sur WhatsApp.

Tout passe **par le serveur**, avec les **API officielles** de tes propres comptes : Twilio pour le téléphone et les SMS, l'API WhatsApp Business Cloud de Meta pour WhatsApp. L'appli mobile ne demande jamais les autorisations d'appel ou de SMS du téléphone (règles de l'App Store et de Google Play respectées), et aucune bibliothèque WhatsApp non officielle n'est utilisée. Twilio et Meta te facturent directement.

## Ce que ça fait

| Quoi | Comment |
|---|---|
| **Numéros par bot** | Tu relies ton compte Twilio, tu listes tes numéros et tu en donnes un à un bot (un numéro, un bot). Acheter un numéro est possible depuis l'écran, après confirmation (facturé chaque mois). « Régler les webhooks » pointe le numéro vers ton serveur. |
| **Appels entrants** | Twilio appelle le webhook signé, le serveur ouvre un flux audio (Media Streams) vers la boucle vocale du bot : il parle avec **sa propre voix**, s'interrompt quand on lui coupe la parole. Il annonce d'abord qu'il est un assistant IA qui répond pour toi et que l'appel est transcrit. Il peut prendre un message, proposer un rendez-vous (l'agenda Google : la création te demande ton accord), te **transférer** l'appel sur ton numéro, raccrocher. Après : transcription et résumé dans la carte d'appel de la discussion, ligne dans le journal, notification. Réglage « Le bot prend seulement un message » pour un simple répondeur. |
| **Appels sortants** | Outil `phone_call` (numéro, but) : **une carte d'accord à chaque appel** (jamais « Toujours », action irréversible, code du second facteur si tu l'as activé). L'appel commence par « Bonjour, ici {bot}, un assistant IA qui appelle de la part de {toi} » et « Cet appel est transcrit » (et enregistré seulement si tu l'as choisi, annoncé avant). Ensuite, plafonds et règles du serveur s'appliquent quoi que dise la carte. |
| **Accord par téléphone** | Option : si un accord attend depuis N minutes, ton téléphone sonne ; tu réponds « oui » / « non » ou 1 / 2. Jeton à usage unique lié à cet accord et à cet appel (10 min), signature Twilio vérifiée. Jamais pour un paiement, une suppression, le coffre, ton ordinateur ou une action irréversible : ceux-là restent à l'écran. Sans réponse, rien ne change : l'accord reste dans l'appli et en notification. |
| **SMS** | Comme Telegram : une personne inconnue reçoit un code d'accès, rien n'arrive au bot tant que tu ne l'as pas acceptée (Réglages du bot → Canaux) ; ensuite ses SMS arrivent dans un fil à son nom, la réponse repart par SMS. **STOP** (ARRET, UNSUBSCRIBE…) coupe tout de suite, START rétablit. Outil `sms_send` : carte à chaque SMS, signé « — {bot}, assistant IA de {toi} ». Tes propres SMS ne comptent comme toi que si tu l'actives (un numéro d'expéditeur peut être usurpé) : `!etat`, `!taches`, `!stop`, `!usage`, `!memoire`, `!aide`, ou un message au bot. Jamais d'accord par SMS. |
| **WhatsApp** | API WhatsApp Business Cloud officielle. Toi : tes messages sont les tiens, tes notes vocales sont transcrites, les accords arrivent avec deux boutons « ✅ Oui » / « ❌ Non » (sauf paiements, coffre, ordinateur). Les autres : code d'accès comme sur les autres canaux. Le bot ne répond qu'**à l'intérieur des 24 heures** qui suivent le dernier message de la personne et ne commence jamais une conversation ; en dehors, seul toi reçois les notifications, par **ton modèle approuvé**. STOP respecté. |
| **Règles** | Jours et heures autorisés (fuseau horaire), appels et SMS par jour, minutes par appel, plafond de dépense mensuel (sur tes estimations de coût), enregistrement (jamais / annoncé), transfert, liste d'opposition. Le journal « Appels et messages » montre tout, avec durée et coût estimé. |

## Mise en route (propriétaire)

### 1. Twilio (appels et SMS)

1. Crée un compte sur twilio.com et passe-le en compte payant (un compte d'essai n'appelle que des numéros vérifiés).
2. Console → **Account info** : copie l'**Account SID** (`AC…`) et l'**Auth Token**. Tu peux aussi créer une clé d'API (`SK…` + secret) : donne alors aussi l'Auth Token, qui sert uniquement à vérifier la signature des webhooks.
3. Réglages → Téléphonie → **Compte Twilio** : colle-les. Ils sont gardés chiffrés (clé de données du serveur), jamais réaffichés, jamais donnés à un bot. Si tu as déjà réglé les appels de rappel (Réglages → Voix), ce compte est repris tel quel.
4. Un numéro : **Phone Numbers → Buy a number** dans la console, ou « Acheter un numéro » dans l'écran. En France, un numéro demande une adresse et des justificatifs (Regulatory Bundle) : Twilio le dit à l'achat. Choisis un numéro « Voice » et « SMS » (beaucoup de numéros fixes français ne reçoivent pas de SMS : pour les SMS, prends un numéro mobile ou un numéro d'un autre pays qui les accepte).
5. « Afficher mes numéros Twilio » → **Ajouter**, choisis le bot, puis **Régler les webhooks**. À la main, dans la console, numéro → *Voice Configuration* : « A call comes in » = Webhook, `https://TON-SERVEUR/api/telephony/twilio/voice`, HTTP POST ; *Messaging* : « A message comes in » = `…/api/telephony/twilio/sms`, POST ; *Call status changes* = `…/api/telephony/twilio/status`.
6. `PUBLIC_URL` doit être l'adresse **https** publique du serveur (Twilio la signe, et ouvre le flux audio en `wss://…/api/telephony/twilio/stream`). Le proxy devant le serveur doit laisser passer les WebSocket (Caddy et Coolify le font par défaut).
7. La voix : le bot parle avec la reconnaissance et la synthèse vocales réglées dans Réglages → Voix (et sa propre voix, Réglages du bot → Voix). Sans elles, un appel entrant entend « personne ne peut prendre votre appel » et apparaît « sans réponse » dans le journal.
8. Règles : ton propre numéro (transferts, accords par téléphone), jours et heures, plafonds, liste d'opposition.

### 2. WhatsApp (API Cloud officielle de Meta)

1. **developers.facebook.com** → *Create app* → type *Business* → ajoute le produit **WhatsApp**. Relie (ou crée) un **compte WhatsApp Business** (WABA) dans ton Business Manager et vérifie l'entreprise si Meta le demande (au-delà des limites d'essai).
2. *WhatsApp → API Setup* : ajoute ton **numéro professionnel** (il ne doit pas être utilisé dans l'appli WhatsApp en même temps) ; note le **Phone number ID** et le **WhatsApp Business Account ID**.
3. **Jeton permanent** : Business settings → *System users* → crée un utilisateur système (Admin), donne-lui l'appli et le WABA, génère un jeton avec `whatsapp_business_messaging` et `whatsapp_business_management`.
4. *App settings → Basic* : copie la **clé secrète de l'appli** (App secret).
5. Réglages → Téléphonie → **WhatsApp** : colle Phone number ID, WABA ID, jeton, clé secrète, ton numéro WhatsApp, le bot qui répond. Enregistre : l'écran affiche une **Callback URL** et un **Verify token**.
6. *WhatsApp → Configuration → Webhook* → *Edit* : colle la Callback URL et le Verify token, *Verify and save*, puis **abonne le champ `messages`**.
7. **Modèle de notification** (pour te joindre après 24 h de silence) : *WhatsApp Manager → Message templates → Create*, catégorie **Utility**, langue (ex. `fr`), nom par ex. `sklubot_notification`, texte avec une variable : « Sklubot : {{1}} ». Soumets-le ; une fois **approuvé**, écris son nom et sa langue dans l'écran. Sans modèle, tu reçois les notifications seulement dans les 24 h qui suivent ton dernier message.
8. Passe l'appli en mode *Live* (politique de confidentialité exigée par Meta).

## Coûts (à vérifier sur les grilles officielles, ils changent)

- **Twilio** : un numéro coûte quelques euros par mois (plus en France pour un mobile) ; appel sortant vers un mobile français de l'ordre de 0,03 à 0,15 € la minute, entrant un peu moins ; flux Media Streams compté comme la minute d'appel ; SMS vers la France autour de 0,07 à 0,08 € (un SMS long compte plusieurs segments). Enregistrement : stockage facturé. Voir twilio.com/pricing.
- **WhatsApp** : Meta facture les messages de modèle (par message depuis juillet 2025, selon la catégorie et le pays) ; les réponses dans la fenêtre de 24 h ouverte par la personne sont gratuites. Voir developers.facebook.com/docs/whatsapp/pricing.
- **Voix** : la reconnaissance et la synthèse vocales de l'appel coûtent ce que coûtent tes services de voix (rien avec whisper.cpp et Piper/Kokoro hébergés).
- Dans Sklubot, mets tes propres estimations (coût d'une minute, d'un SMS) : le **plafond mensuel** bloque appels et SMS dès qu'il serait dépassé. C'est une estimation, pas la facture de Twilio.

## Règles et droit (France / UE) — ce que le code fait, ce qui reste à toi

- **Transparence IA** (règlement européen sur l'IA, art. 50) : chaque appel commence par dire qu'un assistant IA parle pour toi ; chaque SMS envoyé par `sms_send` est signé « assistant IA de… ».
- **Enregistrement** : jamais par défaut (seule la transcription est gardée, et annoncée) ; si tu choisis « enregistré », l'appel le dit avant que l'enregistrement commence. Informer avant d'enregistrer est exigé par le RGPD et la CNIL.
- **Démarchage** : en France, les appels non sollicités ne sont permis qu'en semaine, 10 h–13 h et 14 h–20 h, au plus 4 fois par mois pour une même personne (Code de la consommation, art. L223-1 et suivants, décret n° 2022-1313). Les heures par défaut (lun-ven, 10 h–20 h) se règlent dans l'écran ; pour de la **prospection**, consulte **Bloctel** (bloctel.gouv.fr) et ajoute les numéros opposés à ta liste d'opposition : Sklubot ne consulte pas Bloctel lui-même (accès réservé aux professionnels inscrits).
- **SMS** : STOP respecté tout de suite ; un SMS commercial doit contenir un moyen gratuit de se désinscrire et respecter les horaires de la FFTélécoms / Code des postes — un bot ne doit pas servir à de la publicité de masse (plafond quotidien).
- **WhatsApp** : seulement l'API officielle, seulement des personnes qui ont écrit d'abord (opt-in), réponses dans les 24 h, modèle approuvé pour tes propres notifications, STOP respecté. Les règles de Meta (WhatsApp Business Policy) interdisent certains secteurs et le démarchage non sollicité.
- **Opérateurs** : les numéros français doivent servir à l'usage déclaré (Regulatory Bundle Twilio). Pas d'usurpation de numéro : un appel sortant part toujours d'un numéro que tu possèdes chez Twilio.
- **Données** : transcriptions et journal restent sur ton serveur ; Twilio et Meta traitent l'audio et les messages comme sous-traitants (leurs contrats DPA).

## Sécurité

- Webhooks Twilio : signature `X-Twilio-Signature` (HMAC-SHA1 de l'Auth Token) vérifiée sur chaque requête, et le compte (`AccountSid`) doit être le bon. Webhook WhatsApp : `hub.verify_token` aléatoire par compte, puis `X-Hub-Signature-256` (HMAC-SHA256 de la clé secrète de l'appli) sur le corps brut.
- Un flux audio ne s'ouvre qu'avec un ticket à usage unique (2 min) créé par le webhook signé pour **cet** appel.
- La personne au téléphone n'est jamais toi : ses mots arrivent comme ceux d'une personne extérieure (tour prudent, chaque action te demande d'abord, un secret prononcé est masqué). Même un appel venant de ton numéro est traité ainsi (un numéro appelant peut être usurpé) ; pour parler au bot avec tes droits, utilise l'appel de l'appli.
- `phone_call_transfer` ne transfère que vers **ton** numéro (réglé par toi) ; le bot ne choisit jamais le numéro.
- Clés : chiffrées avec la clé de données du serveur, jamais renvoyées à l'écran ni au modèle.

## Pour les développeurs

Code : `server/src/telephony/` (`twilio.ts` compte, REST et signatures ; `phonestore.ts` numéros, règles, opposition, STOP, journal ; `audio.ts` μ-law ↔ PCM ; `phonebridge.ts` Media Streams ↔ `voice/session.ts` ; `phoneline.ts` l'appel en direct ; `sms.ts` ; `whatsapp.ts` ; `approvalcall.ts` ; `tools.ts` ; `routes.ts`). Écran : `web/src/components/TelephonySettings.tsx`, `TelephonyWhatsApp.tsx`. Tests : `server/test/telephony-twilio.test.ts`, `server/test/telephony-whatsapp.test.ts` (faux Twilio et faux Meta : `TWILIO_API_BASE`, `WHATSAPP_API_BASE`). Délais de silence d'un appel : `PHONE_SILENCE_WARN_MS` (45 s), `PHONE_SILENCE_END_MS` (15 s).
