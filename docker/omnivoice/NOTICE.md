# OmniVoice sidecar — provenance et licences

Ce dossier contient **notre** code (`server.py`, un adaptateur HTTP fin) qui appelle la
bibliothèque d'inférence OmniVoice. Aucun code de l'application desktop « OmniVoice
Studio » (AGPL-3.0, dépôt debpalash/Galest) n'est utilisé ni copié : seules les idées
fonctionnelles (clonage vocal zero-shot, conception de voix par description, doublage)
sont reprises, réimplémentées nativement.

Composants exécutés par le conteneur :

- **Code moteur** : `omnivoice` sur PyPI (0.2.1), dépôt <https://github.com/k2-fsa/OmniVoice>,
  **Apache License 2.0**.
- **Poids du modèle** : `k2-fsa/OmniVoice` sur Hugging Face, téléchargés au build de
  l'image (aucun accès réseau ensuite). Ils dérivent de Qwen3-0.6B (Apache-2.0) et
  incluent un tokenizer audio sous **Boson Higgs Audio 2 Community License**
  (`audio_tokenizer/LICENSE` dans le dépôt HF) : usage interne auto-hébergé autorisé ;
  toute redistribution des poids doit respecter cette licence et celle du modèle de base.
- **PyTorch / torchaudio** (CPU) : BSD-3-Clause. **FastAPI / uvicorn / soundfile** :
  licences MIT/BSD respectives, voir leurs métadonnées PyPI.

Avertissement du modèle (README k2-fsa) : l'utilisation du clonage vocal pour
l'usurpation, la fraude ou sans le consentement de la personne clonée est interdite.
Dans Sklubot, la création d'un clone est réservée au propriétaire du compte, rattachée
à son compte, et supprimable par lui.
