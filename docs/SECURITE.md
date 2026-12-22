# Sécurité : ce que Sklubot fait pour toi (lot 1, 22/11/2026)

Ce document explique, avec des mots simples, les protections ajoutées au lot 1 de sécurité. Chaque point renvoie à la
ligne de la liste `docs/audits/A-FAIRE.md` et au fichier qui le fait.

## Ce qui part est ce que tu as validé (L29)
- Avant d'envoyer un e-mail (Gmail, ou l'adresse du bot), Sklubot relit le message tel qu'il va partir et compare son
  **empreinte** avec le texte que tu as validé. Si ça ne correspond pas (par exemple un texte trop long qui serait coupé),
  **rien ne part**.
- Après l'envoi, Sklubot va voir dans les **« Envoyés »** (Gmail, Outlook). Absent ou différent : une ligne te prévient
  dans le chat du bot. Fichier : `server/src/native/mailproof.ts`.

## Pas de copie de voix ou de visage sans accord (L30)
- Avant de cloner une voix, échanger un visage, créer un avatar parlant… une carte te demande : **« C'est toi, ou la
  personne a donné son accord écrit ? »**. Refuser = rien n'est copié. Jamais « Toujours ». (`server/src/agent/consent.ts`)
- Les images créées par les bots portent l'étiquette **« généré par IA »** (IPTC, dans le fichier). Les vidéos pas encore.

## Les pièges des pages, e-mails et documents (L33, L35, L36)
- Un **clic** qui emmène le bot vers un autre site après avoir lu du contenu extérieur est **signalé** (à toi et au bot).
- Après du contenu extérieur, fouiller **tes notes, tes conversations, ton coffre ou tes fichiers** demande ton accord,
  sauf si tes propres mots le demandaient.
- Après du contenu extérieur, **modifier une page que d'autres peuvent ouvrir** demande ton accord avant tout changement,
  avec le texte avant et après ; « Toujours » ne vaut que pour cette page. Un test (`server/test/online-writes.test.ts`)
  oblige à classer tout nouvel outil qui écrit. (`server/src/agent/onlinewrites.ts`)
- La prudence **dure autant que le contenu lu reste dans la conversation** : au message suivant, avec « Continuer » et dans
  une routine créée à ce moment-là, publier, retenir une note, créer une routine, écrire à un autre bot ou dans une appli
  demande ton accord, sauf si tes propres mots le demandaient. Une nouvelle conversation l'efface ; un résumé automatique
  qui remplace ce contenu aussi. À ces messages suivants, regarder dans tes notes et ouvrir un site restent libres : ils ne
  demandent que dans le tour qui a lu ce contenu. (`server/src/agent/outsidemark.ts`)
- **Adresses qui portent des données** : après du contenu extérieur, une adresse composée par le bot (ni un lien reçu, ni
  tes mots) qui contient un long texte, une chaîne illisible, des coordonnées ou une ligne de tes notes demande ton accord,
  même sur un site déjà lu. La carte montre l'adresse entière. (`server/src/agent/addressdata.ts`)
- **Ordinateur Linux du bot** : après du contenu extérieur, une commande demande ton accord si elle lit ses fichiers, le
  dossier de l'équipe ou des identifiants puis contacte Internet, ou si elle envoie des données vers un site que ni lui ni
  toi n'avez cité ou ouvert. Installer, cloner, télécharger ne demandent rien. (`server/src/agent/shellsend.ts`)
- **Ce que cela ne couvre pas.** Pour les commandes, c'est une lecture des mots de la commande : un programme écrit par le bot
  peut encore envoyer des données sans carte, et la règle « Seulement une liste » ne s'applique pas à ces programmes (voir
  « Accès à Internet par bot »). Les bots par abonnement (Claude Code, Codex) ont leur propre terminal, que ces cartes ne
  voient pas. Tant qu'un vrai mur réseau n'entoure pas l'ordinateur, n'y laisse rien que tu ne voudrais pas voir sortir.
