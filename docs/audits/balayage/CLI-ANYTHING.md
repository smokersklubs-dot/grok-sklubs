# Balayage ligne par ligne : AUDIT-CLI-ANYTHING (HKUDS/CLI-Anything)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de CLI-Anything n'a pas été ouvert : tout vient de `AUDIT-CLI-ANYTHING.md` et du code de Sklubot.

**Résumé.** J'ai relu **32 lignes** : les **11** lignes PARTIEL (6) ou MANQUANT (5) du tableau 1 (l'audit en annonce 6 MANQUANT, le tableau en a 5), et les **21** lignes du tableau 2 marquées « à reprendre » (4 ADAPTER, 17 IDÉE ; les 49 « NON » restent écartées par l'audit). Résultat : **16 FAIT, 7 PARTIEL, 9 MANQUE, 0 ÉCARTÉ**. Les 9 points de « À faire » et les 4 écarts sont couverts par ces lignes.

En clair : les quatre compétences « à adapter » existent (`diagrammes` avec `mermaid-cli` dans l'image et draw.io, `sous-titres`, `notes-obsidian`), ainsi que les fiches outils (retouche d'images, son avec ffmpeg, nettoyage de tableaux, livres numériques, trouver et installer un outil, écrire un petit outil). La carte « trajectoire » montre les rendus successifs d'un travail créatif sans jamais montrer un aperçu périmé, et deux bots ne peuvent plus écrire le même fichier du dossier d'équipe en même temps. Ce qui manque est surtout de niche : montage vidéo multi-pistes (MLT), connecteurs vers des applis que le patron héberge (ComfyUI, n8n, Zotero, Joplin, Firefly III), Inkscape.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| T1 Méthode `/cli-anything` | Le bot fabrique un outil pour piloter un logiciel qui n'a pas d'API | Compétence `petit-outil-cli` (une tâche, aide, essai à blanc, test, rangé dans `~/outils/`) | Pas la méthode complète « lire le code d'un logiciel, concevoir son outil, le tester contre le vrai logiciel » (l'audit § À faire 5 le dit « en partie ») | peu | M |
| T1 `--dry-run` et sauvegarde | Essayer « à blanc » avant de modifier | Essai à blanc par défaut pour les outils que le bot écrit (`petit-outil-cli` § Étapes 3) ; instantanés avant/après un tour et annulation (`server/src/snapshots.ts`) | Les outils de Sklubot qui modifient des fichiers n'ont pas d'option « montre-moi d'abord ce que tu changerais » | peu | S |
| T1 Fiche générée depuis l'outil | Écrire la fiche d'utilisation d'un outil installé à partir de son aide | « Enregistre comment l'utiliser en compétence (skill_save) » (`petit-outil-cli`) ; `skill_propose` / `skill_save` | Rien ne lit le `--help` d'un outil pour en tirer la fiche ; le bot l'écrit à la main | non | S |
| T1 Catalogue d'outils (`cli-hub`) | Une liste d'outils connus et sûrs pour les bots | Compétence `installer-un-outil-cli` (source officielle, version figée, empreinte, accord du patron, inventaire `~/outils/INSTALLES.md`) ; `sklubot-install` | Pas de catalogue d'outils recommandés : le bot cherche seul | peu | M |
| T1 Guide « méthode d'aperçu » | Comment montrer l'avancement d'un travail créatif | Les règles sont dans l'outil `creation_render` et la carte trajectoire (`server/src/agent/creations.ts`) | Pas de guide écrit pour le bot sur quand et quoi rendre à chaque étape | non | S |
| T1 Passe qualité régulière | Revoir de temps en temps les outils installés par les bots | Inventaire des outils installés (`~/outils/INSTALLES.md`, `installer-un-outil-cli` § 5) | Aucune revue périodique (versions dépassées, failles) | peu | S |
| T2 n8n | Faire travailler les bots avec un n8n que le patron héberge | n8n peut appeler un bot par l'API compatible OpenAI (`server/src/botopenai.ts`) | Pas de connecteur dans l'autre sens : le bot ne lance pas un flux n8n | peu | S |
| T1 Guide ffmpeg ↔ MLT | Traduire les filtres et caler les temps pour le montage | `server/templates/video-workflow.py`, `audio-ffmpeg`, `sous-titres` | Rien sur MLT / melt (grep « mlt », « melt ») | non | S |
| T2 Kdenlive / Shotcut (MLT) | Montage vidéo multi-pistes reproductible | ffmpeg, `video-workflow.py`, studio vidéo | Pas de `melt` dans l'image ni de fiche de montage multi-pistes | peu | M |
| T2 Inkscape | Graphismes vectoriels | Rien (grep « inkscape ») | Logiciel (GPL, ~100 Mo) et fiche | peu | M |
| T2 ComfyUI | Se brancher sur le ComfyUI (images en local) du patron | `image_generate` avec les fournisseurs de Sklubot | Aucun connecteur ComfyUI | non | M |
| T2 Navigateur en « dossiers » | Présenter une page comme des dossiers et fichiers | `element_snapshot` et les outils d'éléments | Rien (l'extension tierce reste exclue par l'audit) | non | S |
| T2 Joplin | Notes Joplin | `notes-obsidian` pour un dossier Markdown partagé ; mémoire | Rien pour Joplin | peu | S |
| T2 Zotero | Bibliothèque de références (chercheurs) | Rien (grep « zotero ») | Connecteur à l'API web officielle de Zotero | non | S |
| T2 Firefly III | Finances personnelles hébergées par le patron | Modèle `server/templates/suivi-finances.md` | Connecteur à l'API de Firefly III | non | S |

