# Balayage ligne par ligne : AUDIT-STICK-SCENE (nilbuild/stick-scene)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de stick-scene n'a pas été ouvert : tout vient de `AUDIT-STICK-SCENE.md` et du code de Sklubot.

**Résumé.** Le tableau de l'audit a **12 lignes** PARTIEL (6) ou MANQUANT (6 ; l'audit en annonce 7), plus **1 ligne « IDÉE »** que j'ai relue aussi : **13 lignes**. Résultat : **11 FAIT, 2 PARTIEL, 0 MANQUE, 0 ÉCARTÉ**. Les 5 points de « À faire » et les 2 écarts sont faits (dont l'import d'une compétence avec ses fichiers d'accompagnement).

En clair : la compétence « Illustration animée de page » (`server/skills-library/illustration-animee`) reprend stick-scene : comprendre le produit en une ligne, proposer 2 ou 3 métaphores et laisser choisir, les règles de style, la bibliothèque `stick.js` récupérée à une version figée (avec ses déclencheurs, le mouvement réduit, l'arrêt hors écran et la phrase pour les lecteurs d'écran), puis une vérification image par image. Sklubot sait aussi photographier une page à plusieurs instants (planche-contact) et renvoie les erreurs de la console de chaque page publiée. Il ne reste que le contrôle automatique du mouvement image par image (les bras qui sautent entre deux images) et une petite règle de style.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Contrôle · vérificateur de mouvement à 60 images/s | Repérer tout seul un bras qui saute ou traverse le visage entre deux images | Planche-contact à 1-6 instants (`server/src/contactsheet.ts`, option `moments`, test `server/test/page-qa-tools.test.ts`) ; la compétence demande des captures environ chaque seconde et de regarder chacune (`illustration-animee` § 5) | Aucun contrôle automatique image par image : la compétence dit même « ne lance pas ses scripts » ; un défaut entre deux captures peut passer | peu | M |
| Méthode · « un agent ne réagit pas instantanément » (IDÉE) | Montrer un petit temps de réflexion avant l'action dans une scène | Les personnages de l'interface ont une pose « réfléchit » (`web/src/components/Character.tsx` l.425) | Pas de règle « une pause visible avant l'action » dans `illustration-animee` | non | S |

## 2. Écarté exprès

Aucune ligne n'est écartée.

## 3. Fait

- Comprendre le produit en 2 lignes, une idée par scène → `server/skills-library/illustration-animee/SKILL.fr.md` § 1 et introduction (« Une petite scène, une idée »)
- Proposer 2-3 métaphores, laisser choisir → `illustration-animee` § 1 (avec `ask_user`) ; règle générale « deux ou trois idées avant un visuel » dans `regles-de-mise-en-page`
- Catalogue de métaphores et erreurs connues → liste dans `illustration-animee` § 1 ; `references/craft.md` de la bibliothèque à lire (§ 2)
- Règles de style (encre, un seul accent, vide, personnage jamais caché, montrer le résultat) → `illustration-animee` § 3
- Élément `<stick-scene>` sans dépendance → `stick.js` récupéré à la version `ca84311…` et joint à la page (`illustration-animee` § 2 et § 4)
- Déclencheurs `view`, `click`, `hover`, `loop` → `illustration-animee` § 4
- Mouvement réduit → image fixe de `stick.js`, à vérifier (§ 4, § 5) ; contrôle `motion` de chaque page publiée (`server/src/pagecheck.ts`)
- Ne dessine pas hors écran → comportement de `stick.js` utilisé tel quel
- `aria-label` depuis `label` → `illustration-animee` § 3 (« donne à label une phrase simple »)
- Planche-contact à des instants choisis → `server/src/contactsheet.ts` (`moments`), test `server/test/page-qa-tools.test.ts`
- Erreurs de la page pendant le rendu → console et chargements ratés dans le contrôle automatique (`server/src/pagecheck.ts`, test `server/test/pagecheck.test.ts`)
- (§ À faire 5) Import d'une compétence avec ses fichiers texte (JS, CSS, modèles), jamais lancés sur le serveur → `server/src/skillfiles.ts` (L130), `server/src/skillsgithub.ts`

## 4. Doutes

- Plusieurs lignes « FAIT » reposent sur le fait que le bot récupère `stick.js` depuis GitHub à la version figée : cela demande un ordinateur Linux avec accès au réseau. Je n'ai pas vu de test qui le fait.
- Compatibilité de `stick.js` avec la politique de sécurité des pages Sklubot : non testée (comme dans l'audit).