- Des **bancs de tests** jouent, à chaque modification, un bot qui obéit à tous les pièges : `injection-bench.test.ts` (envoi,
  publication, mémoire, routine, autre site), le même sur un ordinateur Linux avec des commandes
  (`injection-bench-linux.test.ts`), et sur plusieurs messages ou un même site (`injection-carry.test.ts`, dans
  `server/test/`). Ils prouvent que **ces cas-là** attendent ton accord, pas que tout piège est impossible ; ils comptent
  aussi les cartes d'un usage courant (aucune).

## Le service lui-même (L37)
- Changer de mot de passe déconnecte les autres appareils ; essais limités par adresse IP ; aucun fichier `.map` publié ;
  un compte ne voit rien d'un autre (tests d'isolation) ; SPF/DKIM/DMARC vérifiés à la réception.
- Nouveau : avec la double authentification, **changer d'adresse e-mail demande le code** ; les noms (compte, bots) sont
  sur une seule ligne (pas de fausses consignes cachées dans un nom) ; les règles du contrôle des compétences sont testées
  contre les textes piégés qui font ramer (ReDoS).

## Pas de test de sécurité chez les autres (L38)
- Un bot ne lance jamais de scanner (nmap…), de devineur de mots de passe ou d'outil d'attaque contre un système qui
  n'est pas à toi. Tu peux lister tes propres sites dans **Réglages du bot → Sécurité → Hôtes que ce bot peut tester**.
- Une compétence importée qui parle de ces outils reçoit un avertissement.
- **Grille de tri d'un rapport de faille** (pour l'administrateur) : 1) reproductible sur ton serveur ? 2) touche-t-il
  les secrets, les accords ou l'isolation entre comptes ? → urgent ; 3) seulement l'apparence ou un message ? → normal ;
  4) demande un accès que l'attaquant n'a pas (machine, session) ? → à noter. Ne teste jamais sur un serveur d'autrui.

## Où vont tes bots (L39)
- **Réglages du bot → Sécurité** : la liste des sites contactés (le site seulement, jamais la page), avec « nouveau » et
  « après contenu extérieur ». Option **« Alerte au premier site nouveau »** dans Réglages → Autorisations → Sécurité.

## Accès à Internet par bot (L169)

Réglages du bot → Sécurité → « Accès à Internet » : **Partout** (par défaut), **Seulement une liste** (les sites que tu écris, sous-domaines compris) ou **Nulle part**. Et « Sites interdits à tous tes bots » : une liste qui vaut pour tous tes bots, quel que soit leur réglage. La règle est vérifiée **avant tout envoi** ; le bot reçoit une phrase claire et le refus est écrit dans son journal.

- Couvert : ouvrir une page (`browser_open`), lire une page (`web_fetch`), télécharger (`media_save`), photographier une page à plusieurs largeurs, envoyer une clé (`secret_use`), appeler une API connectée (`api_get` / `api_send`), le relais de clés des programmes de son ordinateur. Sur un ordinateur Linux, la même règle est écrite en règles gérées de Chromium (`URLBlocklist` / `URLAllowlist`) : le navigateur refuse aussi les clics, les redirections et les fichiers qu'une page charge, dès son prochain démarrage.
- Pas couvert : les programmes de son ordinateur qui vont sur Internet tout seuls (curl, pip, git…) — l'ordinateur est la machine du bot et il y est administrateur ; pour un vrai mur vers le serveur et son réseau privé, le pare-feu de l'hôte (`deploy/bots-firewall.sh`), à poser à la main sous Coolify et obligatoire dès que des inconnus peuvent avoir un compte ; Réglages → Docteur dit s'il est en place (docs/DEPLOIEMENT.md). Ni les applications que tu as connectées (MCP), ni les fournisseurs de modèles, ni ce que le serveur charge pour lui-même (pages de connexion, images de la discussion).

- **Sortie Internet** (même écran, « Sortie Internet ») : direct, proxy HTTP(S)/SOCKS5 (identifiant scellé, jamais réaffiché, jamais dans l'ordinateur du bot ; un proxy sur le réseau interne du serveur est refusé), sortie par la maison (Relais : accord sur l'ordinateur, réseau de la maison refusé, Stop ; ou Tailscale, serveur à soi seulement) et signature Web Bot Auth (éteinte par défaut, jamais par la maison sans accord). La politique ci-dessus s'applique par-dessus, à chaque redirection et au tunnel du navigateur. Détails : docs/ORDINATEUR.md, « Sortie Internet ».

