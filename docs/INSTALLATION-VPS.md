# Installer Sklubot sur un VPS, depuis ton ordinateur

Tu n'as rien à installer sur ton ordinateur. Tout se passe sur le VPS ; ton ordinateur sert seulement à s'y connecter.

## Ce qu'il te faut

| | |
|---|---|
| **Un VPS** | Ubuntu 22.04 ou 24.04 (ou Debian 12). **4 Go de mémoire au minimum, 8 Go conseillés** : chaque ordinateur de bot éveillé en prend 2. 40 Go de disque. |
| **Ses accès** | L'adresse IP et le mot de passe administrateur (`root`), envoyés par l'hébergeur à la commande. |
| **Un nom de domaine** (conseillé) | Par exemple `bots.tonsite.fr`. Sans lui, pas de HTTPS : le micro, l'installation sur iPhone et la plupart des connexions OAuth aux applications (HubSpot, Notion…) ne marcheront pas. Si tu changes de domaine plus tard, mets à jour l'adresse publique dans `.env` : c'est elle qui sert d'adresse de retour après une connexion. |
| **Une clé Claude** (facultatif au début) | Sur console.anthropic.com. Sans clé, Sklubot démarre en mode démo, gratuit, pour tout visiter. |

## Étape 1 — Faire pointer le domaine vers le VPS

Chez le vendeur de ton nom de domaine, ajoute un enregistrement **A** : nom `bots` (ou ce que tu veux), valeur = l'adresse IP du VPS. Attends quelques minutes.

## Étape 2 — Lancer l'installation

**Le plus simple : le lanceur.** Télécharge le dossier `deploy` du dépôt, puis :

- **Windows** : double-clique sur **`Installer Sklubot sur mon VPS.cmd`**.
- **Mac** : ouvre le Terminal, tape `bash ` (avec un espace), glisse **`Installer Sklubot sur mon VPS.command`** dans la fenêtre, puis Entrée.

Il te demande l'adresse IP du VPS, puis le mot de passe (rien ne s'affiche pendant la frappe : c'est normal).

**À la main**, c'est la même chose en deux commandes. Ouvre un terminal (Windows : PowerShell) :

```bash
ssh root@ADRESSE_IP_DU_VPS
```

puis, une fois connecté au VPS :

```bash
curl -fsSL https://raw.githubusercontent.com/smokersklubs-dot/grok-sklubs/claude/trusting-knuth-awqogb/deploy/install.sh -o install.sh && SKLUBOT_BRANCH=claude/trusting-knuth-awqogb bash install.sh
```

## Étape 3 — Répondre aux deux questions

1. **Nom de domaine** : celui de l'étape 1. Laisse vide pour essayer sans domaine : le script te donne quand même une adresse **HTTPS** gratuite, `https://<ton-ip-avec-des-tirets>.sslip.io` (sslip.io renvoie ce nom vers ton IP ; les ports 80 et 443 doivent être ouverts). Avec une adresse IP privée, ou `SKLUBOT_NO_SSLIP=1`, c'est du **http simple, non chiffré** : le mot de passe passe en clair sur le réseau et le navigateur ne propose ni clés d'accès ni installation sur le téléphone — pour un essai ou un réseau local seulement.
2. **Clé Claude** : colle-la (laisse vide pour le mode démo).

L'installation dure 5 à 10 minutes. À la fin, l'adresse de ton Sklubot s'affiche en vert, avec un
**code d'installation** (par exemple `3f9a-c2e1-07bd`) : note-le, il te sera demandé à l'étape 4.

## Étape 4 — Créer ton compte

Ouvre l'adresse dans ton navigateur et crée ton compte en saisissant le **code d'installation** affiché à la fin
de l'étape 3. **Le premier compte créé est le tien** ; les inscriptions se ferment ensuite.

Pourquoi ce code : sans lui, quelqu'un qui tomberait sur ton serveur juste après l'installation, avant toi,
pourrait créer le premier compte et en prendre possession. Le code ne sert qu'une fois ; une fois ton compte
créé, il ne sert plus à rien. Tu l'as perdu ? Il est dans `/opt/sklubot/.env`, à la ligne `SKLUBOT_SETUP_CODE`.

Téléphone : voir [DEPLOIEMENT.md](DEPLOIEMENT.md) (iPhone : Safari → Partager → Sur l'écran d'accueil ; Android : `/telecharger`).

## Ensuite

Sur le VPS, dans `/opt/sklubot` :

