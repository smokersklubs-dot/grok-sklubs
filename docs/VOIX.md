# Voix des bots

Chaque bot répond en appel avec **sa propre voix**, sans réglage. Ce document liste les voix gratuites livrées avec
Sklubot, leurs licences, la mémoire qu'elles prennent, et comment donner des voix Fish Audio aux bots.

## Comment un bot reçoit sa voix

1. **Voix choisie** dans les réglages du bot (Fish Audio, Kokoro, Pocket TTS, OmniVoice laboratoire ou une voix gratuite Piper) : c'est elle.
2. Sinon, **voix automatique gratuite** (`server/src/voice/autovoice.ts`) : une voix de **Kokoro** d'abord (meilleure
   qualité, quand le Kokoro du serveur répond), puis de **Piper**, différente pour chaque bot du compte :
   - **stable** : tirée de l'identifiant du bot (empreinte FNV-1a), les bots étant pris dans l'ordre de création, donc un
     nouveau bot ne change jamais la voix des autres ;
   - **distincte** : une voix déjà prise par un autre bot du compte est sautée ; une fois toutes prises, les mêmes voix
     reviennent avec un autre débit et une autre expressivité (`length_scale`, `noise_scale`, `noise_w_scale`) ;
   - **féminine ou masculine** selon un indice : prénom du bot (liste de prénoms courants), libellé (« assistante »,
     « directrice »…), ou nom de la voix du navigateur qu'il avait ; sans indice, au hasard (stable) ;
   - **langue** : celle du bot, sinon celle du compte. Français : la seule voix française de Kokoro (`ff_siwis`) puis
     les voix françaises de Piper ; anglais : les voix Kokoro (af_/am_/bf_/bm_) puis celles de Piper ; espagnol,
     italien, portugais, hindi, japonais, mandarin : les voix Kokoro ; une autre langue prend celle du compte ;
   - **Kokoro absent ou en panne** : les bots reçoivent des voix Piper (même règle) jusqu'à son retour — vérifié en
     arrière-plan toutes les 30 secondes, comme whisper et Piper.
   La voix automatique s'applique tant que le compte parle avec Piper (le défaut) et qu'aucune voix unique n'a été tapée
   dans Réglages → Voix. Rien n'est écrit en base : supprimer un bot peut seulement changer la voix d'un bot créé après
   lui et qui avait dû céder sa voix à celui-ci.
3. Sinon, la voix par défaut du compte (Réglages → Voix).

## Kokoro (actif par défaut)