## « Montre-moi » (L40)
- Les mots de passe, codes, numéros de carte et clés visibles sur une page sont **noircis** dans les captures ; les jetons
  sont retirés des adresses gardées.
- **Fenêtres d'applis** (terminal, éditeur…, sur l'ordinateur Linux du bot) : une fenêtre dont le titre annonce des
  secrets (gestionnaire de mots de passe, trousseau, demande de phrase secrète ou de PIN) est noircie **entière** ; les
  autres sont lues par OCR (Tesseract) et les mots qui ressemblent à une clé, un jeton ou un numéro de carte, ainsi que
  ce qui suit « mot de passe : », « password: », « token = », « code »… sur la même ligne, sont noircis. Une fenêtre
  qui ne peut pas être lue (pas d'OCR, trop lent) est noircie entière : dans le doute, on cache. Les cases sont
  ramenées à la taille de l'image gardée (960 px) — avant, celles des pages étaient dessinées à la taille de l'écran
  et pouvaient tomber à côté (corrigé). Code : `server/src/teachappmask.ts` ; test : `server/test/teach-app-mask.test.ts`.

## Coffre et e-mail du bot (L41, L42)
- Chaque élément du coffre peut être **réservé à certains bots**, réglé sur **« demander à chaque fois »**, et montre
  son **historique d'utilisation**. L'import CSV existait déjà.
- Le bot n'écrit **qu'à toi** par défaut (et à l'expéditeur d'un e-mail auquel il répond). Les autres adresses vont dans
  **Réglages du bot → E-mail → Destinataires autorisés**.

## Accords au plus juste (L43, L44)
- « Toujours » et « pour cette conversation » sur une commande ne couvrent **que cette commande exacte** (approuver
  `npm test` n'approuve pas `npm test && rm -rf ~`) ; sur un fichier, que ce fichier ; sur une API
  connectée, que ce point d'accès de ce connecteur.
- **Une API connectée se comporte comme une appli** : créer ou modifier demande ton accord à un bot Prudent ou Équilibré,
  sauf si tes mots le demandent ; un paiement ou une suppression demande toujours, même à un bot De confiance. Après du
  contenu extérieur, tout changement demande, sauf si chaque mot envoyé vient de toi. La carte montre ce qui sera envoyé.
- **Option (désactivée par défaut)** : « Code à double facteur avant les accords sensibles ». Activée, accepter un
  paiement, une suppression définitive, un envoi à quelqu'un de nouveau demande le code de ton appli. La désactiver
  demande aussi le code (ou la clé d'accès, voir plus bas).
- Avec cette option, ces accords-là se donnent **dans l'appli seulement** : une messagerie (Telegram, Slack, WhatsApp…),
  la voix ou l'appel d'accord répondent « 🔒 Celle-ci se valide dans l'appli » (refuser reste possible partout). Relier
  une messagerie à un bot, ou changer le numéro que Sklubot appelle, demande aussi le code.

## Nouvel appareil et clés d'accès (L44, décision du 25/11/2026)
- **Alerte « nouvel appareil »** : quand ton compte se connecte depuis un navigateur ou un appareil jamais utilisé, tu
  reçois un **e-mail** et une **notification** (téléphone, et la cloche) : l'heure, le navigateur et le système (« Safari
  sur iOS »), la façon de se connecter (mot de passe, Google, clé d'accès, lien par e-mail…). Pas de lieu : Sklubot n'en
  connaît pas et n'en demande à personne. Un lien et un bouton **« Ce n'est pas moi »** (Réglages → Autorisations →
  Sécurité) ferment cette connexion et oublient l'appareil ; il faut ensuite changer le mot de passe. Le lien de l'e-mail
  marche une fois, 7 jours, et ouvre d'abord une page avec un bouton (un antivirus qui ouvre les liens ne déclenche rien).
- Comment l'appareil est reconnu : un **numéro au hasard** dans un cookie du navigateur (`sklubot_device`, 400 jours),
  dont le serveur ne garde qu'une empreinte, plus la famille du navigateur. Pas de pistage, pas d'adresse IP gardée.
  L'inscription et la toute première connexion d'un compte qui n'a encore aucun appareil connu ne préviennent pas (rien
  à comparer). **Au plus 5 alertes par heure** et par compte ; au-delà, la connexion reste listée et dans le journal.
- **Clés d'accès (passkeys)** : Réglages → Autorisations → Sécurité → « Ajouter une clé d'accès » (mot de passe demandé ;
  sans mot de passe, une connexion de moins de 15 minutes). Renommer, retirer. Sur la page de connexion : « Se connecter
  avec une clé d'accès ». La clé demande toujours de déverrouiller l'appareil (empreinte, visage ou code) : elle vaut
  deux facteurs, donc la double authentification n'est pas redemandée après elle ; le mot de passe la redemande toujours.
- Une clé d'accès remplace aussi le **code avant les accords sensibles** : « Utiliser ma clé d'accès » sur la carte
  donne une preuve à usage unique, valable 2 minutes, pour **cette** carte seulement.
- Perdre ses clés ne bloque jamais : mot de passe, Google, lien par e-mail et « Mot de passe oublié ? » marchent toujours.
- Il faut que le serveur soit en **https** (son `PUBLIC_URL`) ou sur `localhost`. L'appli mobile ne les gère pas encore
  (un message le dit sur son écran de connexion).
- Contrôles (W3C WebAuthn niveau 3) : défi de 32 octets au hasard, à usage unique, 5 minutes, lié à son usage et au
  compte ; origine et identifiant du site (`PUBLIC_URL`) vérifiés ; vérification de l'utilisateur exigée ; compteur qui
  doit monter (sinon clé copiée) ; signature vérifiée. Vérification écrite d'après SimpleWebAuthn (MIT, voir
  `THIRD_PARTY_NOTICES.md`), sans dépendance ajoutée. Code : `server/src/webauthn.ts`, `passkeys.ts`, `newdevice.ts`,
  `web/src/components/Passkeys.tsx` ; tests : `server/test/passkeys.test.ts`, `newdevice.test.ts` ; captures :
  `docs/screenshots/passkeys/`. **Pas encore essayé avec un vrai appareil** (téléphone, clé de sécurité) : les tests
  utilisent un authentificateur logiciel.

## Pages, secrets, outils ajoutés (L45, L46, L47, L49, L51)
- Pages publiées : un script de CDN sans empreinte `integrity` ou sans version exacte déclenche un avertissement.
- Les clés collées sont reconnues sous plus de formes (motifs repris d'ECC, MIT) et retirées des passations entre bots.
- `git branch -D` est une commande irréversible : toujours demandée.
- chrome-devtools-mcp et modern-web-guidance ajoutés comme outils locaux : version exacte obligatoire, télémétrie
  coupée, leurs outils de clic et de saisie demandent à chaque fois.
- L115 : Lighthouse, axe, mermaid-cli et chrome-devtools-mcp sont dans l'ordinateur du bot, à des versions figées,
  télémétrie coupée (le module d'envoi d'erreurs de Lighthouse est retiré). Ils lancent le Chromium de l'ordinateur sous
  l'utilisateur « browser », avec le bac à sable de Chromium quand l'ordinateur le permet, jamais en root.
- Un connecteur qui ne répond plus deux fois de suite passe **« en panne »** : visible dans Réglages → Applis, dit au bot,
  pas de réessais à l'aveugle. L'adresse est vérifiée à chaque connexion, sur l'adresse réellement jointe.

## Navigateur des bots (L48)
- L'administrateur voit dans Réglages → Autorisations → Sécurité si Chromium a **N versions de retard** (donc des
  correctifs de sécurité manquants) et comment le mettre à jour (`npm run computer:build`).
- ✅ Fait (2026-11-22, décision du propriétaire) : **le bac à sable propre de Chromium est remis**. Le navigateur ne
  tourne plus en root : il passe à l'utilisateur `browser` (créé dans l'image, `setpriv`, environnement vidé) ; le
  terminal du bot reste root. Son profil et ses téléchargements restent dans le dossier du bot
  (`/root/.config/sklubot-browser`, `/root/Downloads`) et lui sont remis avant chaque démarrage ; `/root` passe en 711
  (on traverse, on ne liste pas).
