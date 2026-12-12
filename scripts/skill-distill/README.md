# Apprendre d’une session IA

La compétence de montage est intégrée au Studio pour tous les comptes. Le moteur lit la méthode commune avec `video_workflow` et `skill_id: "video-github"`. Chaque création ou révision de projet enregistre une feuille de montage privée dans `production.md`.

Les mainteneurs peuvent comparer une technique à une session de référence avec le guide `skill_id: "skill-distill"`. Ils intègrent les étapes générales validées aux versions française et anglaise de `server/skills-library/video-github/`, ajoutent un cas de test puis livrent la mise à jour. Pour vérifier le film, le Studio fournit le script avec `skill_id: "skill-distill"` et `skill_file: "verifier-export.mjs"`.

## Retrouver les méthodes de toute l’application

Les procédures communes vivent dans `server/skills-library/`, `server/templates/methodes/manuel.md` et leurs consignes courtes dans `server/src/agent/methodbriefs.ts`. À chaque demande pertinente, `appmethods.ts` choisit au maximum deux procédures. Un moteur texte reçoit les étapes utiles sans les noms d’outils qu’il ne peut pas appeler. La recherche complète accepte `skill_read({name: "sklubot", query: "devis"})`, puis par exemple `skill_read({name: "sklubot/monter-un-devis"})` ou `guide_read` pour une fiche du manuel. La bibliothèque est commune, sans copie dans les compétences du bot. Les anciennes règles d’accès restent en vigueur.

Les résultats d’objectifs similaires du titulaire peuvent ajouter une consigne de contrôle ou de reprise. Seuls les comptes rendus du même compte participent à ce choix. Le texte privé de ces objectifs ne devient jamais une consigne commune. Les poids des modèles restent inchangés.

Pour identifier d’autres techniques à vérifier parmi les réponses visibles sur le PC, depuis la racine du dépôt avec les dépendances installées, utiliser un répertoire privé hors dépôt. Exemple dans un terminal Unix.

```sh
out="$HOME/.sklubot/apprentissage/methodes-sklubot"
mkdir -p "$out"
node --import tsx scripts/skill-distill/catalogue.mjs "$out/catalogue.json"
python scripts/skill-distill/index_sessions.py --catalogue "$out/catalogue.json" --out "$out"
```

Le rapport `reperes-methodes.md` liste les procédures et des identifiants locaux. Les fichiers `reperes-methodes-prives.json` et `sources-methodes-privees.json` permettent de retrouver les passages. Le rapprochement est lexical. Un exemple n’est retenu pour l’application qu’après avoir vérifié son résultat, généralisé la méthode sans données personnelles et ajouté un test reproductible. Publier uniquement les consignes originales ou réutilisables selon leur licence. Quand une compétence est ajoutée, écrire sa consigne brève en français et en anglais, vérifier le choix du moteur avec une demande réaliste et relancer `server/test/app-methods.test.ts`.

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
