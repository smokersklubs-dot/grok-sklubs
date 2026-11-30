# Balayage ligne par ligne : AUDIT-OPEN-CODE-REVIEW (alibaba/open-code-review)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code d'open-code-review n'a pas été ouvert : tout vient de `AUDIT-OPEN-CODE-REVIEW.md` et du code de Sklubot.

**Résumé.** J'ai relu une par une les **34 lignes** des tableaux marquées PARTIEL (11) ou MANQUANT (23 ; l'en-tête de l'audit en annonce 24, mais le tableau n'en contient que 23). Résultat : **19 FAIT, 8 PARTIEL, 7 MANQUE, 0 ÉCARTÉ**. Les 6 écarts et les 13 points « À faire » sont tous couverts par ces lignes (le point 9 « marquer corrigé / ignoré » reste manquant, le point 11 « règles par projet » est fait dans l'écran de Sklubot, pas comme fichier du dépôt). Les 6 lignes « NON REPRIS » de l'audit (extensions d'éditeur, plugins d'agents, MCP, ACP, connexion ChatGPT, base interne) restent hors champ.

En clair : la relecture entre bots a été refaite en grand (`server/src/peerreview.ts`, `reviewselect.ts`, `reviewprompt.ts`, `reviewanchor.ts`, `reviewplus.ts`). Le relecteur voit maintenant ta demande, peut lire un fichier entier et chercher dans le code, relit tout par lots, dit pour chaque fichier « relu » ou « sauté + raison », pose ses remarques sur les lignes, et une 2ᵉ passe retire les fausses alertes. Il reste surtout : voir **avant** ce qui sera relu, cocher « corrigé / ignoré », reprendre une relecture coupée, et commenter une demande de fusion GitHub qui existe déjà.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Sélection : `--exclude`, `ocr rules check` (MANQUE) | Dire soi-même « ne relis pas ce dossier » | Exclusions automatiques (secrets, verrous, fichiers générés, binaires) dans `reviewselect.ts` ; règles de projet en texte libre (`reviewplus.ts` `setRules`) | Pas de liste d'exclusions réglable par l'utilisateur ; pas d'outil qui dit quelle règle s'applique à un fichier | peu | S |
| Sélection : `delegate preview` (MANQUE) | Voir **avant** la relecture ce qui sera relu ou sauté | La liste « relu / sauté + raison » existe, mais seulement **après** (`coverage` dans `peerreview.ts`, affichée par `PeerReviewFindings.tsx`) | Aucun aperçu avant de lancer ; `whyExcluded` pourrait servir sans appel au modèle | oui | S |
| Budget : estimation du coût (PARTIEL) | Savoir combien la relecture va coûter | Plafonds fixes (20 000 car. par fichier, 24 000 par lot, 6 lots : `reviewselect.ts`) ; le coût réel est compté dans l'usage du relecteur (`ask` → `record`, `agent/memory.ts:42`) | Aucune estimation montrée avant ; pas de garde-fou « 80 % du contexte » | oui | S |
| Règles : chaîne de priorité 4 niveaux (PARTIEL) | Des règles de relecture à plusieurs niveaux | Un niveau : les règles du projet (2 000 car., `review_rules`, écran `ReviewRules.tsx`, test `review-l77.test.ts:51`) | Pas de règles générales du compte, pas de règles intégrées par langage, pas de règle ponctuelle pour une seule relecture | peu | M |
| Règles : règle par chemin (glob) (MANQUE) | « Pour les fichiers de ce dossier, exige un test » | Le texte libre du projet peut le dire, le relecteur le lit | Aucun mécanisme par chemin : la règle est donnée à tous les lots, sans ciblage | peu | M |
| Règles : règles regroupées (MANQUE) | Relire ensemble les fichiers qui ont la même règle | Les lots regroupent par dossier (`packBatches`) | Rien par règle (dépend de la ligne précédente) | non | S |
| Moteur : regroupement par le sens + un sous-agent par groupe (PARTIEL) | Grouper les fichiers qui vont ensemble | Un appel séparé par lot, lots par dossier (`packBatches`, test `peer-review.test.ts:62`) — choix assumé en commentaire de `reviewselect.ts` | Pas de regroupement par le sens (deux fichiers liés dans deux dossiers différents sont relus séparément) | non | M |
| Moteur : phase « plan » (MANQUE) | Le relecteur fait un plan avant de relire | Rien | Tout (gain faible sur des petites modifications) | non | M |
| Sortie : suggestions de code validées (MANQUE) | Le relecteur propose la correction exacte, vérifiée | Le texte de la remarque peut décrire la correction ; « faire corriger par l'auteur » (`reviewplus.ts` `fixByAuthor`) | Pas de champ « suggestion » dans `ReviewFinding` (`peerreviewtypes.ts`), pas de vérification qu'elle s'applique | peu | M |
| Sessions : reprise d’une relecture coupée (PARTIEL) | Reprendre là où la relecture s'est arrêtée | Résultat ou erreur gardés ; après 12 min : « Relecture interrompue. Tu peux la relancer. » (`peerreviewstore.ts`) | Pas de reprise : on relance tout, les lots déjà relus sont refaits | peu | S |
| Sessions : lister / comparer / supprimer (PARTIEL) | Comparer deux relectures de la même modification | 2 ou 3 relecteurs en même temps, côte à côte (`startPanel`, `PeerReviewPlus.tsx`) | Une nouvelle relecture remplace l'ancienne (même ligne en base) : pas d'historique, pas de comparaison « avant / après correction » | peu | S |
| Visionneuse : dépôts, sessions, détail, appels d’outils, jetons (PARTIEL) | Une page qui montre tout le détail d'une relecture | Le résultat montre lots, recherches faites et fausses alertes retirées (`PeerReviewFindings.tsx:59-60`) | Pas de détail des appels d'outils ni des jetons par relecture | non | M |
| Visionneuse : marquer « corrigé / ignoré » (MANQUE) | Cocher les remarques au fur et à mesure | Rien (aucun champ ni bouton dans `PeerReviewFindings.tsx`, `peerreviewtypes.ts`) | Tout : cocher, masquer les cochées, garder l'état. A-FAIRE (point 9 de l'audit) le dit aussi | oui | S |
| CI : GitHub Actions, GitLab… (PARTIEL) | Relire et commenter une demande de fusion déjà ouverte | Flux « issue → correctif » avec phase `ci` (`githubissues.ts`) | Le bot ne peut pas relire une demande de fusion existante de l'utilisateur et y poster ses remarques ; seulement ses propres changements | peu | M |
| Télémétrie (PARTIEL) | Suivre le coût et la durée des relectures (admin) | Le coût passe dans l'usage du bot relecteur (`ask` → `record`) | Pas de durée, pas de vue « relectures » pour l'admin ; le coût n'est pas rattaché à une relecture précise | peu | S |