- Le bac à sable utilisé est celui des **espaces de noms utilisateur** (Chromium de Debian n'a pas d'aide setuid, et
  `no-new-privileges` est gardé). Le profil seccomp par défaut de Docker les refuse (essayé : « No usable sandbox! ») :
  l'ordinateur est donc créé avec `docker/desktop/seccomp-chromium.json` = le profil par défaut de Docker
  (moby/profiles, Apache-2.0) **plus trois règles étroites** : `clone` avec espaces de noms utilisateur, PID et réseau
  seulement (montage, cgroup, UTS, IPC toujours refusés), `unshare` d'un espace utilisateur seulement, `chroot` (le
  noyau exige toujours la capacité dans l'espace de noms de l'appelant). **Aucune capacité ajoutée**, pas de
  `--privileged`, pas de `SYS_ADMIN`. Le proxy Docker de Sklubot n'accepte que ce profil exact.
- Vérifié dans un vrai conteneur : `chrome://sandbox` dit « You are adequately sandboxed » (couche 1 : Namespace,
  seccomp-BPF : oui), aucun processus avec `--no-sandbox`, moteurs de rendu dans leur propre espace de noms
  (`server/test/browser-sandbox.test.ts`).
- Si le bac à sable ne peut pas démarrer (ordinateur fait sans le profil, hôte qui interdit les espaces de noms
  utilisateur — par exemple certaines règles AppArmor), le navigateur s'ouvre quand même **sans bac à sable mais pas
  en root**, et l'administrateur le voit dans Réglages → Autorisations → Sécurité (« ordinateurs où le navigateur a dû
  démarrer sans lui »). Même chose pour une image pas encore reconstruite ou des ordinateurs encore sur l'ancienne image.
