# Téléphonie : appels, SMS et WhatsApp pour tes bots

Tes bots peuvent avoir un vrai numéro de téléphone : répondre aux appels, appeler quelqu'un pour toi (avec ton accord), t'appeler pour te demander un accord, échanger par SMS, et répondre sur WhatsApp Business.

Ce sont des **canaux du bot**, comme Slack, Signal ou iMessage ([CANAUX.md](CANAUX.md)) : Réglages du bot → **Canaux** → « **SMS et appels (Twilio)** » et « **WhatsApp Business (API officielle)** ». Ce qui vaut pour tous tes bots (heures, plafonds, liste d'opposition, ton propre numéro, accords par téléphone, journal) est dans Réglages → **Téléphonie**.

La carte « WhatsApp » (appareil relié par QR code, [CANAUX.md](CANAUX.md)) reste telle quelle : WhatsApp Business est une **autre** carte, à côté, par l'API officielle de Meta.

Tout passe **par le serveur**, avec les **API officielles** de tes propres comptes : Twilio pour le téléphone et les SMS, l'API WhatsApp Business Cloud de Meta pour WhatsApp Business. L'appli mobile ne demande jamais les autorisations d'appel ou de SMS du téléphone (règles de l'App Store et de Google Play respectées). Twilio et Meta te facturent directement. Sklubot n'achète jamais de numéro.

## Ce que ça fait