Kokoro-FastAPI (Apache-2.0), image CPU officielle épinglée `ghcr.io/remsky/kokoro-fastapi-cpu:v0.10.0`, modèle
Kokoro-82M et ses voix (Apache-2.0, <https://huggingface.co/hexgrad/Kokoro-82M>) inclus dans l'image. Voix données
automatiquement, meilleures d'abord (notes de `VOICES.md` du modèle) : anglais féminines af_heart, af_bella,
af_nicole, bf_emma, af_aoede, af_kore, af_sarah, af_alloy, af_nova, bf_isabella, af_sky, bf_alice, bf_lily ; anglais
masculines am_fenrir, am_michael, am_puck, bm_fable, bm_george, bm_lewis, am_echo, am_eric, am_liam, am_onyx,
bm_daniel ; français ff_siwis (données SIWIS, CC BY 4.0) ; espagnol ef_dora, em_alex ; italien if_sara, im_nicola ;
portugais pf_dora, pm_alex ; hindi hf_alpha, hf_beta, hm_omega, hm_psi ; japonais jf_alpha, jf_gongitsune, jf_nezumi,
jf_tebukuro, jm_kumo ; mandarin zf_xiaobei, zf_xiaoni, zf_xiaoxiao, zf_xiaoyi, zm_yunjian, zm_yunxi, zm_yunxia,
zm_yunyang. Écartées : les voix « santa ».

Service `kokoro` des fichiers compose : sans profil, réseau interne `voice` seulement, `read_only` avec des tmpfs
pour `/tmp` (mélanges de voix), `/app/api/temp_files` (lecteur web de l'image) et le dossier personnel, aucun privilège,
`pids_limit` 256, `cpu_shares` 512, `DOWNLOAD_MODEL=false` et `HF_HUB_OFFLINE=1` (rien n'est téléchargé : il n'a pas
Internet). Veille : `SKLUBOT_KOKORO=0` (Kokoro seul) ou `SKLUBOT_VOICE_LOCAL=0` (toute la voix locale) — le conteneur
dort au lieu de charger le modèle, et l'application n'utilise plus son adresse. `deploy/install.sh` et
`deploy/update.sh` mettent `SKLUBOT_KOKORO=0` sous 3,5 Go de mémoire.

## Outil vocal interne : profils personnels et conversation progressive

Le moteur interne réutilise le sélecteur de voix des compagnons, les réglages, la session audio et le Centre
d’évaluation. Son [dossier de réalisation](voice/INTERNAL-VOICE-ENGINE.md) contient les contrats, les étapes
d’installation, les preuves et les points restant à qualifier. Le [plan complet](voice/INTERNAL-VOICE-MASTER-PLAN.md)
décrit la création de plusieurs voix à partir d’un master personnel puis l’extension aux langues.

### Pocket TTS : candidat CPU avec clonage et flux natif

## Pocket TTS (actif par défaut)

Synthèse vocale CPU temps réel de Kyutai (binaire Rust officiel épinglé SHA-256, MIT) derrière notre sidecar
`docker/pocket/` (voir `docker/pocket/NOTICE.md` : chaque voix du catalogue garde sa licence HF). Une voix par
bot ou par compte, comme Kokoro : `fr:estelle`, `en:alba`…, plus vos clones (`clone:<id>`) quand les poids gated
sont débloqués avec un jeton Hugging Face (`POCKET_HF_TOKEN`, après acceptation des conditions Kyutai).
Mesuré en labo (VPS CPU partagé, déc. 2026) : synthèse française ≈ 0,7–1,1× le temps réel en mode résident —
le moteur conversationnel local, là où OmniVoice est 15–25× plus lent. Veille : `SKLUBOT_POCKET=0`.

## Moteur temps réel interne (appels)

Pour les appels, le serveur peut brancher un modèle voix-à-voix temps réel (Grok Voice de xAI via
`XAI_API_KEY` opérateur, ou OpenAI Realtime via la clé du compte) : conversation fluide en fractions de
seconde, outils délégués au bot (`ask_bot`), approbations toujours à l’écran. Activations :
- par compte : Réglages → Voix → modèle temps réel activé + clé du fournisseur ;
- **interne opérateur** : `SKLUBOT_REALTIME_INTERNAL=1` + `XAI_API_KEY` dans l’environnement du serveur —
  les appels du compte propriétaire partent alors sur Grok Voice sans réglage par compte.
Coût xAI mesuré au temps de session (0,08 $/min), écrit dans l’usage du compte à la fin de l’appel.

## Préparation interne des voix (`voice_prep`)

Le code Pocket TTS est MIT et les poids officiels sont CC-BY-4.0, avec attribution et conditions d’accès :
[dépôt](https://github.com/kyutai-labs/pocket-tts), [fiche modèle](https://huggingface.co/kyutai/pocket-tts).
Les poids ne sont ni inclus ni téléchargés automatiquement. Voir `docker/pocket/NOTICE.md`.
Profil Compose `pocket`, désactivé par défaut ; secret interne et modèle local requis. L’adresse et le secret
appartiennent à la configuration serveur, jamais aux champs URL/clé de compte du sélecteur.

Dans Réglages du compagnon → Voix → Pocket TTS : importer une référence de 2 à 30 secondes (10 Mio maximum),
saisir le nom et la transcription, confirmer les droits, puis créer, écouter et choisir le profil. Le worker
conserve le master, son empreinte et les dérivés dans un volume privé ; aucune voix personnelle n’est publiée
sur GitHub. La suppression retire le profil privé et efface les choix du propriétaire qui le désignaient.

### OmniVoice : laboratoire non commercial désactivé

Le code [OmniVoice](https://github.com/k2-fsa/OmniVoice) est Apache-2.0, mais la
[fiche des poids](https://huggingface.co/k2-fsa/OmniVoice#license) indique **CC-BY-NC**. Il ne constitue donc
pas le moteur retenu pour vendre ce service. Le tokenizer possède également ses conditions propres ; voir
`docker/omnivoice/NOTICE.md`. Aucun code de l’application AGPL « OmniVoice Studio » n’a été repris.

Le laboratoire demande `SKLUBOT_OMNIVOICE=1`, `SKLUBOT_OMNIVOICE_NONCOMMERCIAL_LAB=1`, une clé interne
et des poids locaux montés en lecture seule. Il est CPU et renvoie un WAV **après génération complète**.
L’installer sur un hôte GPU ne le rend pas automatiquement accéléré. Sa transcription de référence est
obligatoire : aucun Whisper implicite ni téléchargement de modèle. Ses presets par description ne constituent
pas une conversion garantie du timbre personnel en voix masculine ou féminine. Les performances réelles sont
à mesurer sur l’installation visée ; les anciennes estimations CPU ne sont pas une preuve de réception.

### Préparation et variantes (`voice_prep`)

L’outil natif travaille dans l’ordinateur Linux du compagnon. `clean` prépare un nouveau WAV 24 kHz ; `measure`
rapporte les niveaux ; `variant` prépare des candidats avec hauteur, résonance et tempo bornés. Six profils
sont proposés pour l’audition, pas certifiés comme identités naturelles. Le filtre Rubber Band est requis pour
les variantes ; son absence produit une erreur explicite. Aucun original n’est écrasé et un manifeste privé
relie source, réglages, versions et résultat. Les sorties doivent être écoutées avant de servir de référence
au clonage. Voir le dossier technique et les tests FFmpeg synthétiques.

## Voix gratuites livrées (Piper, `docker/piper`)

Licences relues sur chaque fiche `MODEL_CARD` de <https://huggingface.co/rhasspy/piper-voices> le 17/11/2026. Seules
des licences qui permettent l'usage commercial sont livrées.

| Modèle | Locuteurs | Licence | Données | Fiche |
|---|---:|---|---|---|
| `fr_FR-siwis-medium` (voix par défaut) | 1 (F) | CC BY 4.0 | SIWIS, University of Edinburgh (DataShare 10283/2353) ; affiné depuis hifi_tts_92 (Hi-Fi TTS, CC BY 4.0) | [fiche](https://huggingface.co/rhasspy/piper-voices/blob/main/fr/fr_FR/siwis/medium/MODEL_CARD) |
| `fr_FR-upmc-medium` | 2 (Jessica F, Pierre M) | CC BY-SA 4.0 | UPMC « pierre », MaryTTS (github.com/marytts/upmc-pierre-data) | [fiche](https://huggingface.co/rhasspy/piper-voices/blob/main/fr/fr_FR/upmc/medium/MODEL_CARD) |
| `fr_FR-mls-medium` | 125 | CC BY 4.0 | Multilingual LibriSpeech (openslr.org/94) | [fiche](https://huggingface.co/rhasspy/piper-voices/blob/main/fr/fr_FR/mls/medium/MODEL_CARD) |
| `en_GB-vctk-medium` | 109 | CC BY 4.0 | CSTR VCTK, University of Edinburgh | [fiche](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_GB/vctk/medium/MODEL_CARD) |

Moteur : Piper (`piper-tts` 1.8.0, OHF-Voice/piper1-gpl, GPL-3.0), lancé comme service séparé : Sklubot ne fait que
lui envoyer du texte en HTTP.

**Partage à l'identique (CC BY-SA, `fr_FR-upmc-medium`)** : la condition porte sur le modèle et ses dérivés. Sklubot
redistribue le modèle tel quel, avec sa licence et cette attribution ; la parole produite sert d'audio dans un appel et
ne fait pas de Sklubot un dérivé du modèle. (Lecture de la licence, pas un avis juridique.)

**Écartés** : `fr_FR-tom-medium` (AGPLv3), `en_US-ryan-*` et `en_GB-semaine-medium` (CC BY-NC-SA : pas d'usage
commercial), `en_US-lessac-*` (licence Blizzard 2013, recherche). `fr_FR-gilles-low` (CC0) est permis mais pas livré
(qualité basse, 16 kHz, et chaque modèle coûte de la mémoire) ; l'ajouter avec `PIPER_VOICES` si besoin.

### Les 36 voix du catalogue (`server/src/voice/piper.ts`)

Les prénoms sont inventés (ce ne sont pas ceux des lecteurs des corpus). Le genre a été classé d'après la hauteur
médiane de la voix (F0) mesurée sur une phrase synthétisée : moins de 125 Hz → masculine, plus de 190 Hz → féminine ;
les locuteurs entre les deux ne sont pas retenus.

**Qualité** : les voix `mls` viennent de livres audio enregistrés par des bénévoles, souvent avec un micro amateur ;
elles sonnent bruitées. Elles ne sont **plus données automatiquement** : en français, l'attribution automatique
n'utilise que Siwis (Kokoro et Piper), Jessica et Pierre, avec cinq débits différents. Les voix `mls` restent
choisissables à la main (Réglages → Voix). Pour une voix vraiment naturelle, Fish Audio (payant) reste au-dessus.

- **Français, féminines** : Siwis (siwis), Jessica (upmc #0), Camille, Léa, Chloé, Manon, Inès, Margaux, Juliette,
  Alix (mls #19, 69, 18, 3, 14, 62, 22, 25).
- **Français, masculines** : Pierre (upmc #1), Antoine, Hugo, Louis, Mathis, Gabriel, Arthur, Jules, Raphaël, Victor
  (mls #6, 52, 80, 36, 16, 13, 0, 10, 42).
- **Anglais (britannique), féminines** : Emma, Olivia, Grace, Sophie, Lucy, Ella, Amelia, Isla (vctk #74, 90, 3, 17,
  18, 11, 6, 1).
- **Anglais (britannique), masculines** : Oliver, Harry, George, Jack, Noah, Leo, Henry, Thomas (vctk #102, 97, 20,
  26, 12, 7, 95, 60).

### Requête envoyée à Piper

`POST /synthesize` avec `{ text, voice, speaker_id?, length_scale?, noise_scale?, noise_w_scale? }` (champs de
`docs/API_HTTP.md` et `src/piper/http_server.py` de piper1-gpl au tag v1.8.0). Un seul processus sert tous les
modèles : chacun est chargé à la première phrase qui le nomme, puis reste en mémoire. Un nom inconnu retombe sur la
voix par défaut. Sklubot lit `GET /voices` (toutes les 10 minutes) pour ne donner que des voix présentes.

### Mémoire (mesurée, CPU, piper-tts 1.8.0)

| État | RSS |
|---|---:|
| Démarré, voix par défaut chargée | ≈ 160 Mo |
| Après une première phrase | ≈ 210 Mo |
| + `fr_FR-upmc-medium` | ≈ 370 Mo |
| + `fr_FR-mls-medium` | ≈ 560 Mo |
| + `en_GB-vctk-medium` (les quatre) | ≈ 690 Mo |
| Les quatre, après de longs textes | ≈ 890 Mo |

Kokoro : ≈ 1 à 1,5 Go en marche (estimation : modèle de 82 M paramètres + PyTorch CPU ; non mesuré ici), plafond
`KOKORO_MEM_LIMIT` 2 Go. **Toute la voix** (whisper `base` 0,3 à 0,5 Go + Piper 0,2 à 0,9 Go + Kokoro 1 à 1,5 Go) :
≈ 1,5 à 3 Go ; sans Kokoro ≈ 0,5 à 1,4 Go.

Plafond `PIPER_MEM_LIMIT` : 1200 Mo par défaut (il était de 768 Mo pour une seule voix). Un compte francophone n'utilise
en général que les trois modèles français (≈ 560 Mo). Image : ≈ 290 Mo de modèles. Moins de voix :
`docker compose -f docker-compose.vps.yml build --build-arg PIPER_VOICES="fr_FR-siwis-medium fr_FR-upmc-medium" piper`
(la première est la voix par défaut).

## Voix Fish Audio pour tous les bots (payant, en un clic)

**Modèles (07/12/2026)** : `s3-pro` est le modèle par défaut (celui que Fish Audio recommande), `s3-pro-free` est le même
modèle gratuit dans une limite d'usage raisonnable. Les anciens `s2.1-pro`, `s2.1-pro-free`, `s2-pro` et `drama-3`
restent choisissables. Le son est demandé en WAV 44,1 kHz (au lieu de 24 kHz), pour garder la brillance de la voix.

**Branchement** : Sklubot parle directement à l'API officielle de Fish Audio (`api.fish.audio`), avec la clé du compte
scellée sur le serveur. Le serveur MCP de Fish Audio n'est pas utilisé : il sert aux assistants comme Claude (connexion
OAuth), pas à la voix en direct d'un bot. Après avoir enregistré la clé, le bouton **« Vérifier la clé Fish Audio »**
(`GET /voice/fish/check` → `GET /wallet/self/api-credit`) dit si la clé est acceptée et le crédit API restant, sans
rien facturer. Sans crédit, choisir `s3-pro-free`.

Avec une clé Fish Audio enregistrée (Réglages → Voix), le bouton **« Donner une voix Fish à tous mes bots »** propose
une voix différente par bot, populaire, dans sa langue, et du même genre quand c'est possible
(`server/src/voice/fishbulk.ts`). Proposer ne fait que lire la bibliothèque publique (`GET /model`, gratuit) : **aucun
crédit n'est dépensé et rien n'est enregistré avant ta confirmation**. « Écouter » fabrique un court échantillon (un
clic = une petite dépense Fish Audio, comme dans le choix de voix d'un bot).

Sont écartées : les voix qui imitent une personne réelle ou un personnage protégé (célébrités, politiques,
streamers, personnages de dessins animés, de jeux ou de films, titres du type « Prénom Nom ») et les voix de fantaisie
(ASMR, cris, chant…). Sont préférées : les voix marquées conversation, professionnelle, narration, assistant, calme,
chaleureuse…

## Un appel qui ne laisse jamais dans le silence (L154)

Pendant un appel (mode serveur, `server/src/voice/callflow.ts` et `session.ts`) :

- **Accusé oral** : si le bot n'a pas commencé à répondre au bout de 0,8 s, l'appel dit « D'accord, je regarde. » (ou une
  phrase proche). Une réponse rapide n'en a pas besoin.
- **« Je travaille encore. »** toutes les 30 s tant que le bot travaille et que rien n'a été dit (trois phrases qui
  tournent). Jamais pendant qu'un accord attend : c'est toi qu'on attend.
- **Réponse longue** : les 3 premières phrases (420 caractères au plus) sont lues, puis « La suite est écrite dans le
  chat. ». Le texte entier est toujours dans la discussion.
- **Accord à la voix** : quand le bot demande ton accord, l'appel le dit. Pour une action ordinaire, un **« oui » ou
  « non » net** répond à la carte (« oui merci », « non, pas maintenant » comptent ; « oui mais… », « peut-être » non).
  Deux réponses pas claires : la carte reste à l'écran. Ne se valident **jamais à la voix** : le plancher (une action
  qu'on ne peut pas défaire, comme un message envoyé, une publication ; une carte « toujours demandé »), un **paiement**,
  une **suppression**, une carte privée (carte bancaire, coffre, code, ton propre ordinateur), et tout appel d'un membre
  de l'espace qui n'est pas le propriétaire du bot. L'appel dit alors « celui-là se valide à l'écran ». Chaque accord
  donné à la voix est noté dans le journal.

Reste à faire (L154) : boîte d'envoi locale de la transcription, compte rendu gardé au redémarrage, rappel sortant, mot de
réveil, note vocale envoyée par le bot, choix du micro.

## Latence, limite d'appels et mode plein écran (21/12/2026)

- **Latence par étape** (`server/src/voice/latency.ts`) : à chaque tour, le serveur note le temps depuis la fin de ta
  phrase jusqu'au texte reconnu (`stt`), jusqu'à la première phrase de la réponse (`firstText`) et jusqu'au premier son
  envoyé (`firstAudio`). Une ligne par tour dans les journaux, sans aucun mot :
  `[voice] latency call=ab12cd stt=420ms firstText=980ms firstAudio=1310ms endSilence=800ms felt=2110ms`.
  `felt` = silence de fin de tour + premier son : ce que l'utilisateur ressent. L'appli reçoit aussi l'événement `latency`.
- **Fin de tour** : `VOICE_END_SILENCE_MS` (défaut 800, de 300 à 2000). Plus bas = réponse plus rapide mais risque de
  couper sur une petite pause.
- **Appels simultanés** (`server/src/voice/callslots.ts`) : `VOICE_MAX_CALLS` (défaut 3 au total) et
  `VOICE_MAX_CALLS_PER_USER` (défaut 2). Au-delà, l'appel est fermé (code 4429) et l'appli dit « Trop d'appels en cours ».
  Pourquoi 3 : une seule reconnaissance vocale sert tout le monde. En simulation (vraie classe d'appel, faux whisper aux
  vitesses mesurées ci-dessus, une phrase de 3 s toutes les 12 s), 3 appels gardent toutes les phrases même en contexte
  complet (3,6 s par phrase) ; à 4, la plupart sont perdues. Ne monter la limite qu'après un essai réel à 3 ou 4 appels.
- **Une seule file pour la reconnaissance** (`server/src/voice/sttqueue.ts`) : appels, dictée, vocaux et réunions passent
  un par un ; les phrases d'un appel passent avant le reste, et l'aperçu en direct n'est fait que si personne n'attend.
  Même simulation, 6 appels en français (1,6 s par phrase) : 11 phrases comprises sur 30 sans la file, 30 sur 30 avec.
- **Mode plein écran** (`web/src/components/CallStage.tsx`) : bouton plein écran dans la barre d'appel ; le compagnon en
  grand avec son halo (écoute, réfléchit, parle), les trois dernières lignes de sous-titres, Interrompre, micro, raccrocher.
  Échap ou « Réduire » revient à la barre.
- **Confidentialité affichée** : « Seuls les mots de l'appel sont gardés dans le chat, jamais le son » (plein écran et
  transcription dépliée). Le son n'a jamais été stocké ; c'est maintenant écrit pour l'utilisateur.

## Modèle vocal temps réel (option, L167)

Réglages → Voix → **« Modèle vocal temps réel »**, **désactivé par défaut**. Allumé, un appel parle à l'API Realtime
d'OpenAI : la réponse arrive en une fraction de seconde. Le modèle vocal **ne fait rien lui-même** : pour tout ce qui
demande le bot (outils, fichiers, mémoire, web, accords), il appelle une seule fonction, `ask_bot`, qui écrit la demande
dans la discussion du bot comme un message vocal ; le bot travaille comme d'habitude (accords et plancher inchangés : les
cartes se valident **à l'écran**) et sa réponse est lue par le modèle vocal.

- **Clé** : seulement celle que ton compte a déjà — la clé OpenAI enregistrée pour la voix (OpenAI choisi pour la
  transcription ou la voix), ou un fournisseur ajouté pour `api.openai.com` dans Réglages → Modèles. En mode hébergé,
  jamais la clé de l'opérateur. La clé reste sur le serveur : le navigateur envoie son micro au serveur, qui relaie.
- **Modèles** : `gpt-realtime-2.1-mini` (par défaut, le moins cher), `gpt-realtime-2.1`, `gpt-realtime-mini`,
  `gpt-realtime` ; 10 voix (`marin` par défaut).
- **Coût** : chaque réponse est comptée dans ton suivi des dépenses (« openai realtime <modèle> »), au prix publié
  (par million de jetons audio : 10 $ en entrée / 20 $ en sortie pour les « mini », 32 $ / 64 $ pour les autres).
- Sans clé : le réglage le dit, et l'appel garde la chaîne habituelle (transcription → bot → voix).

Sources (lues le 23/11/2026) : https://developers.openai.com/api/docs/guides/realtime-websocket,
https://developers.openai.com/api/docs/guides/realtime-conversations,
https://developers.openai.com/api/docs/guides/realtime-transcription, https://developers.openai.com/api/docs/pricing.
Code : `server/src/voice/realtime.ts`, `realtimecall.ts` ; routes `GET/PUT /api/voice/realtime`. Test :
`server/test/voice-realtime.test.ts` (faux serveur Realtime).

## API

Voir [API.md](API.md#server-mediated-voice-serversrcvoice) : `GET /voice/bots`, `GET /voice/piper/voices`,
`POST /voice/fish/bulk/propose`, `POST /voice/fish/bulk/apply`, et `provider: "piper"` dans les routes de voix par bot.

## Choix du micro (23/11/2026)

Pendant un appel, si ton ordinateur a plusieurs micros, un menu « Micro de l'appel » apparaît dans la barre d'appel. Ton choix est gardé dans ce navigateur. Si le micro se débranche, l'appel reprend tout seul avec le micro par défaut et te le dit.

## Étiquette « généré par IA » sur les voix de synthèse (29/11/2026)

Une note vocale du bot (`voice_note_send`) et une prise VoiceStudio portent la mention « généré par IA » dans leurs métadonnées (WAV : blocs `_PMX` et `LIST/INFO` ; MP3 : étiquette ID3) et, dans le chat, la ligne « 🔊 Voix générée par IA » sous le lecteur. Une étiquette déjà présente n'est jamais effacée (`server/src/aiaudio.ts`).

## Candidat streaming et qualification française (14/12/2026)

Les appels du pipeline serveur peuvent consommer le PCM progressif d'ElevenLabs et de Kokoro sous forme de courts WAV
autonomes. Les notes/prévisualisations et les autres fournisseurs conservent leur chemin fichier. La file native attend
les acquittements de lecture, borne les octets en attente et annule les morceaux d'une réponse interrompue ; le lecteur
Web décode dans l'ordre et conserve un seul sous-titre par phrase. Cela ne constitue pas une mesure de latence d'un
fournisseur réel ni une validation acoustique.

- [Protocole français et sélection des voix sans redevance](voice/FR-VOICE-QUALIFICATION.md) : corpus de 30 textes,
  mesures acoustiques, traces Web facultatives, licences, distinction sélection/référence/fine-tuning. Aucun résultat
  français ni entraînement n'est déclaré exécuté par ce protocole.
- [Parcours iPhone natif](../mobile/modules/sklubot-voice/IOS-QUALIFICATION.md) : adaptateur Apple de qualification,
  désactivé par défaut et dans les builds store ; compilation Swift et recette sur iPhone exigées avant ouverture.

Conserver le choix définitif des modèles, le budget de calcul et les tarifs de vente ouverts jusqu'aux mesures réelles.

## Banc réel, écran d'appel et mode dictée (21/12/2026)

Mesures faites dans un conteneur de 4 processeurs sans carte graphique, avec whisper.cpp (modèle small), Kokoro-FastAPI v0.10.0 et Piper 1.8.0, sur 6 phrases françaises de 2 à 4 s :

| Étape | Temps moyen | Remarque |
|---|---|---|
| Écoute, contexte complet (30 s lues) | 3,6 s | réglage par défaut de whisper.cpp |
| Écoute, contexte 256 (5,12 s) | 1,1 s | une erreur : « un devis » entendu « en train de vie » |
| Écoute, contexte 512 (10,24 s) | 1,6 s | même précision que le contexte complet |
| Écoute, contexte 512 + modèle `small-q8_0` | 1,2 s | même précision |
| Voix Piper (phrase entière) | 0,1 s | |
| Voix Kokoro (premier son) | 0,9 s | |

- `SKLUBOT_FAST_VOICE_STT` (défaut 1 dans les compose) : les segments français de 0,25 à 9 s envoyés au whisper.cpp privé utilisent 512 positions. Les segments plus longs gardent le contexte complet. `0` revient au contexte complet partout.
- `WHISPER_MODEL=small-q8_0` est proposé, pas imposé : le défaut reste `small` pour ne pas retélécharger un modèle lors d'un déploiement.
- Le temps ressenti hors modèle est d'environ 2,1 s (silence de fin 0,8 s + écoute 1,2 s + voix Piper 0,1 s). L'objectif de 1,5 s n'est pas atteint sur ce matériel ; le temps de la passerelle n'a pas été mesuré ici.
- Licences : whisper.cpp et ses poids MIT, Kokoro-82M et Kokoro-FastAPI Apache-2.0. Piper est sous GPL-3.0 (service séparé) et la voix fr_FR-siwis sous CC BY 4.0 : à trancher face à la règle « MIT / Apache seulement ».

**Écran d'appel** : l'aura du compagnon suit le vrai niveau sonore (micro de l'utilisateur quand il écoute, voix du compagnon quand il parle), un arc tourne quand il réfléchit, le compagnon flotte ; le tout s'arrête sous « réduire les animations ».

**Mode dictée** (`web/src/lib/dictation.ts`, `dictationPlan.ts`, `dictationPrefs.ts`, `audioImport.ts`) :
- le texte arrive dans la case pendant que l'on parle : phrase par phrase avec la voie serveur (morceau coupé à chaque pause de 0,7 s après au moins 2,5 s de parole, transcrit une seule fois), mot par mot avec la reconnaissance du navigateur ;
- arrêt au clic ou après un silence réglable (1,5 s, 2 s par défaut, 3 s ou bouton seulement) ;
- aucun envoi automatique, sauf l'option « Envoyer automatiquement à la fin de la dictée » (Réglages → Raccourcis, gardée sur l'appareil) ;
- menu « + » → « Transcrire un fichier audio » : mp3, m4a, wav, ogg décodés dans le navigateur, découpés en morceaux de 55 s, 10 min au maximum ; les mots arrivent dans la case ;
- limites de `/api/voice/transcribe` relevées à 30 morceaux par minute et 300 par heure et par personne.
- Vérifié dans Chrome avec un micro simulé : trois phrases arrivées dans la case 6,4 s, 10,6 s et 15,7 s après le clic, arrêt seul après 2 s de silence, rien envoyé ; un mp3 de 18 s transcrit en 5,9 s. Pas encore essayé sur un vrai iPhone ni un vrai Android.