- Reste à savoir : le navigateur propre d'Agent Reach (port 9333) et les scripts que le bot lance lui-même ne sont pas
  concernés ; sous gVisor (`runsc`), le profil seccomp n'est pas celui de Docker (vérifier avec le test d'ordinateur).

## Conversations privées avec un bot partagé (29/11/2026)

Quand tu partages un bot avec un espace de travail, **chaque personne a sa propre conversation avec lui** (réglage « Conversations des personnes de l'espace », privées par défaut) :

- un membre, un lecteur **et un administrateur de l'espace** ne voient que leur propre conversation : ni la tienne, ni celle des autres — ni dans le chat, ni en direct, ni dans l'aperçu de la liste, ni à l'écoute d'une réponse, ni dans « Aujourd'hui », le Centre de commande et le récapitulatif, ni dans l'export de l'espace. Pendant que le bot travaille pour quelqu'un d'autre, ils voient seulement qu'il est occupé ;
- les **consignes** du bot ne sont envoyées qu'aux personnes qui peuvent les modifier (toi et les administrateurs de l'espace). Le bot peut en parler dans ses réponses : n'y écris rien de confidentiel ;
- **toi, propriétaire du bot**, tu vois toutes les conversations (chacune s'ouvre depuis « Conversation privée de … » dans ton chat) : le bot, sa mémoire, son budget et ses accords sont à toi. Les personnes de l'espace le lisent sur le bot (« … propriétaire du bot, peut le lire ») ;
- les **fichiers** du bot restent les tiens : une personne de l'espace ne lit, dans une création, que les fichiers que le bot (ou toi) y a mis ;
- « Communes » (ton choix) : tout le monde lit la même conversation, comme avant.

Quand une personne quitte l'espace ou en est retirée, **ses propres bots redeviennent privés** (c'est noté au journal de l'espace) : l'équipe ne les utilise plus, et elle ne lit plus ce que l'équipe leur écrit.

En mode privé, le membre peut envoyer des messages par la reconnaissance vocale du navigateur dans sa propre conversation. L’enregistrement d’appel et la voix gérée par le serveur utilisent le chat principal. Ils sont réservés au propriétaire en mode privé. Ce qu’un membre demande au bot de retenir va dans la mémoire du bot. Voir `server/src/memberchats.ts` et `server/test/member-private-chats.test.ts`.

## Préférences par personne avec un bot partagé (09/12/2026)

Avec un bot partagé en **conversations privées**, chaque personne de l'espace peut avoir **ses propres préférences** (« réponses courtes », « tutoiement », « m'envoyer les comptes rendus le lundi »…) :

