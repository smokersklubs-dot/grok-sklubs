# Balayage ligne par ligne : AUDIT-ASTRYX (meta/astryx)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le dépôt Astryx n'a pas été ouvert : tout vient de `AUDIT-ASTRYX.md` et du code de Sklubot tel qu'il est aujourd'hui (des constructeurs travaillent en parallèle).

**Résumé.** J'ai relu les 18 lignes PARTIEL (8) ou MANQUANT (11) des tableaux (une ligne MANQUANT « tests de pureté du prompt » comptée à part), la compétence `astryx` (IDÉE), les 3 écarts et les 9 lignes NON REPRIS. Soit **31 lignes : 16 FAIT, 3 PARTIEL, 3 MANQUE, 9 ÉCARTÉ**. Les 7 points « À faire » sont couverts par ces lignes ; seul le n° 6 (banc d'évaluation) reste manquant.

En clair : ce qu'Astryx apportait d'utile est dans Sklubot. Une compétence « Modèles statiques de pages » garde 4 pages prêtes (tableau de bord, tableau filtrable, formulaire en étapes, kanban) avec la règle « partir d'un modèle, relire, remplacer chaque valeur d'exemple », plus une option « petite appli React » livrée construite. Dix thèmes prêts (« Thèmes sans marque »), un contrôle automatique à la publication (couleurs en dur, texte alternatif, contraste, focus), une lecture des longues compétences par sommaire puis section, et un outil `capability_gap` (« il me manque une capacité », visible par toi). Ce qui manque : la plupart des 58 modèles de pages (connexion, paiement, réglages, galerie…), une recherche classée dans le contenu des compétences, et une façon de **mesurer** si une compétence de design améliore vraiment les pages.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Éval « Vibe tests », À faire n° 6 | Vérifier qu'une compétence de design rend vraiment les pages meilleures (mêmes demandes, avec et sans la compétence) | Tests de forme de la bibliothèque (`server/test/skills-library.test.ts`) ; santé des compétences (lectures comptées, `server/src/skillhealth.ts`) | Aucun banc qui compare la qualité des pages produites (grep : rien) | peu | M |
| Éval « pureté du prompt, découverte, nommage » | Tests qui vérifient que les consignes et noms d'outils restent clairs | Tests de catalogue et de notices | Rien de tel | non | M |
| Modèles « 58 modèles de pages » | Des pages de départ pour beaucoup de cas | 13 modèles (`server/skills-library/modeles-de-pages/`) + 4 fichiers prêts (`modeles-statiques/files/` : tableau de bord, tableau filtrable, assistant, kanban) | Pas de modèle de connexion, paiement, réglages, galerie, documentation ; tableaux de bord : 1 au lieu de 7 | oui | M |
| CLI `search` | Chercher dans le contenu de toutes les compétences, résultats classés | `guide_search` pour les guides web (`server/src/agent/guidesearch.ts`) ; `skill_read` par nom | Pas de recherche classée dans le texte des compétences (grep `skill_search` : rien) | peu | S |
| CLI `doctor` | Vérifier que l'ordinateur du bot va bien | Docteur de l'installation et du compte (`server/src/doctor.ts`) ; « Test du bureau » (`server/src/desktest.ts`, test `desk.test.ts`) | Le Docteur n'a pas de ligne « ordinateur du bot » ; le test du bureau ne vérifie pas tout (voir balayage AGENT-BROWSER) | peu | S |
| Modèles « 172 exemples de blocs » | Un exemple prêt par composant | Les 4 modèles statiques et les guides de composants web | Pas de bibliothèque d'exemples de blocs | non | M |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| `richtext`, `vega` / `charts`, `native`, registre shadcn, installation globale, `swizzle`, `upgrade` et codemods, `discover` / `integration` | A-FAIRE § 4 : « Public développeur » (et paquets non publiés ou expérimentaux, selon l'audit) |
| `blog` (flux publié lu sur le réseau) | Audit NON REPRIS : sortie réseau sans utilité pour Sklubot (pas de raison exacte au § 4, voir Doutes) |

## 3. Fait

- Thèmes (7 thèmes) → `server/skills-library/themes-sans-marque/` (10 thèmes en fichiers, MIT Hallmark), `theme-factory`
- Éditeur de thème « vérifié » → thèmes de l'appli refusés si un contraste WCAG échoue (`server/src/botthemes.ts`, test `server/test/finishing-l161.test.ts`) ; contraste des pages publiées vérifié (`server/src/pagecheck.ts`)
- `build` (choisir le modèle) et Règle « relire, remplacer les valeurs en dur », compétence `astryx`, À faire n° 2 → `skills-library/modeles-statiques/` (tableau « Fichier / Pour », « La règle : partir d'un modèle, relire, remplacer »)
- CLI `template` → fichiers gardés avec la compétence, lus par `skill_read` avec `file` (`server/src/agent/skilltools.ts` l.32)
- CLI `theme add/switch/build` → choisir un des fichiers de `themes-sans-marque/files`
- Export en HTML → option « petite appli React » livrée construite (`dist/`) dans `modeles-statiques` § « Option »
- CLI `component` / niveaux de détail, À faire n° 5 → lecture d'une longue compétence par sommaire puis section (`agent/skilltools.ts` `skillReadOutput`, L132)
- CLI `gap-report`, Écart n° 3, À faire n° 3 → outil `capability_gap` (`server/src/agent/caretools.ts` l.63, table `capability_gaps` dans `botcarework.ts`) ; test `server/test/botcare.test.ts`
- CLI langues → compétences en français et en anglais (`SKILL.fr.md` / `SKILL.md`)
- A11y par composant → `page_audit` avec axe et Lighthouse (`server/src/pageaudit.ts`), guides de composants web
- Lint « jetons plutôt que couleurs en dur », Écart n° 2, À faire n° 1 → règle « couleurs » et texte alternatif, contraste, focus du contrôle de `page_publish` (`pagecheck.ts`)
- Écart n° 1, À faire n° 4 tableau de bord à partir d'un modèle → `modeles-statiques/files/tableau-de-bord.html`
- À faire n° 7 (en partie dans l'audit) → même option React ; la CLI Astryx elle-même n'est pas installée (choix de l'audit)

## 4. Doutes

- « Éditeur de thème vérifié » : compté FAIT parce que les thèmes de l'appli sont bloqués sous les seuils de contraste et que les pages publiées sont contrôlées ; il n'y a pas d'outil qui vérifie un thème de page **avant** de l'utiliser.
- Export : l'option React dit « livre les fichiers de `dist/` » ; je n'ai pas vérifié qu'une appli construite passe la politique de sécurité des pages Sklubot (scripts, chemins).
- `blog` : pas de raison du § 4 d'A-FAIRE qui lui corresponde mot pour mot ; rangé en ÉCARTÉ car sans objet.
- Tests non relancés (consigne) : « FAIT » veut dire « code trouvé (et test quand il est cité) ».