| Pour… | Commande |
|---|---|
| Ajouter ou changer la clé Claude, le domaine | `nano .env` puis `docker compose -f docker-compose.vps.yml up -d` |
| Mettre à jour Sklubot (fait d'abord une sauvegarde) | `bash deploy/update.sh` |
| Sauvegarder les données (sans arrêt ; chiffrement, rotation, copie distante : [SAUVEGARDE.md](SAUVEGARDE.md)) | `bash deploy/backup.sh` |
| Vérifier qu'une sauvegarde se restaure (copie isolée, détruite à la fin) | `bash deploy/restore-drill.sh` |
| Voir ce qui se passe | `docker compose -f docker-compose.vps.yml logs -f sklubot` |
| Arrêter | `docker compose -f docker-compose.vps.yml down` |
| Recevoir un lien de connexion (mot de passe perdu) | `docker compose -f docker-compose.vps.yml exec sklubot node server/dist/sign-in-link.js ton@adresse.fr` |
| Vérifier un ordinateur de bot de bout en bout | `docker compose -f docker-compose.vps.yml exec sklubot node server/dist/desk-cli.js` (ou Réglages → Ordinateur → **Lancer le banc d'essai**) |
| Tout désinstaller | `sudo bash deploy/uninstall.sh` (voir plus bas) |

**Lien de connexion.** La commande affiche une adresse valable **15 minutes**, utilisable **une seule fois** : ouvre-la
et tu es connecté. Déjà utilisée ou expirée, elle répond « ce lien a expiré ou a déjà servi » : relance la commande
pour en avoir un nouveau.

**Nom du premier bot.** À la création du compte, tu choisis le nom et le rôle de ton premier bot (par défaut
« Juno », « Bras droit »). Pour changer ces valeurs par défaut sur tout le serveur, lance l'installation avec
`SKLUBOT_FIRST_BOT_NAME=Maya SKLUBOT_FIRST_BOT_LABEL="Associée"` (écrit dans `.env` seulement si tu les fournis).
Le nom reste modifiable ensuite dans les réglages du bot.

**Nombre de bots.** Par défaut il n'y a pas de limite. `SKLUBOT_MAX_BOTS=6` dans `.env` (puis
`docker compose -f docker-compose.vps.yml up -d`) limite toute l'installation à 6 bots, tous comptes confondus
(les salons de groupe ne comptent pas). Au-delà, la création est refusée avec un message clair : retire un bot
d'abord. Aucun bot n'est jamais supprimé à ta place.

**Ordinateurs des bots.** Réglages dans `.env` (puis `docker compose -f docker-compose.vps.yml up -d`) :

| Réglage | Défaut | Effet |
|---|---|---|
| `SKLUBOT_MAX_DESKTOPS` | 4 (choisi selon la mémoire à l'installation) | ordinateurs de bots éveillés en même temps sur tout le serveur ; compter ~1 Go chacun |
| `SKLUBOT_MAX_DESKTOPS_PER_ACCOUNT` | 1 | ordinateurs éveillés en même temps **par compte** : un compte dont les bots travaillent ne fait plus attendre les autres comptes. Un autre bot du même compte prend l'ordinateur s'il est inactif (le dossier personnel est gardé), sinon il attend son tour avec une carte claire |
| `SKLUBOT_MAX_DESKTOPS_PER_ACCOUNT_OPERATOR` | = `SKLUBOT_MAX_DESKTOPS` | la même chose pour ton compte (le premier créé) et les opérateurs : **exemptés par défaut** ; mets `1` pour les traiter comme les autres. Quand un client a besoin d'un ordinateur et que tout est pris, ton ordinateur inactif lui est prêté tout de suite (ou celui qui travaille, dès la fin de sa tâche) ; tu en gardes toujours un |

Conseil : `SKLUBOT_MAX_DESKTOPS` = le nombre de comptes qui travaillent en même temps, dans la limite de la mémoire
([CAPACITE.md](CAPACITE.md)).

## Voix du serveur (active par défaut, gratuite)

La dictée (le micro de la zone de saisie) et les appels vocaux passent par deux services auto-hébergés, **lancés par
défaut** avec Sklubot : **whisper.cpp** (voix → texte) et **Piper** (texte → voix). Ils marchent donc sur tous les
navigateurs, y compris là où le navigateur ne sait pas reconnaître la voix lui-même (iPhone/iPad avec Safari, Firefox,
Brave, beaucoup d'applications Android). Pendant un appel, **tu peux couper la parole au bot** (il se tait aussitôt et
sa réponse en cours est annulée). Rien à faire : `deploy/install.sh` et `deploy/update.sh` les démarrent avec le reste.

- **whisper.cpp** : image officielle `ghcr.io/ggml-org/whisper.cpp`, épinglée par empreinte (MIT). Le modèle
  (`base` multilingue par défaut, 142 Mo ; `WHISPER_MODEL=small`, 466 Mo, comprend mieux le français mais est plus
  lent) est téléchargé une fois dans le volume `whisper_models` par le petit service `whisper-model`, le seul à avoir
  Internet, qui s'arrête aussitôt. Poids Whisper d'OpenAI sous licence MIT. Un VPS de 2 vCPU transcrit une phrase en
  moins d'une seconde avec `base`.
- **Piper** : construit depuis `docker/piper` (version de `piper-tts` épinglée ; moteur sous GPL-3.0, lancé comme
  service séparé). Voix incluses : **`fr_FR-siwis-medium`** (voix par défaut, CC BY 4.0), **`fr_FR-upmc-medium`**
  (CC BY-SA 4.0), **`fr_FR-mls-medium`** (125 lecteurs, CC BY 4.0) et **`en_GB-vctk-medium`** (CC BY 4.0) : utilisation
  libre, y compris commerciale, en citant la source. **Chaque bot reçoit automatiquement sa propre voix** parmi elles
  (36 voix au catalogue) ; liste, licences et mémoire : [VOIX.md](VOIX.md). Moins de voix :
  `docker compose -f docker-compose.vps.yml build --build-arg PIPER_VOICES="fr_FR-siwis-medium fr_FR-upmc-medium" piper`
  (vérifie la licence de toute autre voix dans sa fiche ; `fr_FR-tom` est en AGPL, `en_US-ryan` en CC BY-NC-SA).
- **Réseau** : les deux ne sont que sur le réseau interne `sklubot_voice` (sans Internet), que seule l'application
  rejoint. Ils ne sont ni publiés, ni joignables par les ordinateurs des bots ; Caddy n'est pas concerné.
- **Mémoire** (estimations, en marche) : whisper `base` ≈ 300 à 500 Mo (plafond `WHISPER_MEM_LIMIT`, 1 Go par défaut ;
  avec `small` compte 0,9 à 1,2 Go et mets `WHISPER_MEM_LIMIT=2g`), Piper ≈ 210 Mo avec une voix, + 150 à 190 Mo par modèle utilisé
  (≈ 0,7 à 0,9 Go avec les quatre ; plafond `PIPER_MEM_LIMIT`, 1200 Mo par défaut). Soit **≈ 0,5 à 1,4 Go** de plus en
  tout avec `base`. Ils passent après l'application pour le
  processeur (`cpu_shares`) ; `WHISPER_THREADS` (4 par défaut) règle les fils de calcul de whisper :
  ne le monter que si des cœurs sont vraiment libres, trop de fils ralentit tout.
- **Les couper** : `SKLUBOT_VOICE_LOCAL=0` dans `.env`, puis `docker compose -f docker-compose.vps.yml up -d`. Les deux
  services restent en veille (quelques Mo) et Sklubot ne s'en sert plus : la voix repasse par le navigateur, ou par le
  service choisi dans Réglages → Voix.
- **Autres services** : `SKLUBOT_VOICE_STT_URL` / `SKLUBOT_VOICE_TTS_URL` remplacent les adresses par défaut
  (`http://whisper:8080`, `http://piper:5000`). **OpenAI** (payant, facultatif) : dans Réglages → Voix, choisis OpenAI
  et colle une clé d'API (scellée sur le serveur), ou mets `OPENAI_API_KEY` dans `.env`.
- Réglages → Voix → **Tester** prononce une phrase puis la retranscrit, et la page dit si la dictée du serveur est
  disponible. Si un service ne répond pas (modèle encore en téléchargement, service arrêté), Sklubot le voit en
  quelques secondes et les appels repassent tout seuls en mode navigateur.
- **Dictée** : sur un navigateur sans reconnaissance vocale, ou quand elle échoue, l'application enregistre le micro,
  le convertit en WAV 16 kHz et l'envoie au serveur (`POST /api/voice/transcribe`, une minute au plus par dictée,
  12 par minute et par compte). Sans voix du serveur, elle dit où l'activer (Réglages → Voix).

### Une voix par bot : automatique et gratuite (Kokoro + Piper), ou Fish Audio (payant, clé à toi)

Chaque bot a **sa propre voix sans réglage** : une voix gratuite différente lui est donnée automatiquement (Kokoro
d'abord pour sa qualité, puis Piper ; détails, licences et mémoire : [VOIX.md](VOIX.md)).

- **Kokoro** (texte → voix, gratuit, auto-hébergé, **actif par défaut**) : [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI)
  (Apache-2.0) avec le modèle [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (poids Apache-2.0). Image CPU
  officielle épinglée (`ghcr.io/remsky/kokoro-fastapi-cpu:v0.10.0`, modèle et voix inclus, plusieurs Go à
  télécharger la première fois à cause de PyTorch). Une cinquantaine de voix (anglais US/GB, français — une seule,
  `ff_siwis`, mêlée aux voix françaises de Piper —, espagnol, italien, portugais du Brésil, hindi, japonais, mandarin).
  Compte **≈ 1 à 1,5 Go de RAM** de plus quand il tourne (plafond `KOKORO_MEM_LIMIT`, 2 Go par défaut) ; toute la voix
  (whisper + Piper + Kokoro) ≈ 1,5 à 3 Go. `deploy/install.sh` et `deploy/update.sh` le laissent **en veille sous
  3,5 Go de mémoire** (`SKLUBOT_KOKORO=0` dans `.env`) : les bots parlent alors avec Piper. Pour le mettre en veille
  ou l'activer : `SKLUBOT_KOKORO=0` ou `1` dans `.env`, puis `docker compose -f docker-compose.vps.yml up -d`.
  S'il ne répond pas (démarrage, veille, panne), les bots repassent tout seuls sur Piper.
  Kokoro n'est que sur le réseau interne `sklubot_voice` (sans Internet, rien n'est téléchargé au démarrage), que seule
  l'application rejoint : il n'est ni publié, ni joignable par les ordinateurs des bots. Système de fichiers en
  lecture seule, aucun privilège. **Coolify** : rien à faire (pas de profil) ; ne lui donne pas de domaine.
- **OmniVoice laboratoire** : code Apache-2.0, **poids CC-BY-NC non commerciaux**. Désactivé par défaut,
  réservé aux essais non commerciaux explicitement configurés (`SKLUBOT_OMNIVOICE=1` et
  `SKLUBOT_OMNIVOICE_NONCOMMERCIAL_LAB=1`). Secret requis, poids locaux en lecture seule, worker CPU,
  WAV complet sans streaming, transcription de référence obligatoire. Le GPU n’est pas activé par ce conteneur.
  Voir `docker/omnivoice/NOTICE.md`. Il n’est pas la base de l’offre vendue.
- **OmniVoice** (texte → voix, gratuit, auto-hébergé, **en veille par défaut**) : clonage de voix zéro-shot
  (3–10 s d'échantillon → ta voix, 600+ langues) et conception de voix par description (« female, young adult,
  british accent »), via notre sidecar `docker/omnivoice/` (moteur [k2-fsa/OmniVoice](https://github.com/k2-fsa/OmniVoice),
  Apache-2.0 ; provenance complète et licences des poids dans `docker/omnivoice/NOTICE.md` — l'app desktop
  « OmniVoice Studio » est AGPL : seuls les concepts sont repris, aucun de son code). Mesuré en labo sur un VPS
  CPU (déc. 2026) : ≈ 15–25× le temps réel, donc inutilisable en conversationnel sur ce type de machine. Active-le
  (`SKLUBOT_OMNIVOICE=1`) sur une machine GPU ou très rapide, ou pointe Réglages → Voix (fournisseur OmniVoice)
  vers ton propre sidecar — y compris pour les voix off du studio vidéo, où la latence compte moins. Mémoire :
  modèle ≈ 2,4 Go + PyTorch CPU (plafond `OMNIVOICE_MEM_LIMIT`, 6 Go par défaut), volume `sklubot_omnivoice_data`
  pour les clones. Un clone est rattaché au compte qui l'a créé, supprimable par lui, et ne se crée que depuis un
  échantillon qu'il fournit : ne clone jamais la voix de quelqu'un sans son accord.
- **Pocket TTS** (texte → voix, gratuit, auto-hébergé, **actif par défaut**) : synthèse CPU temps réel de Kyutai
  (binaire Rust officiel épinglé, MIT ; chaque voix du catalogue garde sa licence, voir `docker/pocket/NOTICE.md`).
  Labo déc. 2026 sur VPS CPU : français ≈ 0,7–1,1× le temps réel (modèle résident par langue) — le candidat
  conversationnel local. Clonage de voix inclus mais conditionné aux poids gated Kyutai : acceptez les conditions
  sur Hugging Face avec votre compte et posez le jeton dans `POCKET_HF_TOKEN` (variable du service) ; sans jeton,
  les voix catalogue (dont `estelle` en français) fonctionnent et le clonage répond 503. Mémoire ≈ 1–2 Go
  (plafond `POCKET_MEM_LIMIT`, 2 Go par défaut). Veille : `SKLUBOT_POCKET=0`.
- **Fish Audio** (payant, facultatif) : chaque compte crée une clé d'API sur
  [fish.audio](https://fish.audio/app/api-keys/) et la colle dans Réglages → Voix (scellée sur le serveur, jamais
  renvoyée au navigateur). Seule l'API officielle est utilisée ; les voix sont désignées par leur identifiant public,
  rien n'est téléchargé. Le modèle `s3-pro-free` (et l'ancien `s2.1-pro-free`) est gratuit dans une limite d'usage raisonnable ; les autres sont facturés par Fish Audio (15 $ par
  million d'octets de texte pour `s3-pro`, le modèle par défaut), et chaque phrase lue apparaît dans Usage.
- **Réglages → Voix → « Voix des bots »** : chaque bot avec sa voix, **Écouter**, **Changer** ; avec une clé Fish
  Audio, **« Donner une voix Fish à tous mes bots »** propose une voix par bot (rien n'est dépensé avant ta
  confirmation). Dans les réglages d'un bot → **Voix** : voix gratuites, Fish Audio ou Kokoro, **Écouter**, **Choisir**. Respecte les conditions de Fish Audio et les droits de
  chaque voix (auteur affiché) ; ne clone jamais la voix de quelqu'un sans son accord.

## Une adresse e-mail pour chaque bot (facultatif)

Chaque bot peut recevoir des e-mails à sa propre adresse (`juno@bots.ton-domaine.fr`) et répondre par ton relais SMTP.

1. **DNS** : crée un enregistrement `MX` pour un sous-domaine (ex. `bots.ton-domaine.fr`) qui pointe vers le nom du
   VPS (un enregistrement `A` du même nom, ou celui de Sklubot). Utilise un sous-domaine dédié : ta boîte mail
   habituelle n'est pas touchée.
2. **`.env`** : `SKLUBOT_MAIL_DOMAIN=bots.ton-domaine.fr` et `SKLUBOT_MAIL_SMTP_PORT=2525`.
3. **Ouvrir le port 25** : `docker compose -f docker-compose.vps.yml -f deploy/docker-compose.mail.yml up -d` (le port
   25 public est relié au 2525 du conteneur, qui tourne sans privilège). Ouvre aussi le port 25 entrant dans le
   pare-feu du VPS (`ufw allow 25/tcp`).
4. **Le port 25 est souvent bloqué** par les hébergeurs (contre le spam), surtout en **sortie**, parfois en entrée
   (c'est le cas par défaut chez plusieurs grands hébergeurs et clouds ; vérifie la page « port 25 / SMTP » de la
   documentation du tien). Pour la **réception**, il faut que l'entrée soit ouverte : teste depuis une autre machine
   avec `nc -vz bots.ton-domaine.fr 25` ; si c'est fermé, demande le déblocage au support de l'hébergeur (souvent un
   formulaire dans sa console, parfois après une vérification du compte). Les **envois** des bots ne passent pas par le port 25 de ton
   VPS : ils partent par ton relais SMTP (port 587 ou 465), réglé dans Réglages → E-mail.
5. **Relais et DKIM** (Réglages → E-mail) : serveur SMTP de ton fournisseur, identifiant, mot de passe (scellé). Pour
   signer en DKIM, génère une clé (`openssl genrsa -out dkim.pem 2048`, puis
   `openssl rsa -in dkim.pem -pubout -outform der | base64 -w0`), publie `sklubot._domainkey.bots.ton-domaine.fr TXT
   "v=DKIM1; k=rsa; p=<clé publique>"`, colle la clé privée et le sélecteur `sklubot`. Ajoute aussi un SPF qui inclut
   ton relais et une politique DMARC sur le domaine d'envoi.
6. Dans les réglages du bot → **E-mail** : choisis l'adresse, les expéditeurs autorisés (vide = tout le monde) ; la
   réponse automatique est coupée par défaut.

À l'arrivée, chaque e-mail est vérifié (SPF, DKIM, DMARC enregistrés), limité en taille (10 Mo par défaut,
`MAIL_MAX_BYTES`) et en débit (`MAIL_PER_IP_MINUTE`, `MAIL_PER_SENDER_HOUR`), noté contre le spam, et **mis de côté**
si l'expéditeur n'est pas autorisé, si DMARC échoue ou s'il ressemble à du spam (tu peux le libérer d'un clic). Ce que
le bot lit d'un e-mail est du contenu extérieur : il ne peut pas lui donner d'ordres, et toute réponse demande tes mots
ou ton accord. Les e-mails d'accès (codes, liens de réinitialisation) sont masqués.