- **Qui les écrit** : la personne elle-même, dans le panneau « Ce que le bot sait de moi » (à droite du chat du bot partagé), ou le bot, quand elle le lui demande dans sa conversation (outil `member_pref_save`, visible comme une étape ; pas de carte d'accord : c'est sans risque). 40 lignes au plus, 300 caractères chacune ; un mot de passe ou une clé collés sont masqués.
- **Quand elles servent** : seulement quand le bot répond à **cette personne**, dans **sa** conversation privée. Jamais quand il travaille pour toi, pour un autre membre, pour une routine ou un autre bot. Elles ne sont pas mises dans la mémoire du bot : dans la conversation d'un membre, le bot ne peut pas enregistrer de note dans sa mémoire (`memory_save` refuse), car sa mémoire est la tienne et sert à tout le monde.
- **Qui les voit** : la personne (elle peut les modifier, en supprimer une ou tout effacer). **Toi, propriétaire du bot**, tu vois combien chaque personne en a (Réglages du bot → Partage), **pas ce qu'elles disent** : c'est leur liste. Tu peux tout effacer pour une personne (par exemple quand elle part). Les administrateurs et les autres membres n'en voient rien. Rappel : tu peux toujours lire les conversations privées (règle ci-dessus) ; le panneau le dit à la personne.
- **Quand elles disparaissent** : quand la personne quitte l'espace ou en est retirée, quand tu arrêtes de partager le bot (ou le partages avec un autre espace), quand le bot ou l'espace est supprimé.
- En conversation **« Communes »**, les préférences sont gardées mais **pas utilisées** (tout le monde lirait ce qui en découle).

Le panneau dit aussi, sans rien cacher, ce que le bot utilise d'autre : tes consignes, sa mémoire (la tienne, dont il ne doit pas révéler le contenu privé) et la conversation elle-même.

## Avant de poster dans un groupe, avant d'envoyer dehors (09/12/2026)

**Dans un groupe** (salon Slack, salon Discord, groupe Telegram où tu as activé le bot), tout le monde lit ce que le bot poste. Juste avant qu'une réponse du bot (ou le résultat d'une routine) parte dans le groupe, Sklubot la relit, **sans appel à un modèle** (règles fixes, gratuites) :

- il cherche : un secret (clé, jeton, mot de passe) ou une valeur de ton coffre ; un numéro de carte ou un IBAN ; une adresse e-mail ou un numéro de téléphone **que le groupe n'a pas donné lui-même** ; une ligne de la **mémoire privée** du bot ou une **préférence privée** d'une personne, recopiée mot pour mot (8 mots de suite, ou la ligne entière si elle est courte) ; des mots d'une **conversation privée** (ta conversation avec le bot, la conversation privée d'un membre, celle d'un contact extérieur) ; un **coût interne** (un montant avec « coût », « budget », « dépensé »…) ; un passage marqué **« confidentiel » / « usage interne »** ;
- rien trouvé : le message part comme avant ;
- quelque chose trouvé : **rien ne part encore**. Le groupe lit « ⏳ … vérifie cette réponse avec son propriétaire » (au plus une fois toutes les 10 minutes) et toi, tu reçois un avis dans le chat du bot (et sur ton téléphone) avec **la version sûre** (les passages en cause remplacés par « [retiré] ») et **le message d'origine**. Tu choisis : poster la version sûre, poster l'original quand même, modifier puis poster, ou ne rien poster. Le choix reste ouvert, même après un redémarrage ; un double clic ne poste jamais deux fois.