| Quoi | Comment |
|---|---|
| **Un numéro par bot** | Réglages du bot → Canaux → « SMS et appels (Twilio) » : Account SID, Auth Token (ou clé d'API + Auth Token), le numéro, et à quoi il sert (SMS, appels, ou les deux). Sklubot vérifie auprès de Twilio que le numéro est bien à ce compte ; si le serveur a une adresse https publique (`PUBLIC_URL`), il pointe les webhooks du numéro vers lui, sinon il affiche les trois adresses à coller dans la console. Un numéro sert un seul bot. Le compte est scellé dans la ligne du canal (`bot_channels`, comme les jetons des autres canaux). |
| **Appels entrants** | Twilio appelle le webhook signé, le serveur ouvre un flux audio (Media Streams) vers la boucle vocale du bot : il parle avec **sa propre voix**, s'interrompt quand on lui coupe la parole. Il annonce d'abord qu'il est un assistant IA qui répond pour toi et que l'appel est transcrit. Il peut prendre un message, proposer un rendez-vous (l'agenda Google : le lire et y écrire te demandent chacun ton accord), te **transférer** l'appel sur ton numéro, raccrocher. Après : transcription et résumé dans la carte d'appel de la discussion, ligne dans le journal, notification. Réglage « Le bot prend seulement un message » pour un simple répondeur. |
| **Appels sortants** | Outil `phone_call` (numéro, but) : **une carte d'accord à chaque appel** (jamais « Toujours », action irréversible, code du second facteur si tu l'as activé). L'appel commence par « Bonjour, ici {bot}, un assistant IA qui appelle de la part de {toi} » et « Cet appel est transcrit » (et enregistré seulement si tu l'as choisi, annoncé avant). Ensuite, plafonds et règles du serveur s'appliquent quoi que dise la carte. |
| **Accord par téléphone** | Option : si un accord attend depuis N minutes, ton téléphone sonne ; tu réponds « oui » / « non » ou 1 / 2. Jeton à usage unique lié à cet accord et à cet appel (10 min), signature Twilio vérifiée. Jamais pour un paiement, une suppression, le coffre, ton ordinateur ou une action irréversible : ceux-là restent à l'écran. Sans réponse, rien ne change : l'accord reste dans l'appli et en notification. |
| **SMS** | Comme Telegram : une personne inconnue reçoit un code d'accès, rien n'arrive au bot tant que tu ne l'as pas acceptée (Réglages du bot → Canaux, les listes affichent « SMS ») ; ensuite ses SMS arrivent dans un fil à son nom, la réponse repart par SMS. **STOP** (ARRET, UNSUBSCRIBE…) coupe tout de suite pour tous tes bots, START rétablit. Outil `sms_send` : carte à chaque SMS, signé « — {bot}, assistant IA de {toi} ». Ton mobile se relie en envoyant par SMS le code affiché ; tes SMS ne comptent comme toi que si tu l'actives (un numéro d'expéditeur peut être usurpé) : `!etat`, `!taches`, `!stop`, `!usage`, `!memoire`, `!aide`, ou un message au bot. Jamais d'accord par SMS. |
| **WhatsApp Business** | API WhatsApp Business Cloud officielle, par bot. Toi : tu relies ton WhatsApp en envoyant le code affiché au numéro du bot ; ensuite tes messages sont les tiens, tes notes vocales sont transcrites, les accords arrivent avec deux boutons « ✅ Oui » / « ❌ Non » (sauf paiements, coffre, ordinateur). Les autres : code d'accès comme sur les autres canaux (les listes affichent « WhatsApp Business »). Le bot ne répond qu'**à l'intérieur des 24 heures** qui suivent le dernier message de la personne et ne commence jamais une conversation ; en dehors, seul toi reçois les notifications, par **ton modèle approuvé**. STOP respecté. |
| **Règles** | Jours et heures autorisés (fuseau horaire), appels et SMS par jour, minutes par appel, plafond de dépense mensuel (sur tes estimations de coût), enregistrement (jamais / annoncé), transfert, liste d'opposition. Le journal « Appels et messages » montre tout, avec durée et coût estimé. |

## Mise en route (propriétaire)

### 1. Twilio (appels et SMS)

1. Crée un compte sur twilio.com et passe-le en compte payant (un compte d'essai n'appelle que des numéros vérifiés).
2. Un numéro : **Phone Numbers → Buy a number** dans la console Twilio (Sklubot n'achète rien). En France, un numéro demande une adresse et des justificatifs (Regulatory Bundle) : Twilio le dit à l'achat. Choisis un numéro « Voice » et/ou « SMS » (beaucoup de numéros fixes français ne reçoivent pas de SMS : pour les SMS, prends un numéro mobile ou un numéro d'un autre pays qui les accepte).
3. Console → **Account info** : copie l'**Account SID** (`AC…`) et l'**Auth Token**. Tu peux aussi créer une clé d'API (`SK…` + secret) : donne alors aussi l'Auth Token, qui sert uniquement à vérifier la signature des webhooks.
4. Réglages du bot → Canaux → **SMS et appels (Twilio)** : colle l'Account SID, l'Auth Token, le numéro, coche SMS et/ou appels, « Connecter ». Les secrets sont gardés chiffrés (clé de données du serveur), jamais réaffichés, jamais donnés au bot.
5. `PUBLIC_URL` doit être l'adresse **https** publique du serveur : Sklubot règle alors lui-même les webhooks du numéro. Sinon (ou si Twilio refuse), la carte affiche les adresses à régler à la main dans la console, numéro → *Voice Configuration* : « A call comes in » = Webhook, `https://TON-SERVEUR/api/telephony/twilio/voice`, HTTP POST ; *Messaging* : « A message comes in » = `…/api/telephony/twilio/sms`, POST ; *Call status changes* = `…/api/telephony/twilio/status`. Le flux audio s'ouvre en `wss://…/api/telephony/twilio/stream` : le proxy devant le serveur doit laisser passer les WebSocket (Caddy et Coolify le font par défaut).
6. Envoie par SMS le **code de liaison** affiché au numéro du bot, depuis ton mobile (si tu veux piloter le bot par SMS).
7. La voix : le bot parle avec la reconnaissance et la synthèse vocales réglées dans Réglages → Voix (et sa propre voix, Réglages du bot → Voix). Sans elles, un appel entrant entend « personne ne peut prendre votre appel » et apparaît « sans réponse » dans le journal.
8. Réglages → **Téléphonie** : ton propre numéro (transferts, accords par téléphone), jours et heures, plafonds, liste d'opposition.

### 2. WhatsApp Business (API Cloud officielle de Meta)

1. **developers.facebook.com** → *Create app* → type *Business* → ajoute le produit **WhatsApp**. Relie (ou crée) un **compte WhatsApp Business** (WABA) dans ton Business Manager et vérifie l'entreprise si Meta le demande (au-delà des limites d'essai).
2. *WhatsApp → API Setup* : ajoute ton **numéro professionnel** (il ne doit pas être utilisé dans l'appli WhatsApp en même temps) ; note le **Phone number ID** et le **WhatsApp Business Account ID**.
3. **Jeton permanent** : Business settings → *System users* → crée un utilisateur système (Admin), donne-lui l'appli et le WABA, génère un jeton avec `whatsapp_business_messaging` et `whatsapp_business_management`.
4. *App settings → Basic* : copie la **clé secrète de l'appli** (App secret).
5. Réglages du bot → Canaux → **WhatsApp Business (API officielle)** : colle Phone number ID, WABA ID, jeton, clé secrète, et si tu l'as, le modèle de notification. « Connecter » : Sklubot vérifie le jeton auprès de Meta (le numéro affiché), puis montre une **Callback URL** et un **Verify token** propres à ce bot.
6. *WhatsApp → Configuration → Webhook* → *Edit* : colle la Callback URL et le Verify token, *Verify and save* (la carte passe à « webhook vérifié »), puis **abonne le champ `messages`**.
7. Depuis ton WhatsApp, envoie le **code de liaison** affiché au numéro du bot.
8. **Modèle de notification** (pour te joindre après 24 h de silence) : *WhatsApp Manager → Message templates → Create*, catégorie **Utility**, langue (ex. `fr`), nom par ex. `sklubot_notification`, texte avec une variable : « Sklubot : {{1}} ». Soumets-le ; une fois **approuvé**, indique son nom et sa langue en reconnectant la carte. Sans modèle, tu reçois les nouvelles seulement dans les 24 h qui suivent ton dernier message.
9. Passe l'appli en mode *Live* (politique de confidentialité exigée par Meta).

### Ce qu'il faut fournir

| Pour | Quoi |
|---|---|
| SMS et appels | Un compte Twilio payant, un numéro acheté chez Twilio (voix et/ou SMS), l'Account SID et l'Auth Token (ou une clé d'API + l'Auth Token) |
| Les webhooks | Une adresse **https publique** du serveur (`PUBLIC_URL`) que Twilio et Meta peuvent joindre, WebSocket autorisés |
| Les appels | Une reconnaissance et une synthèse vocales réglées (Réglages → Voix) |
| WhatsApp Business | Une appli Meta (type Business) avec WhatsApp, un WABA, un numéro professionnel, son Phone number ID, un jeton permanent d'utilisateur système, la clé secrète de l'appli, et un modèle « Utility » approuvé pour tes notifications |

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

- Webhooks Twilio (routes publiques, sans session par nature) : signature `X-Twilio-Signature` (HMAC-SHA1 de l'Auth Token du compte qui possède ce numéro, cet appel ou ce jeton d'accord) vérifiée sur chaque requête, et le compte (`AccountSid`) doit être le bon ; sinon 403 et rien ne se passe. Webhook WhatsApp Business : identifiant de webhook aléatoire par bot, `hub.verify_token` aléatoire par bot (comparaison à temps constant, 403 sinon), puis `X-Hub-Signature-256` (HMAC-SHA256 de la clé secrète de l'appli) sur le corps brut (401 sinon) ; un message adressé à un autre numéro de la même appli Meta est ignoré. Les tests d'isolement essaient ces routes avec les vrais identifiants d'un autre compte.
- Un flux audio ne s'ouvre qu'avec un ticket à usage unique (2 min) créé par le webhook signé pour **cet** appel.
- La personne au téléphone n'est jamais toi : ses mots arrivent comme ceux d'une personne extérieure (tour prudent, chaque action te demande d'abord, un secret prononcé est masqué). Même un appel venant de ton numéro est traité ainsi (un numéro appelant peut être usurpé) ; pour parler au bot avec tes droits, utilise l'appel de l'appli.
- Pendant l'appel, le bot n'a ni commandes, ni écran, ni fichiers, ni souvenirs ; ton profil et ton e-mail ne lui sont pas donnés (`agent/outsiders.ts`, comme pour une personne acceptée sur un canal). Ce qu'il dit est relu à mesure : une phrase qui cite quelque chose de privé n'est pas lue, la personne entend « Un instant, je dois vérifier avec {toi} », et le fil de l'appel te dit pourquoi.
- `phone_call_transfer` ne transfère que vers **ton** numéro (réglé par toi) ; le bot ne choisit jamais le numéro.
- Clés : chiffrées avec la clé de données du serveur (ligne du canal dans `bot_channels`, comme les autres canaux), jamais renvoyées à l'écran ni au modèle.
- Envois : chaque appel (`phone_call`), SMS (`sms_send`) ou message WhatsApp Business (`whatsapp_send`) vers quelqu'un d'autre passe par une carte d'accord à chaque fois (jamais « Toujours », marqué irréversible), puis par les règles du serveur ; les réponses aux personnes que tu as acceptées suivent les règles des canaux ([CANAUX.md](CANAUX.md)). Le bot n'a ces outils que si le canal correspondant est connecté.

## Pour les développeurs

Code : `server/src/telephony/` (`twilio.ts` REST et signatures ; `phonestore.ts` lignes des bots, règles, opposition, STOP, journal ; `twiliochannel.ts` le canal « twilio » et les SMS ; `whatsappcloud.ts` le canal « whatsapp_cloud » ; `audio.ts` μ-law ↔ PCM ; `phonebridge.ts` Media Streams ↔ `voice/session.ts` ; `phoneline.ts` l'appel en direct ; `tickets.ts` ; `approvalcall.ts` ; `tools.ts` ; `routes.ts`). Canaux : `channelroutes.ts` (`PUT|DELETE /bots/:id/channels/twilio`, `/bots/:id/channels/whatsapp-cloud`), `channeltypes.ts` (`sms`, `whatsapp_cloud` dans `CONTACT_CHANNELS`), `channelstore.ts`. Tables (migration 52, `server/src/migrations/052-telephony.ts`) : `phone_rules`, `phone_dnc`, `phone_optouts`, `phone_log`, `approval_calls`, `whatsapp_cloud_windows`. Écrans : `web/src/components/TelephonyChannels.tsx` (cartes du bot), `TelephonySettings.tsx` et `TelephonyLog.tsx` (Réglages → Téléphonie) ; galerie `section=telephonie` (`view=connected`, `view=settings`). Tests : `server/test/telephony-twilio.test.ts`, `server/test/telephony-whatsapp-cloud.test.ts` (faux Twilio et faux Meta : `TWILIO_API_BASE`, `WHATSAPP_API_BASE`), `server/test/isolation.test.ts`. Délais de silence d'un appel : `PHONE_SILENCE_WARN_MS` (45 s), `PHONE_SILENCE_END_MS` (15 s).