**Alternative sans port 25** : connecter une boîte Gmail ou Outlook existante (Applis) et utiliser un alias « + »
(`toi+juno@gmail.com`) — Gmail et Outlook.com livrent ces alias dans la boîte principale, Microsoft 365 aussi quand
l'adressage « plus » est actif sur le locataire (vérifie dans le centre d'administration Exchange) ; une routine « nouvel e-mail » filtrée sur `to:toi+juno@…` fait le tri.
Moins cloisonné (le bot lit la même boîte que toi), mais aucun DNS ni port à ouvrir.

## Espaces d'équipe (plusieurs personnes, mêmes bots)

Réglages → **Espaces d'équipe** : crée un espace, invite des personnes par lien (usage unique, 7 jours, lié à leur
adresse ; il permet de créer un compte même quand les inscriptions sont fermées), donne un rôle à chacune
(propriétaire, admin, membre, lecteur), puis partage un bot depuis ses réglages → **Partage** (tout l'espace ou une
liste, et qui répond aux demandes d'accord : toi seul, ou toi et les admins). Le bot garde tes applis, ton coffre et
ton budget ; les autres ne voient jamais ses réglages, fichiers ou secrets, et leurs messages n'autorisent jamais une
action en ton nom. La console d'admin montre les membres, les places (`SKLUBOT_WORKSPACE_SEATS`,
`SKLUBOT_WORKSPACE_MAX_SEATS`), la consommation par membre, le journal, l'export et l'effacement des données d'un
membre. L'usage personnel ne change pas. La connexion unique (SSO) n'est pas proposée.
La fiche objectifs et priorités de l'espace, les relances du travail en suspens et les décisions
déléguées à un membre sont décrites dans [TABLEAU.md](TABLEAU.md#fiche-de-léquipe-relances-et-décisions-déléguées-spec-09--v1-032-v1-033-v1-034).

## Désinstaller complètement

```bash
sudo bash /opt/sklubot/deploy/uninstall.sh --dry-run   # montre ce qui serait supprimé, sans rien toucher
sudo bash /opt/sklubot/deploy/uninstall.sh             # propose une sauvegarde, puis demande « OUI »
```

Le script commence par **proposer une sauvegarde** (base, bibliothèques des bots, dossiers de leurs ordinateurs,
plus une copie de `.env`) dans ton dossier personnel, hors du dossier qui va être effacé. Il demande ensuite de
taper **OUI**, puis retire, dans cet ordre :

1. les ordinateurs des bots (arrêtés d'abord : les outils Claude Code / Codex qui y tournent s'arrêtent avec eux) ;
2. les conteneurs de l'application : Sklubot, le proxy Docker filtrant, Caddy ;
3. les volumes : données, dossiers des ordinateurs des bots (profils de navigateur, connexions), certificats Caddy ;
4. les réseaux `sklubot_net`, `sklubot_docker` et `sklubot_voice` ;
5. les images construites ou téléchargées pour Sklubot (une image utilisée par un autre conteneur est gardée) ;
6. le dossier `/opt/sklubot` (code et `.env`).

À la fin, il affiche ce qui a été retiré et ce qui reste. Rien ne tourne plus. Docker lui-même, les règles du
pare-feu et tes autres conteneurs ne sont pas touchés. Le script peut être relancé sans risque.
Options : `--no-backup`, `--keep-images` ; sans terminal : `SKLUBOT_CONFIRM=OUI` et `SKLUBOT_BACKUP=1` ou `0`.

## Connecter Google / Microsoft / Slack

Gmail, Google Agenda, Google Drive, Outlook et Slack sont intégrés : tes données vont directement du fournisseur à ton
serveur, avec un « client OAuth » que tu crées une fois dans ton propre compte.

1. Dans Sklubot : **Connecter des applis** → choisis l'app (par ex. Gmail) → **Ajouter**.
2. Suis les étapes affichées (elles reprennent les guides officiels de Google, Microsoft ou Slack). Copie l'**adresse de
   retour** affichée et colle-la telle quelle dans la console du fournisseur :
   `https://<ton-domaine>/api/native/google/callback`, `…/microsoft/callback` ou `…/slack/callback`.
   Elle doit correspondre exactement à `PUBLIC_URL` (https, sans barre finale). Slack exige https.
3. Colle l'identifiant et le secret du client, puis **Enregistrer le client**.
4. Donne un libellé au compte (« perso », « pro »…) et clique **Se connecter avec …**. Recommence avec un autre libellé
   pour connecter un deuxième compte de la même app.
5. Slack : invite l'app dans les canaux qu'elle doit lire (`/invite @ton-app`). Pour des déclencheurs instantanés sans
   ouvrir de port, ajoute le jeton d'app `xapp-…` (Socket Mode, autorisation `connections:write`).

Ensuite, dans les réglages d'un bot → **Routines** → **Nouveau déclencheur depuis une app** : nouvel e-mail, nouveau
message Slack ou événement à venir. Si un compte affiche « Connexion requise », clique **Se reconnecter**. Google :
tant que l'app est en mode Test, seuls les « Test users » ajoutés peuvent se connecter.

## Mémoire : fichier d'échange et earlyoom (automatique)

Pendant l'installation (et à chaque relance du script), `deploy/memory-guard.sh` protège un petit serveur contre le
manque de mémoire. Il peut être relancé sans risque : il ne refait que ce qui manque et ne supprime jamais rien.

- **Fichier d'échange** (`/swapfile`), seulement s'il n'y a encore aucun swap : taille = la mémoire du serveur arrondie
  au Go supérieur, **au moins 2 Go, au plus 4 Go** (1 Go → 2 Go, 3 Go → 3 Go, 6 Go → 4 Go). Pas de fichier à partir de
  8 Go de mémoire, ni si le disque n'aurait plus 5 Go libres (la taille est réduite, et rien sous 1 Go), ni sur un
  disque Btrfs, ni si l'hébergeur l'interdit (certains VPS « conteneurs »). Il est ajouté à `/etc/fstab` et
  `vm.swappiness` passe à 10 (`/etc/sysctl.d/90-sklubot-swap.conf`) : le swap reste un filet de sécurité.
- **earlyoom** (paquet Debian / Ubuntu) : quand la mémoire disponible passe sous 6 % **et** le swap libre sous 20 %, il
  arrête un programme avant que le serveur ne gèle — d'abord les navigateurs des bots (Chromium, Chrome), jamais en
  priorité Sklubot (`node`), Caddy, SSH ni Docker. Réglage : `/etc/default/earlyoom` (si tu l'as modifié toi-même, il
  est conservé). Journal : `journalctl -u earlyoom`.
- Pour sauter cette étape : `SKLUBOT_SKIP_MEMORY_GUARD=1`. Pour la lancer seule : `sudo bash /opt/sklubot/deploy/memory-guard.sh`.

## Si ça coince

| Symptôme | Que faire |
|---|---|
| « Connection refused » ou rien à la connexion | Vérifie l'adresse IP et que le VPS est démarré chez l'hébergeur. |
| « Permission denied » | Mauvais mot de passe ; certains hébergeurs imposent un autre utilisateur que `root` (`ubuntu`, `debian`). |
| « Le code d'installation est manquant ou faux » | Recopie le code affiché à la fin de l'installation, ou lis-le avec `grep SETUP_CODE /opt/sklubot/.env`. |
| La page ne s'ouvre pas en https | Le domaine ne pointe pas encore vers le VPS (étape 1), ou les ports 80 et 443 sont fermés dans le pare-feu de l'hébergeur. |
| « Sklubot ne répond pas » en fin d'installation | Le journal s'affiche juste au-dessus : la cause y est. Le plus souvent, pas assez de mémoire (voir la section Mémoire ci-dessus ; `free -h` montre le swap). |
| Les bots ne répondent pas | Pas de clé de modèle : ajoute `ANTHROPIC_API_KEY` dans `.env` et mets `SKLUBOT_DEMO_MODE=0`. |

## Sécurité

- Sklubot crée les ordinateurs des bots avec le Docker du VPS : **réserve ce VPS à Sklubot**.
- Après l'installation, pense à remplacer la connexion par mot de passe par une clé SSH (ton hébergeur a un guide).
- Le fichier `/opt/sklubot/.env` contient tes clés : il n'est lisible que par l'administrateur. Ne le partage pas.
- Pare-feu des ordinateurs des bots : l'installation propose de couper leur accès à l'hôte, au service de métadonnées
  du fournisseur et aux réseaux privés (`deploy/bots-firewall.sh`, réversible avec `sudo bash deploy/bots-firewall.sh off`).
  Accepte : il est obligatoire si tu ouvres les inscriptions. Réglages → Docteur dit s'il est en place.
- `ALLOWED_EMAILS` n'est **pas** une authentification : l'adresse n'est pas vérifiée. Garde les inscriptions fermées
  et invite les gens.

### Clé de données dédiée et rotation (facultatif)

Par défaut, les secrets de la base (coffre, connexions, sauvegarde automatique, double authentification…) sont
scellés avec une clé dérivée de `SKLUBOT_SESSION_SECRET`. Pour pouvoir un jour changer l'un sans perdre l'autre :
```bash
cd /opt/sklubot
echo "SKLUBOT_DATA_KEYS=k1:$(openssl rand -base64 32)" | sudo tee -a .env
sudo docker compose up -d sklubot                                            # redémarre avec la clé
sudo docker compose exec sklubot node server/dist/rotatekey.js --dry-run     # ce qui serait rechiffré
sudo docker compose exec sklubot node server/dist/rotatekey.js               # rechiffre tout sous k1
```
Pour changer de clé : `SKLUBOT_DATA_KEYS=k2:<nouvelle>,k1:<ancienne>` (la nouvelle d'abord), redémarre, relance
`rotatekey.js`, puis retire `k1` quand le rapport dit « illisibles : 0 ». Détails : docs/DEPLOIEMENT.md, « Clé de
données ». La clé fait partie des secrets sauvegardés (chiffrés) : garde aussi une copie de `.env` hors du VPS.

### Renforcements facultatifs (rien n'est imposé)

- **Navigateur des bots** (fait, L48) : Chromium tourne avec l'utilisateur `browser` et son propre bac à sable, grâce
  au profil seccomp `docker/desktop/seccomp-chromium.json` (le profil par défaut de Docker plus les espaces de noms
  utilisateur, sans capacité ajoutée). Après la mise à jour, reconstruis les images (`bash deploy/update.sh`) : les
  ordinateurs se refont tout seuls quand ils ne servent pas. Détails : docs/DEPLOIEMENT.md et docs/SECURITE.md.
- **gVisor** (noyau isolé par conteneur) : installe `runsc` sur l'hôte (gvisor.dev/docs/user_guide/install/, il
  s'enregistre comme runtime Docker), puis dans `.env` : `SKLUBOT_DESKTOP_RUNTIME=runsc`. Les ordinateurs sont refaits
  à leur prochain usage. Vérifie ensuite le bureau et le navigateur avec le test d'ordinateur.
- **userns-remap** (root des conteneurs = utilisateur sans droit sur l'hôte) : option `"userns-remap": "default"`
  de `/etc/docker/daemon.json` (docs.docker.com/engine/security/userns-remap/). Elle s'applique à **tous** les
  conteneurs et change le propriétaire attendu des volumes : à faire sur une installation neuve, ou après avoir
  sauvegardé (`bash deploy/backup.sh`) et en sachant remettre les droits des volumes.
- **Disque** : `SKLUBOT_DESKTOP_DISK_QUOTA=20G` limite le disque propre de chaque ordinateur, là où Docker le sait
  (overlay2 sur un système de fichiers xfs monté avec `pquota`, btrfs, zfs ; ailleurs le réglage est ignoré, le journal
  le dit). Indépendamment, quand il reste moins de `SKLUBOT_DISK_FREE_MIN_MB` (2048 par défaut) sur le disque des
  données, Sklubot met en veille l'ordinateur inactif qui a le plus écrit et le dit dans le fil du bot.
  Et sous `SKLUBOT_COMPUTER_DISK_MIN_MB` (3072 par défaut), aucun **nouvel** ordinateur de bot n'est créé : le bot
  affiche une carte « disque presque plein » avec Continuer (un ordinateur déjà créé se rallume tant qu'il reste plus de
  `SKLUBOT_DISK_FREE_MIN_MB`).

## Utiliser tes abonnements Claude et ChatGPT (sans clé d'API)

1. Ouvre les réglages d'un bot → **Cerveau** → choisis « Claude — Sonnet (mon abonnement) » ou « ChatGPT (mon abonnement) ».
2. Clique **Se connecter sur l'ordinateur de …** : un terminal et la page de connexion s'ouvrent sur l'écran du bot, et la vue en direct s'ouvre en mode « prise de main ».
3. Connecte-toi avec ton compte Claude ou ChatGPT, puis **rends la main**. C'est fait : ce bot travaille désormais sur ton abonnement.

À savoir :
- La connexion est faite **par bot** (chaque bot a son propre ordinateur). Refais l'étape 2 pour chaque bot que tu veux brancher.
- Ce sont les outils officiels (Claude Code d'Anthropic, Codex d'OpenAI) avec ton compte : les limites de ton forfait s'appliquent, et c'est prévu pour **ton usage personnel** — ne fais pas travailler les bots de quelqu'un d'autre sur ton abonnement.
- Après une mise à jour, efface une fois l'ordinateur des bots existants (Réglages → Ordinateur → Effacer) pour qu'ils reçoivent la nouvelle image avec Claude Code et Codex.
- **Un bot coincé ?** Réglages du bot → Cerveau → **Redémarrer le moteur** : ce qu'il faisait s'arrête, ses demandes
  d'accord en attente expirent, et son moteur repart. La conversation est gardée.
- **Pourquoi mes bots n'apparaissent pas dans l'appli Claude ou ChatGPT ?** C'est voulu : chaque bot a son propre
  ordinateur et lance l'outil officiel (Claude Code ou Codex) pour chaque tour, avec ses propres routines et sa
  propre messagerie entre bots, gérées par Sklubot. Nous n'utilisons pas le mode « plusieurs bots » intégré à ces
  outils : les bots créés dans Sklubot ne s'affichent donc pas dans leurs applications de bureau, et inversement.

## Lecture du web et des réseaux (Agent Reach) — vague 7

Chaque ordinateur de bot contient **Agent Reach** (licence MIT, <https://github.com/Panniantong/Agent-Reach>, version **1.6.1**
épinglée) : un outil en ligne de commande qui **lit** le web, Reddit, X, Instagram, Facebook, YouTube, GitHub… et ne sait
rien publier. L'image `sklubot-desktop` l'installe avec `uv` depuis la **release GitHub** v1.6.1 (empreinte SHA-256
vérifiée), jamais depuis PyPI (un autre projet y porte le même nom), puis lance son `setup` par défaut.

- **Services joints par Agent Reach** (depuis l'ordinateur du bot, pas depuis le serveur) : `r.jina.ai` pour lire une
  page, **Exa** (`mcp.exa.ai`) pour la recherche web, et les sites eux-mêmes (reddit.com, x.com, youtube.com…). Si ton
  VPS filtre les sorties, autorise ces hôtes. Aucune clé n'est nécessaire pour ces deux services.
- **Connexions de lecture** : réglages du bot → **Lecture et clés** → « Se connecter » à côté de Reddit, X, Instagram ou
  Facebook. Une fenêtre s'ouvre sur l'écran du bot ; tu te connectes **toi-même** (utilise de préférence un compte
  secondaire). Le bot ne voit jamais ton mot de passe ; « Se déconnecter » efface la connexion.
- **YouTube** bloque souvent les adresses de centres de données (« Sign in to confirm you're not a bot ») : le bot le dit
  clairement et, si ton ordinateur est relié avec Sklubot Relais, propose de passer par lui.
- Après la mise à jour, **reconstruis l'image** (`docker compose -f docker-compose.vps.yml build desktop-image`, ou
  `npm run computer:build`) puis **efface une fois l'ordinateur des bots existants** (Réglages → Ordinateur → Effacer)
  pour qu'ils reçoivent Agent Reach et l'aide `sklubot-api`.
- On peut couper la famille d'outils « Lecture (Agent Reach) » bot par bot (réglages du bot → Outils).

## Relais d'identifiants pour les programmes des bots — vague 7

Un script lancé par un bot sur son ordinateur peut appeler une API avec une clé de ton coffre **sans que la clé entre
dans l'ordinateur** : il passe par Sklubot, qui ajoute la clé de son côté, seulement pour les hôtes liés à ce secret.

- À activer **bot par bot** : réglages du bot → **Lecture et clés** → « Les programmes peuvent utiliser mes clés »
  (désactivé par défaut). La première utilisation de chaque clé te demande ton accord ; après du contenu extérieur,
  chaque modification (POST, PUT, PATCH, DELETE) le redemande.
- Dans l'ordinateur : `sklubot-api "Nom du secret" GET https://api.exemple.com/v1/...` ; dans du code :
  `$SKLUBOT_RELAY_URL/<secret>/<hôte>/<chemin>` avec l'en-tête `X-Sklubot-Relay-Token: $SKLUBOT_RELAY_TOKEN`
  (fichier `~/.sklubot/relay.env`).
- Le relais (`/egress/…`) n'est joignable **que depuis le réseau interne** des ordinateurs des bots : le `Caddyfile`
  fourni répond 404 pour `/egress/` comme pour `/mcp/`, et Sklubot refuse toute requête passée par un proxy. Avec un
  autre reverse proxy (Coolify/Traefik…), garde ce blocage.

## Santé des clés, import d'un projet, liens temporaires — vague 7

- **Réglages → Clés et connexions** : l'état de chaque clé et connexion (fonctionne, clé refusée, à reconnecter,
  incertain, jamais vérifié). Vérification gratuite en lecture seule à l'enregistrement et une fois par jour
  (`HEALTH_EVERY_MIN`, 1440 par défaut). Quand une clé casse : une notification, une ligne dans la discussion du bot
  principal, et les routines qui en dépendent se mettent en pause.
- **Importer un projet** (même page) : dépose un `.env` et/ou un zip de compétences ; tu vois les noms et les hôtes
  devinés, jamais les valeurs, puis tu confirmes.
- **Liens temporaires** (Réglages → Pages) : quand un service vidéo demande l'adresse publique d'une image de
  référence, le bot peut publier un fichier de sa bibliothèque pour 1 h (24 h au plus) à l'adresse `/l/…`, révocable.
  Cette adresse doit rester publique (ne la bloque pas dans le proxy).
- **Outils payants** : prix d'une vidéo à annoncer avant l'appel avec `VIDEO_PRICE_USD` (facultatif ; sinon « prix
  inconnu » est annoncé) ; plafond quotidien par bot dans ses réglages (Lecture et clés → Outils payants).