**Vers l'extérieur** : un e-mail (Gmail, Outlook ou l'adresse du bot) dont **au moins un destinataire est hors de ton équipe** (ni toi, ni une personne de tes espaces, ni ton domaine d'entreprise — un domaine public comme gmail.com ne compte pas), un message Slack (`slack_post`) ou une page publiée à une adresse publique sont relus de la même façon, pièces jointes texte comprises (.txt, .md, .csv, .json, .html…). Un PDF, une image ou un autre fichier illisible ici est **signalé** : vérifie-le toi-même.

- Ce qui est trouvé s'affiche sur la carte d'accord, avec les destinataires hors équipe, et une **« version expurgée »** est prête : un clic sur « Utiliser la version expurgée » remplace le texte de la carte (et les pièces jointes texte par une copie expurgée, rangée dans le dossier `expurge` des fichiers du bot). Tu peux encore modifier, revenir à l'original, ou refuser. Ce qui part est alors exactement ce que tu as validé (même empreinte que pour L29).
- Les mots que tu as toi-même dictés pour cet envoi ne comptent pas (un IBAN que tu as donné dans ta demande n'est pas signalé).
- Un envoi qui serait parti sans carte (bot de confiance, tes propres mots, « toujours autoriser ») reçoit une carte **à usage unique** seulement pour un point sérieux (secret, coffre, carte, IBAN, mémoire privée, préférence d'une personne). Une adresse, un téléphone ou un marquage « interne » s'ajoutent seulement à une carte qui demandait déjà. Un « Réessayer » ou un accord déjà donné pour cette action exacte ne redemande rien.
- Un document marqué « confidentiel » n'est pas rendu partageable en effaçant le mot : il est signalé, pas expurgé.

Limites connues : c'est une relecture par règles, pas une compréhension. Une information privée reformulée avec d'autres mots n'est pas reconnue ; une adresse ou un numéro publics peuvent être signalés à tort. La décision reste la tienne.

## Alertes de projet envoyées à un membre (09/12/2026)

Un bot partagé peut prévenir un membre de l'espace qu'un projet a besoin de lui (docs/TABLEAU.md, « Alertes de
projet »). Ce que ce membre reçoit est limité :

- il doit **avoir accès au bot** (sa liste d'accès dans l'espace) ; sinon l'alerte va au propriétaire ;
- l'argent, les suppressions, le coffre, l'ordinateur du propriétaire, ce qui ne s'annule pas et les publications ne
  partent **jamais** chez un membre ;
- le texte passe par la relecture « avant de poster dans un groupe » (sans modèle) : secrets, valeurs du coffre,
  cartes, IBAN, adresses e-mail et téléphones, montants avec un coût, lignes de la mémoire du bot ou des préférences
  d'une autre personne, et **8 mots de suite** de ce que le propriétaire ou un autre membre a écrit au bot, ou de ce
  que la veille a lu dans les e-mails, fichiers et messages du propriétaire, sont **retirés** avant l'envoi ;
- la veille a pour consigne d'écrire au niveau du projet (ce qui est en jeu, la prochaine étape), jamais de recopier ;
- le propriétaire voit à qui chaque alerte est partie, et si des détails ont été retirés.

Limite : comme pour les groupes, une information privée reformulée avec d'autres mots n'est pas reconnue par la
relecture ; seule la consigne de la veille l'évite.

## Code QR du téléphone, code par e-mail (29/11/2026)

- **Connecter mon téléphone** (Réglages → Sécurité) : un code QR à usage unique, valable 2 minutes, jamais le mot de passe ; l'appli demande « Se connecter à <adresse> ? » avant de s'en servir ; l'alerte « nouvel appareil » part comme pour toute connexion ; chaque téléphone connecté ainsi est listé et peut être déconnecté.
- **Code par e-mail pour les actions sensibles** : une troisième façon (avec l'appli de double vérification et les clés d'accès) de prouver que c'est toi avant une approbation du plancher. Éteint par défaut, moins sûr (qui lit ta boîte mail peut approuver) : 6 chiffres, pour UNE carte, 10 minutes, 5 essais.
