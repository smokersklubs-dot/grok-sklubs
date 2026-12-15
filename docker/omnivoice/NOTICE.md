# OmniVoice — laboratoire interne, provenance et limites

**État vérifié le 14 décembre 2026 : les poids officiels ne sont pas une base
commerciale autorisée pour SKLUBOT.** La fiche officielle indique code Apache-2.0
mais **modèle préentraîné CC-BY-NC**, en raison des données d'entraînement, dont
Emilia. L'ancienne description de cette PR était incomplète. Le caractère local,
gratuit ou auto-hébergé ne retire pas la restriction non commerciale.

Sources primaires :

- Code : <https://github.com/k2-fsa/OmniVoice>, paquet `omnivoice==0.2.1`, Apache-2.0.
- Poids : <https://huggingface.co/k2-fsa/OmniVoice#license>, CC-BY-NC d'après la
  fiche actuelle. Une révision et les licences exactes du snapshot doivent être
  archivées lors de sa provision ; elles ne sont pas prouvées par un nom de modèle.
- Tokenizer inclus dans le modèle :
  <https://huggingface.co/k2-fsa/OmniVoice/blob/main/audio_tokenizer/LICENSE>,
  **Boson Higgs Audio 2 Community License**, incorporant des conditions Llama 3.
  Le texte s'applique aussi aux produits/services qui utilisent les composants :
  notices/attribution, conditions concernant les modèles dérivés et l'amélioration
  d'autres LLM, et licence élargie à demander au-delà de 100 000 utilisateurs
  actifs annuels. Ce tokenizer n'est pas simplement « Apache-2.0 ». Les conditions
  complètes et leur application doivent être vérifiées avant toute distribution.
- API officielle : <https://github.com/k2-fsa/OmniVoice/blob/master/omnivoice/models/omnivoice.py>.
- Voix conçues : <https://github.com/k2-fsa/OmniVoice/blob/master/docs/voice-design.md>.

Ce dossier contient notre adaptateur HTTP original. Aucun code de l'application
desktop « OmniVoice Studio » (`debpalash/Galest`, AGPL-3.0) n'est repris. Les poids
Qwen servant de base ne changent pas la licence du modèle final.

## Activation du laboratoire

Le service est désactivé par défaut (`SKLUBOT_OMNIVOICE=0`) et le chargement exige
aussi `SKLUBOT_OMNIVOICE_NONCOMMERCIAL_LAB=1`. Ce drapeau est une séparation
technique de l'usage laboratoire ; il n'accorde aucun droit commercial ni ne rend
admissible un usage interdit par une licence. Les routes exigent une clé interne
d'au moins 32 caractères (`SKLUBOT_OMNIVOICE_API_KEY`). Ne jamais la publier dans
le navigateur ni exposer le port du sidecar.

L'image **ne télécharge aucun poids**, même au build. Un snapshot autorisé est
provisionné séparément par l'opérateur et monté en lecture seule :
`OMNIVOICE_MODEL_DIR` côté hôte → `/models/omnivoice`. Il doit contenir
`config.json`, les poids Safetensors, le tokenizer texte et
`audio_tokenizer/config.json` avec les fichiers associés. Consigner la révision
immuable, les empreintes des fichiers et leurs licences dans le dossier de
qualification avant de charger un modèle réel. Le runtime force le mode hors
ligne ; il ne récupère pas un tokenizer absent ou un modèle Whisper.

Le processeur est utilisé explicitement : PyTorch CPU 2.8.0, au plus quatre threads
(deux par défaut), quota CPU Compose, une opération lourde à la fois. Une machine
GPU seule ne change pas cette implémentation. Il faudrait une image CUDA adaptée,
un choix explicite de périphérique et une nouvelle qualification pour l'utiliser.

## Contrat et mesures de protection

- Toutes les routes `/v1/*` exigent `Authorization: Bearer <secret>`. `GET /` expose
  uniquement disponibilité/capacités, sans liste ou nombre de clones.
