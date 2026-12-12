# Apprendre d’une session IA

La compétence de montage est intégrée au Studio pour tous les comptes. Le moteur lit la méthode commune avec `video_workflow` et `skill_id: "video-github"`. Chaque création ou révision de projet enregistre une feuille de montage privée dans `production.md`.

Les mainteneurs peuvent comparer une technique à une session de référence avec le guide `skill_id: "skill-distill"`. Ils intègrent les étapes générales validées aux versions française et anglaise de `server/skills-library/video-github/`, ajoutent un cas de test puis livrent la mise à jour. Pour vérifier le film, le Studio fournit le script avec `skill_id: "skill-distill"` et `skill_file: "verifier-export.mjs"`.

## Préparer des références sur le PC

Avec Python 3.10 ou plus récent, depuis la racine du dépôt :

```sh
python scripts/skill-distill/index_sessions.py
python scripts/skill-distill/index_sessions.py --imports "/chemin/vers/exports-choisis"
python scripts/skill-distill/index_sessions.py --export ID
```

Le premier lancement lit les dossiers de sessions usuels de Claude Code, Codex, pi/omp, les comptes rendus Antigravity et les données de conversation d’OpenCode en lecture seule. La seconde commande ajoute des exports JSON choisis de ChatGPT, Claude ou Gemini CLI. Les catégories servent à trouver des candidats. Par exemple, « timeline » peut aussi désigner l’historique d’une appli. Le nombre de mentions ne mesure pas la qualité du montage.

Par défaut, les résultats vont dans `~/.sklubot/skill-distill/`. `--out` choisit un autre dossier. Le rapport `reperes-video.md` donne les identifiants. `index-prive.json` indique l’emplacement des sources et les réglages cités. `extraits-video-prives.jsonl` contient de courts passages des réponses visibles à examiner sur le PC. La commande `--export ID` prépare un Markdown modifiable pour une seule référence. Conserver les sources sur le poste du propriétaire et ne verser dans le dépôt que les méthodes généralisées et vérifiées. Une nouvelle collecte remplace les résultats du dossier de sortie.

La méthode amont avec essais de modèles via tmux est fournie séparément dans [Skill Distill](https://github.com/sybil-solutions/skill-distill/tree/4c3b307096aea36ecd6cffddf52d1b415cf63d68). La collecte locale et le contrôle FFmpeg fonctionnent hors ligne. La reconnaissance des formats peut être vérifiée avec `python -m unittest discover -s scripts/skill-distill`.
