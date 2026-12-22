# Pocket TTS sidecar — provenance et licences

Ce dossier contient **notre** code (`server.py`, un adaptateur HTTP fin) qui lance le
binaire officiel Pocket TTS de Kyutai en sous-processus par langue.

- **Code du moteur** : binaire Rust officiel de <https://github.com/kyutai-labs/pocket-tts>
  (release épinglée, vérifiée SHA-256 au build), **licence MIT**.
- **Voix du catalogue** : chaque voix prête (`kyutai/tts-voices` sur Hugging Face) a sa
  propre licence détaillée sur sa fiche — à vérifier voix par voix avant usage commercial.
  **Cosette** (dossier `expresso/`) et **Jean** (dossier `ears/`) sont marquées « Non-commercial use only » : elles
  sont retirées du catalogue et refusées par le sidecar comme par le serveur. L'origine de **Juergen** et **Rafael**
  n'est pas indiquée sur les pages consultées : à demander à Kyutai avant de s'en servir dans un service payant.
- **Clonage** : les poids de clonage sont soumis aux conditions Kyutai (acceptation sur la
  fiche HF du modèle + jeton). Le sidecar ne les télécharge qu’avec un `HF_TOKEN` fourni
  par l’opérateur ; sans jeton, seules les voix catalogue fonctionnent. Ne clone jamais la
  voix de quelqu'un sans son accord explicite.
- **PyTorch** n’est pas utilisé (binaire autonome). FastAPI/uvicorn : licences MIT/BSD.