- `owner` est obligatoire dans les paramètres de liste/suppression, le JSON de
  synthèse et le formulaire de clonage. Le serveur SKLUBOT déduit ce propriétaire
  de la session ; le navigateur ne peut pas le choisir. Les clones sans
  propriétaire issus de l'ancienne version sont inaccessibles. Le secret autorise
  le serveur interne à agir pour ses comptes ; il n'est pas une clé utilisateur.
- Les requêtes sont bornées **avant** le parseur JSON/multipart, y compris sans
  `Content-Length`. Audio : 10 Mio maximum, 2–30 secondes après décodage (3–10 s
  conseillées par l'amont), signal non silencieux. Le transcript est obligatoire
  et ne doit pas dépasser 2 000 caractères. `consent=true` confirme les droits sur
  la voix et sa date est conservée. Cette déclaration ne remplace pas la preuve
  des autorisations nécessaires.
- Formats : WAV, FLAC, MP3, Ogg, WebM, M4A. FFmpeg ne reçoit que des octets via
  `pipe`, avec démultiplexeur imposé, protocoles limités à `pipe`, durée, threads
  et temps d'exécution bornés. Certains M4A non adaptés à une lecture séquentielle
  peuvent nécessiter un export WAV ; aucun repli sur une URL ou un fichier non
  contrôlé n'est autorisé.
- Synthèse : 1 000 caractères, vitesse 0,5–3, langue optionnelle. L'audio de sortie
  est un WAV mono 24 kHz complet, borné à 90 s lors de sa validation. Un retour 429
  avec `Retry-After` refuse la surcharge. Après 180 s, la requête renvoie 504 mais
  l'opération PyTorch déjà engagée conserve son verrou jusqu'à sa fin : elle ne
  peut pas être interrompue en sécurité dans un thread. Un noyau bloqué impose le
  redémarrage du sidecar. Un worker séparé tuable reste une amélioration possible.
- Au plus 20 clones par propriétaire et 200 au total, 16 Mio par prompt sauvegardé,
  cache LRU limité à 16 prompts. Registre écrit atomiquement sous verrou ; un
  registre invalide bloque l'accès au lieu d'effacer la propriété. Un seul worker
  et une seule instance peuvent écrire dans ce volume.

## Capacités réelles et qualification restante

`generate()` renvoie une liste de waveforms après le calcul complet. Ce sidecar
ne propose **aucun streaming natif** et indique `streaming=false`, `batch=true`,
`commercial_use=false`. Découper un texte en phrases n'en ferait pas un modèle à
génération audio incrémentale. Il ne faut pas le proposer comme moteur d'appel
interactif ni le brancher à la place du contrat de streaming existant.

Le modèle amont annonce plus de 600 langues, dont le français, mais cela ne
constitue pas une mesure de qualité des langues ni des voix pour notre produit.
Les attributs d'accent anglais n'agissent qu'en anglais, les dialectes chinois
qu'en chinois. Des descriptions « design » peuvent produire des identités vocales
différentes à chaque génération ; un clone sauvegardé permet de réutiliser une
référence. Ce mécanisme n'est ni un entraînement ni une boucle d'auto-amélioration.

Les tests de ce dossier utilisent exclusivement des doubles de modèle et des sons
artificiels ; ils ne prouvent ni fidélité de clonage, ni qualité française, ni
latence réelle. L'ancien compte rendu de PR annonce environ 58 s pour 2,4 s d'audio
sur CPU : ce résultat doit être accompagné de ses propres traces pour être retenu
comme mesure qualifiée. Aucun modèle réel n'a été exécuté pour le durcissement.

Les dépendances HTTP directes sont épinglées ; le graphe complet du moteur, les
empreintes d'image et le scan de sécurité d'une image réellement construite restent
à qualifier. Les composants directs ont leurs licences propres (PyTorch, NumPy,
FastAPI, Uvicorn, python-multipart). Aucune garantie globale « tout Apache » n'est
donnée pour l'image ou ses poids.

Tests locaux sans téléchargement de modèle :

```sh
python -m unittest discover -s docker/omnivoice -p 'test_*.py' -v
```

Ces tests nécessitent NumPy, FastAPI, python-multipart, HTTPX et FFmpeg dans
l'environnement de test. L'absence de FFmpeg est signalée comme un test ignoré,
jamais comme un décodage validé.
