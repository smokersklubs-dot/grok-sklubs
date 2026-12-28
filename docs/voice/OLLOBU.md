# Voix Ollobu — intégration dans Sklubot (28/12/2026)

Ollobu est le moteur vocal natif et gratuit de Sklubot : dictée avec transcription
en direct, appel compagnon épuré (une ligne), qualité premium, **aucun prix et
aucun frais par usage**. Il remplace l'ancien moteur (whisper.cpp + Piper/Kokoro
et fournisseurs payants) comme parcours par défaut ; les anciens fournisseurs
sortent du parcours par défaut (repliés dans Réglages → Voix) et ne restent
qu'en choix explicite. Le budget voix ne bloque plus jamais le parcours gratuit.

## Réglage « Voix Ollobu » (Réglages → Voix)

- **Adresse du serveur vocal** et **jeton** : hors du code. Le jeton est scellé
  dans les réglages du compte et n'est jamais réaffiché. L'opérateur peut
  fournir les valeurs par défaut par variables d'environnement :
  `OLLOBU_VOICE_URL` et `OLLOBU_VOICE_TOKEN` (adresse de confiance ; une adresse
  tapée par la personne passe par le garde-fou réseau habituel).
- **État de connexion** clair en français (bouton « Tester la connexion » →
  `GET /sante` du serveur vocal).
- **Consentement révocable** : à la première dictée ou au premier appel, l'accord
  est demandé à l'écran ; aucun audio ne part sans lui. Il se retire à tout
  moment dans Réglages → Voix, avec effet immédiat même si le serveur vocal est
  absent. L'accord est transmis au serveur vocal (`POST /consentement`).

## Parcours

- **Dictée** : micro et barre existants conservés (onde en direct, chrono, un
  appui commence / un appui finit), transcription affichée en direct dans le
  composeur et dans la barre. Audio envoyé à `POST /dictee` (`audio_base64`),
  en-têtes `X-Voix-Jeton` et `X-Ollobu-Client` (isolation par compte).
- **Appel** : la session d'appel existante écoute et parle via Ollobu
  (`/dictee` + `/appel`) ; affichage épuré en une ligne (dernière transcription),
  interruption possible, indicateur micro obligatoire. Garde-fou : l'audio
  renvoyé par Ollobu n'est joué que s'il correspond au texte demandé.
- **Serveur absent** : repli propre et silencieux sur la voix locale gratuite
  (whisper.cpp/Piper) quand elle existe ; sinon erreur française claire et la
  conversation écrite continue. Jamais de repli silencieux vers un fournisseur
  payant. Jeton refusé (401) et consentement manquant (403) : messages français
  exacts, sans envoi audio.

## Déploiement du serveur vocal

Le serveur Ollobu (`serveur_vocal.py`, dépôt voix-ollobu) écoute en local
derrière le reverse proxy HTTPS, avec son jeton. Renseigner ensuite l'adresse
HTTPS et le jeton dans Réglages → Voix (ou les variables d'environnement
ci-dessus), donner l'accord, tester la connexion.

## Rollback

Retirer l'accord ou l'adresse Ollobu dans Réglages → Voix : Sklubot revient
aussitôt à la voix locale gratuite / au navigateur. Aucune migration de données.

## Non prouvé à ce stade

Vrai serveur vocal HTTPS de production, latence réelle mesurée
(`latence.py --reel`), micro iPhone réel, enregistrements de voix à partir du
texte 12/25. Les tests livrés utilisent un faux serveur Ollobu local
(`server/test/voice-ollobu.test.ts` : dictée, appel, 403, 401, serveur absent
avec repli, révocation, jeton jamais renvoyé).