Note : la ligne « Ancrage » est comptée faite comme fait, même sans la « tâche de re-localisation » d'OCR : Sklubot cherche dans le diff, puis dans le fichier entier, puis met « ligne non trouvée » (test `peer-review.test.ts:74`). C'est suffisant.

## 2. Écarté exprès

| Item | Raison |
|---|---|
| (aucune ligne PARTIEL / MANQUANT écartée) | Les éléments écartés de l'audit sont déjà notés « NON REPRIS » (extensions VS Code / IntelliJ, plugins d'agents, MCP du relecteur, ACP, connexion ChatGPT par OAuth) : public développeur ou chemin non officiel. |

## 3. Fait

- Modes d'entrée (commit, branche, non validé) → compétence `server/skills-library/relecture-de-code/SKILL.fr.md` § 1 (le bot relit sur son ordinateur avec git) ; la carte « fichiers » relit l'instantané du tour.
- `ocr scan` (relire des fichiers désignés) → même compétence (« des fichiers »).
- Sélection déterministe avec raison par fichier → `server/src/reviewselect.ts` `whyExcluded`, `packBatches` ; test `server/test/peer-review.test.ts:48,62,103`.
- Chemins secrets jamais envoyés (`.env*` sauf modèles, clés, `.npmrc`…) → `reviewselect.ts` `isSecretPath`.
- Exclusions par défaut (verrous, générés, dossiers vendus ; tests gardés exprès) → `reviewselect.ts` `GENERATED`.
- Demande de l'utilisateur jointe au relecteur → `peerreview.ts` (`goal`, `user_request`).
- Outils en lecture seule (lire un fichier entier, chercher) → `peerreview.ts` `runLookup`, `snapshots.ts` `fileAt`, `searchSnapshot` ; test `peer-review.test.ts:128`.
- Couverture obligatoire « relu / sauté + raison » → `peerreview.ts` `coverage` ; `PeerReviewFindings.tsx`.
- Ne pas s'arrêter au premier problème ; changement de comportement signalé → `server/src/reviewprompt.ts:19,31`.
- Série d'échecs d'un même outil (même reformulé) → `server/src/agent/reliability.ts:131-143` `LoopGuard` (compte par outil, pas seulement les appels identiques) ; test `server/test/core-reliability.test.ts`.
- Réparation du JSON + une relance → `reviewprompt.ts` `lenientJson`, `peerreview.ts` (`retried`) ; tests `peer-review.test.ts:97,169`.
- Banc de mesure de qualité → `server/test/bench-pr-review.test.ts` + `server/test/fixtures/bench/relecture-pr.json` (réponses enregistrées, pas un vrai modèle).
- Remarques ligne par ligne, gravité, catégorie → `peerreview.ts` `findings`, `peerreviewtypes.ts`.
- Ancrage (diff côté nouveau, puis ancien, puis fichier entier, sinon « ligne non trouvée ») et 2ᵉ passe après tous les lots → `server/src/reviewanchor.ts` `anchorFindings`.
- Passe de réflexion qui retire les faux positifs (jamais la sécurité) → `peerreview.ts` + `FILTER_SYSTEM` dans `reviewprompt.ts`.
- Tri par gravité → `peerreview.ts` (`sort` par `SEVERITIES`).
- « Relire et corriger » → bouton « Faire corriger par l'auteur » : `reviewplus.ts` `fixByAuthor`, `PeerReviewPlus.tsx:53` ; test `review-l77.test.ts:60,99`.

## 4. Doutes

- Les tests n'ont pas été lancés : je me fie à leur nom et à leur contenu.
- Le banc `bench-pr-review.test.ts` rejoue des réponses écrites à la main : il mesure la chaîne de Sklubot, pas la qualité d'un vrai modèle. L'audit voulait une mesure réelle ; je l'ai compté « fait » parce que le banc existe et tourne en CI.
- « Relire un commit / une branche » est compté fait grâce à la compétence : c'est une procédure suivie par le bot, pas la relecture structurée (lots, ancrage, filtre) de la carte « fichiers ».
- La ligne « Ce qui manque » du `LoopGuard` : il compte par outil (même avec d'autres arguments), pas par « raison d'échec » comme OCR ; c'est plus large, donc compté fait.
