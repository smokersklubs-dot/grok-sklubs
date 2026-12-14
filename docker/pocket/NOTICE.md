# Pocket TTS — worker vocal privé, optionnel

État du 14 décembre 2026 : implémentation et tests hors ligne. Aucun poids téléchargé,
aucun service activé, aucun appel payant, aucune qualification vocale commerciale
déclarée. Le worker est raccordé au contrat natif `server/src/voice/pocket.ts` et
`internalvoice.ts`. L'application reste l'autorité d'authentification, de propriété,
de budget et de sélection des voix.

## Provenance, versions et accès aux poids

| Élément | Source et version retenue |
| --- | --- |
| Moteur Python | [Kyutai Pocket TTS](https://github.com/kyutai-labs/pocket-tts), paquet [pocket-tts 4.0.1](https://pypi.org/project/pocket-tts/4.0.1/) |
| API utilisée | [API Python officielle](https://kyutai-labs.github.io/pocket-tts/API%20Reference/python-api/) et source du wheel publié 4.0.1 |
| Licence du code amont | [MIT](https://github.com/kyutai-labs/pocket-tts/blob/main/LICENSE). La distribution installée conserve ses notices. Le serveur HTTP et son adaptateur sont des intégrations originales. |
| Poids de clonage | [kyutai/pocket-tts](https://huggingface.co/kyutai/pocket-tts), licence annoncée **CC BY 4.0**, accès soumis à acceptation des conditions du dépôt |
| Runtime | Python 3.12 ; `torch==2.9.1+cpu`, version vérifiée dans l'[index CPU officiel](https://download.pytorch.org/whl/cpu/torch/) ; `PyYAML==6.0.4` |

Le paquet public inspecté est `pocket_tts-4.0.1-py3-none-any.whl`, SHA-256
`a6baf5fd9195399a632d7ef1cb75d4ee772b8d3534c85b90164b39c687a69961`.
Le source `pocket_tts/models/tts_model.py` de ce wheel a pour SHA-256
`e76f622aa734eec9ffd806f136b70a7f028abf0cc7b5fc51e948e853d37e879d`.
Le serveur vérifie cette version et cette empreinte avant de raccorder son adaptateur
aux files et aux threads internes. Une mise à jour nécessite une nouvelle revue.

CC BY 4.0 permet un usage commercial sous ses conditions, notamment l'attribution.
Conserver l'attribution à Kyutai, la licence des poids, leurs révisions et la trace
des adaptations. Les droits sur les voix de référence sont distincts : aucun
catalogue amont, enregistrement de démonstration ou voix sans autorisation n'est
embarqué dans cette image. Les conditions d'accès du dépôt doivent aussi être
respectées ; la licence ne fournit pas le consentement d'une personne à son clonage.

**Accès aux poids encore manquant dans cette session.** L'autorisation Hugging Face
n'a pas été établie. Ne pas contourner le formulaire d'accès, utiliser un miroir ou
substituer des poids de provenance inconnue. Après accès légitime, un opérateur doit
provisionner séparément les fichiers autorisés et relever leurs empreintes. Le
Dockerfile installe seulement les dépendances ; il ne récupère aucun modèle.

## Provisionnement hors ligne

Le worker attend un **YAML local complet**, dérivé du fichier `config/french.yaml`
du paquet 4.0.1. Ce fichier officiel définit le modèle français à six couches ;
`french_24l.yaml` est une autre architecture et ne doit pas être mélangé avec ses
poids. Ne modifier que les chemins pour la première qualification :

| Clé du YAML | Valeur locale attendue |
| --- | --- |
| `weights_path` | `/models/pocket/model.safetensors`, bundle de clonage correspondant exactement au YAML |
| `weights_path_without_voice_cloning` | `null`, obligatoirement explicite : aucun repli vers un téléchargement ou un modèle sans clonage |
| `flow_lm.lookup_table.tokenizer_path` | `/models/pocket/tokenizer.json`, tokenizer de la même révision/architecture |
| Autres clés `*_path` | `null` ou fichiers existants, absolus et confinés au même montage ; poids uniquement `.safetensors` |
| `mimi.sample_rate`, `mimi.channels` | `24000`, `1` |

Le YAML officiel contient aussi les paramètres d'architecture et de normalisation
du texte : le tableau ci-dessus **n'est pas un YAML complet**. Conserver ces
paramètres. Le worker refuse les chemins relatifs, URLs, `hf://`, chemins hors
montage, aliases YAML, fichiers absents et montages accessibles en écriture. Il
charge avec `TTSModel.load_model(config=..., quantize=False)` ; il n'appelle jamais
le choix automatique d'une langue/modèle ni le chargement d'un checkpoint `.pt`.

Les variables HF sont forcées en mode hors ligne, la télémétrie est désactivée et
un garde sur les sockets interdit les connexions réseau sortantes du processus.
Le conteneur est également limité au réseau interne existant `voice`. Aucun token
Hugging Face n'est transmis au worker. Les fichiers de modèles sont montés en
lecture seule ; l'image et le système racine du conteneur le sont également.

## Configuration et activation volontaire

| Variable | Défaut / rôle |
| --- | --- |
| `VOICE_POCKET` dans l'application | `0` ; sélection native désactivée |
| `VOICE_POCKET_URL` | `http://pocket:8000` |
| `VOICE_POCKET_API_KEY` | Secret interne de l'application, même valeur que celui du worker |
| `POCKET_ENABLED` dans le worker | `0` ; aucune initialisation du modèle |
| `POCKET_API_KEY` | Secret obligatoire d'au moins 32 caractères, fourni hors Git |
| `VOICE_LOCAL` | `0` désactive aussi le worker |
| `POCKET_MODEL_CONFIG` | `/models/pocket/config.yaml` |
| `POCKET_MODELS_DIR` | `/models/pocket` |
| `POCKET_DATA` | `/data`, volume privé persistant appartenant à l'UID 10001 |
| `POCKET_LANGUAGE` | `fr` ; toute requête d'une autre langue est refusée |
| `POCKET_THREADS` | `2`, borné entre 1 et 8 |
| `POCKET_PRESETS_FILE` | Vide ; aucune voix de catalogue par défaut |
| `POCKET_PRESETS_DIR` | `/presets`, montage privé en lecture seule |

Dans les fichiers Compose, le service est dans le profil **`pocket`**, sans port
public et sans dépendance de démarrage de l'application. La variable opérateur
`SKLUBOT_POCKET` alimente les deux drapeaux et reste à `0` ;
`SKLUBOT_POCKET_API_KEY` alimente les deux secrets. Les modèles et le catalogue
se trouvent hors Git, sur les montages `POCKET_MODEL_DIR` et
`POCKET_PRESETS_DIR`. Démarrer le profil seul n'active pas le modèle tant que
`SKLUBOT_POCKET` vaut `0`.

Le secret n'identifie pas un utilisateur final : seule l'application native peut
appeler ce service privé. Elle calcule l'identifiant `u-` suivi des 32 premiers
caractères hexadécimaux du SHA-256 de son utilisateur authentifié. Ne jamais exposer
ce worker directement aux navigateurs ou publier son secret. Le worker valide le
format et contrôle le propriétaire sur chaque accès à une voix clonée.

Pour un modèle d'une autre langue, un opérateur peut définir `POCKET_LANGUAGE` et
un autre YAML local cohérent ; cela n'atteste aucune qualité multilingue. La V1
à mesurer ici reste française. Aucun basculement automatique de modèle n'existe.

## Contrat HTTP natif

Toutes les routes `/v1/*` exigent `Authorization: Bearer <secret>`. Les erreurs sont
du JSON sans transcript, chemin privé, état interne ou détail du modèle.

| Méthode et route | Entrées / résultat |
| --- | --- |
| `GET /` | Santé publique sans données de comptes : `ready`, `status`, `error`, `capabilities` |
| `GET /v1/audio/voices?owner=...` | `{"voices":[...]}` ; chaque clone contient `id: clone:<16hex>`, `owner`, `kind: clone`, `name`, `language`, `gender` |
| `POST /v1/voices/clone` | Multipart `audio`, `name` (1–120 caractères), `owner`, `text` (transcript de référence, 1–2000 caractères), `consent=true` ; résultat `id` de 16 hexadécimaux et `name` |
| `DELETE /v1/voices/clone/<16hex>?owner=...` | Suppression du profil, de l'original, du WAV préparé, du transcript/consentement et du cache ; un autre compte reçoit `404` |
| `POST /v1/audio/speech` | JSON `input` (1–1000 caractères), `voice: clone:<id>` ou `preset:<id>`, `owner`, `language: fr`, `stream` booléen, `response_format: pcm` ou `wav` |

Le streaming exige `stream=true, response_format=pcm`. Réponse :
`Content-Type: audio/pcm`, `X-Sample-Rate: 24000`,
`X-Audio-Format: s16le-mono`. Il s'agit de PCM 16 bits signé, little-endian,
mono, envoyé progressivement, sans en-tête WAV au milieu. Le mode complet
`stream=false, response_format=wav` renvoie un RIFF complet dont les longueurs sont
exactes. `speed` et instructions de genre/timbre ne font pas partie de cette API.

## Streaming, interruption et ressources

Le producteur appelle réellement
`generate_audio_stream(state, text, copy_state=True, stop=event)` ; aucun audio
complet n'est produit puis découpé pour prétendre au streaming. Le cache conserve
l'état de référence pour une réutilisation privée ; `copy_state=True` évite que
la conversation modifie le profil conservé.

La version 4.0.1 utilise deux files non bornées et des threads internes. L'adaptateur
original remplace **uniquement leurs fabriques dans ce module vérifié** par des
files de huit éléments et une capture des threads créés. Il ne modifie ni les
mathématiques du modèle, ni ses poids, ni les fabriques globales Python. La file
vers HTTP contient au plus quatre blocs de 8192 octets. La pression de la sortie
se propage ainsi aux producteurs internes.

Lors d'une déconnexion, d'un abandon ou d'une erreur, le signal `stop` est transmis,
les messages de fin débloquent les files, l'itérateur interne est vidé sans émission
réseau, puis fermé, et les threads sont rejoints. La réservation du calcul reste
prise jusqu'à cette fin. Une opération native déjà en cours termine son pas de
calcul : ce n'est pas une interruption matérielle instantanée. Si une bibliothèque
reste bloquée dans un calcul natif, le worker reste occupé et doit être redémarré ;
il ne démarre pas un deuxième calcul en concurrence.

Limites du worker :

- Un seul calcul actif, y compris préparation/suppression de référence. Les autres
  demandes sont refusées par `429` avec `Retry-After: 2`, sans file d'attente infinie.
- Huit requêtes HTTP admises ; uploads bornés avant décodage multipart/JSON.
- Original au plus 10 MiB et 2–30 secondes ; au plus 100 clones par compte,
  1000 au total. Le plafond de stockage inclut les originaux, WAV préparés et une
  réserve de métadonnées ; un contrôle d'espace libre précède l'écriture.
- Conversion FFmpeg limitée à 20 secondes de calcul, entrée/sortie par pipes,
  démultiplexeur reconnu explicitement, protocoles réseau/fichiers externes
  interdits et durée de sortie bornée. Un audio trop long est refusé, pas tronqué
  silencieusement. La V1 rééchantillonne sans modifier le timbre ou entraîner un modèle.
- Cache RAM LRU : huit profils, 256 MiB au maximum ; aucune sérialisation des états
  Torch et aucun chargement d'un fichier de tenseurs envoyé par un client.
- Génération/livraison limitée à 60 secondes ; sortie bornée à 120 secondes audio.
  Un flux interrompu après ses en-têtes est fermé en erreur, sans JSON ajouté au PCM
  ni faux marqueur de succès.
- Registre protégé par verrou de processus et verrou de threads, écrit par fichier
  temporaire, `fsync` et remplacement atomique. Un registre corrompu bloque le
  service ; il n'est jamais remplacé automatiquement par un registre vide.

Le volume conserve pour chaque clone `source.audio`, `prepared.wav`, l'empreinte
SHA-256 des deux, les tailles, le propriétaire, le nom, le transcript déclaré,
le consentement explicite et sa date. Ces données restent dans le volume privé,
jamais dans Git, les journaux HTTP ou une mémoire partagée. La suppression retire
les deux fichiers et les métadonnées actives ; les sauvegardes opérateur doivent
suivre la même politique de rétention. Les dossiers de création interrompue sont
réconciliés au redémarrage. Le transcript est une provenance déclarée, pas une
vérification automatique de l'identité ou des droits.

## Catalogue privé facultatif

`POCKET_PRESETS_FILE` peut désigner `/presets/catalog.json`, contenant un objet
`voices` avec au maximum 64 entrées. Chaque entrée doit fournir `id` (slug sans
`preset:`), `name`, `path` absolu vers un WAV mono 24 kHz/16 bits de 2–30 secondes,
`language`, `text`, `consent: true`, `rights` (provenance des droits) et
`source_sha256` exact du WAV. `gender` est facultatif (`female`, `male` ou vide).
Le catalogue et ses audios doivent être montés en lecture seule. La liste publique
du worker ne révèle ni leur chemin, ni le transcript, ni la provenance détaillée.

Les presets sont partagés avec les comptes de l'application parce que l'opérateur
les a explicitement publiés dans ce catalogue privé. Les clones restent individuels.
Un changement de catalogue/modèle nécessite un redémarrage ; aucune entrée de la
bibliothèque de démonstration Kyutai n'est chargée implicitement.

## Tests et réception restante

Commande sans installation de Torch/Pocket ni téléchargement de voix :

```sh
python -m unittest discover -s docker/pocket -p 'test_*.py' -v
python -m py_compile docker/pocket/server.py docker/pocket/test_worker.py
```

Les tests utilisent `unittest`, des sinusoïdes originales et des doubles du modèle.
Ils couvrent aussi les deux files/threads internes, l'arrêt avant libération du
calcul, la reprise du volume, les erreurs avant/après les premiers octets, la
provenance, les quotas, le refus intercompte et la suppression. Les tests de
décodage réel sont ignorés explicitement si FFmpeg manque ; leur absence ne doit
pas être présentée comme une réussite. Le test de politique YAML utilise un
double du parseur sur le sous-ensemble JSON pour rester sans dépendance lourde.

Il reste à exécuter le build de l'image, l'audit des dépendances transitives et une
qualification avec les vrais poids autorisés : temps du premier son, débit CPU,
mémoire, interruption physique, réouverture des profils, lisibilité et naturalité
françaises, Safari/iPhone, charge simultanée et coût par minute. Aucune mesure
réelle de ces points ni équivalence avec Grok n'est déduite des tests unitaires.
Ce worker n'expose aucun entraînement, aucune auto-modification des poids ni
collecte de conversations pour l'apprentissage.
