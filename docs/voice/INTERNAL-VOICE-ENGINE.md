# Outil vocal interne — réalisation et qualification

Livraison du candidat : 15 décembre 2026, Europe/Paris. Conception et sources examinées à partir du 14 décembre. Candidat de développement dans la PR [227](https://github.com/smokersklubs-dot/grok-sklubs/pull/227), branche `fix/voice-streaming-fr`. Ce dossier décrit le code livré dans le candidat ; il ne certifie pas un déploiement, une voix personnelle déjà créée ou une équivalence avec Grok.

## Décision de produit

Un seul outil vocal dans l’application existante : préparation de l’enregistrement personnel, profils propres au compte, sélection par compagnon, conversation progressive, comparaison mesurée et amélioration réversible. L’objectif prioritaire est le français ; les autres langues viennent après la réception française. L’utilisateur a choisi sa propre voix comme source des variantes masculines et féminines. Le master vocal n’a pas été fourni à cette livraison.

Le [plan complet](INTERNAL-VOICE-MASTER-PLAN.md) conserve les services, les choix de modèles, les coûts à mesurer, les étapes de conception et les critères de qualité. Le [bilan de qualification](IMPLEMENTATION-VALIDATION.md) décrit les tests exécutés et les limites restantes.

## Fonctions raccordées

| Fonction | Point d’entrée dans le produit | Réalisation |
| --- | --- | --- |
| Préparer une référence | Outil `voice_prep` du compagnon disposant d’un ordinateur Linux | FFmpeg : mesurer, nettoyer, produire des variantes bornées ; original préservé |
| Créer une voix | Réglages du compagnon → Voix → Pocket TTS | Import audio, nom, transcription, confirmation des droits ; profil privé réutilisable |
| Écouter et attribuer | Même sélecteur natif | Préécoute puis choix dans la table existante `bot_voices` |
| Supprimer | Carte d’un clone | Suppression côté worker, retrait du cache et des choix de ce compte ; aucune réattribution à un tiers |
| Parler en continu | Appel vocal existant | Session existante, reconnaissance, réponse, synthèse progressive, file de lecture bornée et interruption |
| Produire une prise | Route native `studio-take` | WAV pour le studio vidéo, même voix et même propriétaire |
| Mesurer | Centre d’évaluation, panneau vocal | Import local borné, recalcul des quantiles, cohortes et conditions de comparaison |
| Respecter la mémoire privée | Passe de proposition de compétences existante | Contrôles de provenance, exclusions et relecture avant appel et proposition |
| Arrêter au budget atteint | Fournisseurs, transcription, démarrage et surveillance de l’appel | Utilise le budget mensuel et les plafonds existants ; ne constitue pas une réservation de tous les coûts futurs |

Le sélecteur et les réglages gardent leur apparence actuelle. Aucun nouveau tableau de bord concurrent, nouvelle mémoire collective ou identité graphique n’est introduit.

## Architecture et choix de moteurs

```mermaid
flowchart TD
  A["Micro et lecteur existants"] --> B["Session vocale authentifiée"]
  B --> C["Reconnaissance puis agent existants"]
  C --> D["Routage TTS existant"]
  D --> E["Pocket : PCM progressif"]
  D --> F["Références : Kokoro et ElevenLabs"]
  E --> G["File bornée et interruption"]
  F --> G
  G --> A
```

La reconnaissance et l’intelligence conversationnelle restent les moteurs déjà configurés dans le produit. Le nouveau logiciel assemble et contrôle ce parcours ; il n’invente pas un modèle vocal de fondation entraîné depuis zéro. Le choix final du modèle de langage doit tenir compte de son délai réel de première réponse. Un TTS rapide ne compense pas une longue attente de l’agent.

### Pocket TTS : candidat principal pour la voix personnelle

L’adaptateur TypeScript appelle le worker Python interne. La méthode officielle `generate_audio_stream` produit les fragments pendant l’inférence. Le worker les convertit en PCM signé 16 bits, mono, 24 kHz. L’adaptateur vérifie le format puis les remet à la file existante en fragments WAV indépendants. Le premier fragment client contient 50 ms de signal ; les suivants au plus 200 ms. Ces tailles de transport ne sont pas une mesure de latence audible.

Le même worker propose un WAV complet pour une préécoute ou une prise. Le premier modèle est français ; le checkpoint et la configuration restent explicitement montés côté serveur. Les noms de fichiers, URLs de modèles et clés ne viennent jamais du navigateur.

Sources : [code MIT](https://github.com/kyutai-labs/pocket-tts), [poids CC-BY-4.0 et conditions d’accès](https://huggingface.co/kyutai/pocket-tts), [API officielle](https://kyutai-labs.github.io/pocket-tts/API%20Reference/python-api/). Conserver attribution, version et conditions du checkpoint retenu. Les licences des voix prédéfinies sont distinctes : aucune voix tierce n’est embarquée par défaut dans ce worker.

### OmniVoice : laboratoire, exclu de l’offre commerciale

La [fiche officielle](https://huggingface.co/k2-fsa/OmniVoice#license) distingue le code Apache-2.0 des poids **CC-BY-NC**. Son tokenizer Boson possède également des conditions propres. Le candidat conserve les fonctions de la PR 229 dans un laboratoire explicitement désactivé ; il ne présente pas ses poids comme commercialement libres.

L’API actuelle du worker est une génération complète puis WAV. Elle ne prétend pas faire du streaming natif. Le conteneur configure le CPU et ne devient pas GPU par le seul choix d’un serveur équipé. La référence doit être transcrite par l’utilisateur : pas de récupération implicite de Whisper. Voir [NOTICE OmniVoice](../../docker/omnivoice/NOTICE.md).

### Comparaisons existantes

Kokoro conserve son adaptateur progressif et constitue un candidat économique pour les voix de son catalogue. ElevenLabs conserve l’adaptateur progressif utilisant la clé du compte. Aucun appel réel ni achat de crédits n’a été réalisé pendant les essais de code. Les droits, les prix et les capacités de chaque voix restent à vérifier au moment de la commercialisation.

## Création du catalogue personnel

1. Enregistrer plusieurs prises naturelles en français : débit courant, ton posé et énergique, questions et phrases expressives. Garder les originaux de meilleure qualité disponibles. Le pilote accepte une référence de 2 à 30 secondes ; un corpus plus long se découpe en références propres.
2. Préparer une copie dans les fichiers privés du compagnon avec `voice_prep`. Examiner durée, niveau, saturation et bruits. Ne pas multiplier les débruitages destructifs.
3. Produire les six candidats de variantes, puis régler hauteur, résonance et tempo à l’écoute. Les noms de presets décrivent une intention. Ils ne certifient pas une voix masculine/féminine naturelle ni une identité différente.
4. Importer la référence retenue dans Pocket TTS. Fournir un nom explicite, sa transcription et la confirmation des droits. Le profil reste lié au compte.
5. Faire lire les mêmes phrases françaises à chaque profil et comparer à l’aveugle lorsque possible : naturel, intelligibilité, identité stable, prononciation et fatigue d’écoute.
6. Attribuer une voix retenue à un compagnon. Conserver les candidats précédents pour revenir à une autre voix ; la suppression efface le profil correspondant.

Le traitement des variantes utilise les filtres locaux de FFmpeg/Rubber Band. Il prépare un candidat audio ; il n’entraîne aucun modèle. Les contrôles indépendants de hauteur et de résonance restent une approximation de transformation acoustique, à valider sur la vraie voix. Source technique : [filtres FFmpeg](https://ffmpeg.org/ffmpeg-filters.html#rubberband).

Réglages de départ disponibles :

| Preset | Hauteur (demi-tons) | Rapport de résonance | Tempo |
| --- | ---: | ---: | ---: |
| `mascdeep` | −4 | 0,92 | 0,96 |
| `mascwarm` | −2 | 0,96 | 1,00 |
| `neutral` | 0 | 1,00 | 1,00 |
| `femsoft` | +3 | 1,08 | 0,98 |
| `fembright` | +5 | 1,12 | 1,04 |
| `narrator` | −1 | 0,98 | 0,94 |

Exemple d’appel de l’outil natif, sur un fichier déjà présent dans l’ordinateur privé du compagnon :

```json
{"action":"variant","input":"~/files/ma-reference.wav","preset":"femsoft"}
```

Les valeurs peuvent être ajustées dans les limites documentées par l’outil. Le manifeste ne contient aucun score de naturel inventé.

Une voix féminine convaincante peut nécessiter un autre jeu de réglages ou un enregistrement plus expressif. Le logiciel doit signaler ce résultat d’écoute plutôt que labelliser automatiquement une réussite. Une augmentation de la fréquence d’échantillonnage ne recrée pas une qualité perdue.

## Contrats de sécurité du worker

- Accès réseau privé : application et worker sur le réseau interne `voice`. Aucun port audio exposé publiquement et aucun accès depuis les ordinateurs des compagnons.
- Authentification interne `Authorization: Bearer …`, secret d’au moins 32 caractères. Le secret n’est jamais renvoyé au navigateur ni copié vers une URL de compte.
- Propriétaire dérivé côté application : `u-` suivi de 32 caractères hexadécimaux du SHA-256 de l’identifiant de compte. Ce tag isole les données ; il n’est pas à lui seul une authentification.
- Liste, synthèse, import et suppression vérifient le propriétaire. Aucun cache de droits qui autorise une voix inconnue lors d’un échec de catalogue.
- Import borné avant décodage multipart, même sans `Content-Length` ; fichier maximum 10 Mio ; référence de 2 à 30 secondes ; texte de référence borné. Aucun pickle ni état de modèle fourni par le client.
- Décodage audio limité aux formats autorisés et aux ressources locales. Les playlists, URLs et demandes de modèles distants ne sont pas des références admises.
- Un calcul lourd par worker, quota de stockage et cache borné ; surcharge refusée, pas de file d’attente infinie. Une nouvelle session ne doit pas recevoir un résultat ancien après interruption.
- Registre atomique et volume privé. Un worker par volume : les verrous ne sont pas distribués.
- Les poids sont montés en lecture seule et ne sont pas téléchargés automatiquement. Les tests à modèle simulé ne prouvent pas le chargement d’un checkpoint réel.

Les anciens clones expérimentaux de la PR 229 portaient un tag tronqué différent. Aucun transfert automatique vers le nouvel espace propriétaire : réimport explicite à partir de la référence autorisée ou migration contrôlée par l’opérateur. Ne jamais déduire une propriété depuis le seul nom affiché.

## Endpoints natifs

| Route application | Fonction |
| --- | --- |
| `GET /api/voice/pocket/voices` | Catalogue du compte, capacités du service |
| `POST /api/voice/pocket/clones` | Multipart `audio`, `name`, `text`, `consent=true` |
| `DELETE /api/voice/pocket/clones/:id` | Supprime le profil et nettoie ses choix existants |
| `GET/PUT /api/bots/:id/voice/choice` | Choix par compagnon, vérification de propriété |
| `POST /api/bots/:id/voice/preview` | Préécoute native |
| `POST /api/bots/:id/voice/studio-take` | Prise audio dans les fichiers du compagnon |
| `WS /api/voice/:botId` | Conversation existante, lecture progressive et interruption |

Les routes `omnivoice` correspondantes sont réservées au laboratoire. Les routes de compte restent derrière la session et la protection d’origine existantes ; les routes de compagnon exigent son propriétaire pour modifier ou préécouter une voix.

Le worker reçoit `POST /v1/audio/speech` avec `input`, `voice`, `owner`, `language`, `stream`, `response_format`. Pour le flux Pocket : `Content-Type: audio/pcm`, `X-Sample-Rate: 24000`, `X-Audio-Format: s16le-mono`. Il ne s’agit pas de L16 réseau big-endian. Un format différent est refusé, sans nouvelle requête qui rejouerait le début déjà entendu.

## Installation de qualification

Le conteneur ne nécessite pas de GPU pour le candidat CPU. Le serveur réel, les poids et la voix personnelle n’ont pas été installés pendant cette livraison. Le profil Compose et les images sont des composants du candidat à qualifier.

1. Lire [NOTICE Pocket](../../docker/pocket/NOTICE.md), accepter les conditions d’accès au checkpoint retenu sur le compte autorisé, puis provisionner ses fichiers et sa configuration locale. Aucun contournement de l’accès Hugging Face.
2. Monter les poids/configurations en lecture seule. Les chemins déclarés par le YAML doivent rester dans le répertoire de modèles prévu, sans `http`, `hf://` ou chemin client. Consulter le NOTICE pour le schéma exact et les variables du worker.
3. Générer un secret interne dans le gestionnaire de secrets de l’hébergement et renseigner `SKLUBOT_POCKET_API_KEY`. Ne pas le mettre dans Git ou dans un exemple de capture.
4. Activer explicitement le profil `pocket` et `SKLUBOT_POCKET=1` sur l’environnement de qualification. Conserver les autres profils nécessaires à la reconnaissance. La configuration du déploiement réel doit reprendre les variables et montages de son fichier Compose.
5. Construire l’image, vérifier la santé puis créer une référence avec un compte de test. Vérifier une seconde identité : aucun accès à la voix du premier compte.
6. Exécuter le banc français, mesurer le CPU, la RAM, le temps de calcul et la saturation. Augmenter la concurrence seulement après mesure ; les clients ne doivent pas partager une instance sans budget de capacité.
7. Conserver un retour arrière : désactiver Pocket et rechoisir explicitement le fournisseur de voix précédent. Ne pas supprimer le volume privé pendant un simple retour arrière.

Le workflow GitHub `voice-engine` teste les frontières avec des modèles simulés et construit l’image Pocket sans poids. Les workflows iOS/Android existants restent nécessaires mais ne remplacent pas une réception sur appareils physiques.

## Mesure et comparaison

Le [protocole français](FR-VOICE-QUALIFICATION.md) et le [corpus](fr-benchmark.json) définissent les cas, les événements et les conditions. Le Centre d’évaluation importe localement un JSON de 2 Mio maximum. Les quantiles et taux sont recalculés à partir des essais ; un résumé prérempli ne peut pas faire passer un candidat.

Un [exemple volontairement non mesuré](voice-evaluation-blocked.example.json) permet de découvrir le format. Son résultat est `BLOCKED`, sans coût ni latence inventée. Il ne valide aucun modèle.

Séparer les sessions nominales, les interruptions, les démarrages à froid et les reprises Bluetooth/réseau. Comparer seulement des versions, matériels, langues et conditions compatibles. `performance.now`, l’événement de lecture et l’horloge AudioContext restent des diagnostics logiciels ; la latence audible demande un enregistrement acoustique, une horloge comparable, une méthode et son incertitude.

Objectifs proposés, à mesurer : première réponse utile p50 ≤ 1,2 s et p95 ≤ 2,5 s ; arrêt sur interruption p95 ≤ 300 ms ; compréhension française robuste ; absence de fuite de voix entre comptes ; absence de lecture périmée après reconnexion. Un accusé sonore ou une phrase d’attente ne compte pas comme réponse utile. Aucun de ces seuils n’est déclaré atteint par cette livraison.

## iPhone et appels

Le candidat conserve le parcours iOS préparé dans la PR 227 : capture et lecture natives en préversion explicite, contrôles de compilation et tests de logique. La réception physique doit encore vérifier autorisations micro, sortie haut-parleur/écouteur, Bluetooth, changements audio, verrouillage, interruption par un appel et passage arrière-plan. L’activation de la préversion ne vaut pas autorisation App Store.

Les appels à un numéro téléphonique nécessitent une passerelle opérateur, ses prix et le parcours d’autorisation de l’utilisateur. Le nouveau worker ne transforme pas automatiquement la conversation dans l’application en téléphonie publique. La musique et la vidéo parlante restent dans leurs parcours de création ; elles ne sont pas nécessaires pour prononcer chaque réponse en direct.

## Amélioration continue et confidentialité

Le cycle demandé — apprendre, construire, mesurer, analyser, optimiser — prend la forme de candidats versionnés et de comparaisons. Les préférences du compte et les retours sur une voix peuvent proposer un réglage ; la promotion vient après vérification. Il n’existe pas d’auto-entraînement silencieux des poids dans ce lot.

La passe de compétences vérifie les sources persistées, `autoCapture`, `noLearn`, les exclusions de messages, l’origine propriétaire et la conversation. Elle transmet des noms d’outils plutôt que leurs arguments/résultats, puis relit la provenance avant de proposer une carte. Les contributions de membres/API et les sources ambiguës sont exclues. Une proposition reste en attente d’acceptation.

Les données privées SKLUBS ne sont pas une source de collecte collective. Les sorties OpenAI/Claude/Anthropic ne deviennent pas un corpus d’entraînement. Les phrases de qualification rédigées par un assistant servent à la recette. Un éventuel affinage ultérieur demande un jeu de données autorisé, une procédure hors production et une nouvelle évaluation.

## Coût et commercialisation

Le logiciel utilise les plafonds déjà présents pour arrêter une nouvelle opération ou fermer un appel lorsque le budget enregistré est atteint. Les plafonds « tout » et « sans intervention » gardent leur sens. Cela ne garantit pas un prix maximum exact : coûts en vol, coûts ElevenLabs non réconciliés, abonnement, calcul CPU, réseau et téléphonie doivent encore être consolidés.

Avant une offre vendue, mesurer par minute facturable : reconnaissance, modèle de langage, synthèse, serveur amorti au taux d’occupation réel, stockage, réseau, téléphonie éventuelle, paiement et support. Un modèle à licence sans redevance conserve un coût de calcul. Ne pas annoncer d’illimité à partir d’un seul test.

Formule de planification : `prix HT minimal = coût complet par unité / (1 - marge brute cible)`. Exemple arithmétique, pas tarif fournisseur : coût complet 0,04 €/minute et marge cible 60 % donnent 0,10 €/minute HT avant les charges omises. Remplacer les hypothèses par les mesures et contrats réels avant publication d’un tarif.

## Conditions de livraison commerciale

- Checkpoint et paquet réellement chargés sur le serveur, empreintes et licences consignées.
- Master personnel fourni, candidats écoutés, identités françaises retenues.
- Conversation française mesurée en conditions définies et sur téléphone réel.
- Images et dépendances examinées, sauvegarde/restauration du volume privé éprouvées, concurrence qualifiée.
- Mesure du coût complet et mécanisme de réservation si un plafond financier strict est vendu.
- CI du commit livré vérifiée, décision explicite de déploiement et absence de blocage de réception.

Le code est un candidat reviewable. « Niveau Grok » reste l’objectif de qualité de l’expérience, pas une certification issue du nombre de fonctions ou de tests logiciels.