## 2. Écarté exprès

Aucune des 32 lignes relues n'est écartée. (Les 49 lignes « NON » du tableau 2 sont couvertes par A-FAIRE § 4 : « Harnais CLI-Anything de niche ou lourds (Blender, FreeCAD, QGIS, Krita, MuseScore, OBS, Rekordbox, Live2D, iTerm2, Safari…) », « Services payants ou tiers : mermaid.ink, … Novita, MiniMax, AnyGen », « Modèles Ollama réglés par le bot ».) Inkscape n'est pas nommé dans cette liste : je l'ai laissé en MANQUE.

## 3. Fait

- T1 Vérifier le fichier produit → `methode-de-travail` § 3 ; contrôles propres à chaque fiche (`sous-titres` § 5, `audio-ffmpeg` « Vérifier », `retouche-d-images` « Vérifier »)
- T1 Verrou du dossier d'équipe → `team_file_write` (une écriture à la fois, version attendue) et `team_lock` (`server/src/agent/tools-teamfolder.ts`), test `server/test/finishing-l161.test.ts`
- T1 Arguments, chemins, clés → clés hors de l'ordinateur du bot, `destructiveCommand` (`server/src/agent/irreversible.ts`), `resolveInWorkspace` (l'audit ne notait rien de manquant)
- T1 Protocole d'aperçu → `creation_render` et carte « trajectoire » : copie de chaque rendu, « aucun changement », « aucun progrès », comparaison côte à côte (`server/src/agent/creations.ts`, `TrajectoryCard.tsx`, test `server/test/creations.test.ts`)
- T2 drawio + mermaid → `server/skills-library/diagrammes` ; `mmdc` (mermaid-cli 12.2.0) dans `docker/desktop/Dockerfile` l.87
- T2 videocaptioner → `server/skills-library/sous-titres`
- T2 obsidian → `server/skills-library/notes-obsidian` (dossier partagé par le Relais, sans module REST)
- T2 cli-hub-meta-skill → `server/skills-library/installer-un-outil-cli`
- T2 gimp → `server/skills-library/retouche-d-images`
- T2 audacity → `server/skills-library/audio-ffmpeg`
- T2 openscreen → `server/skills-library/visite-guidee-video` (zoom doux, fondus, titres avec ffmpeg)
- T2 intelwatch → `server/templates/veille-recherche.md`, compétences `etude-de-marche`, `signaux-d-embauche`
- T2 macrocli → parcours enregistrés et rejoués (`server/src/agent/flowrecord.ts`, L165)
- T2 calibre → `server/skills-library/livres-numeriques`
- T2 openrefine → `server/skills-library/nettoyer-des-donnees`

## 4. Doutes

- Le tableau 2 n'a pas de statut PARTIEL / MANQUANT : j'ai pris ses lignes ADAPTER et IDÉE comme « à reprendre ». Si on ne compte que le tableau 1 : 11 lignes, 4 FAIT, 6 PARTIEL, 1 MANQUE.
- Les compétences « FAIT » sont vérifiées comme fichiers de la bibliothèque (test `server/test/skills-library.test.ts`), pas en usage réel.
- « intelwatch » est compté FAIT parce que la veille existe ; la partie « sources à vérifier » de l'audit n'a pas été contrôlée ligne à ligne.
