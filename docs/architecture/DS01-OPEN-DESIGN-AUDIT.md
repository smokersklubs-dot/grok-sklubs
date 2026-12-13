# DS01 — Audit d’Open Design et décision pour le Design Studio

Chantier Design Studio (DS01 → DS05). Ce document dit ce qu’Open Design contient, ce qui peut être repris légalement,
ce que Sklubot a déjà, et ce qui a été décidé. Il sert de référence à chaque reprise future de fichiers Open Design.

## 1. Source auditée

- Dépôt : https://github.com/nexu-io/open-design, cloné hors du dépôt Sklubot (dossier temporaire), **commit épinglé
  `7a50edc86d8bfc64dd702b3ebf33b438c4c22ac5`** (9 décembre 2026).
- Licence racine : **Apache-2.0** (`LICENSE`). Pas de fichier `NOTICE` à la racine. Le README précise que les compétences
  et modèles livrés avec leur propre `LICENSE` gardent leur licence.
- Taille : ~365 Mo ; 4 225 `.ts`, 1 180 `.tsx`, 2 494 `.html`, 2 397 `.md`, 421 `.png`, 107 `.woff2`, 48 `.ttf`, 24 `.mp4`.
- Inventaire refait par un script (fichiers `LICENSE*`/`NOTICE*`/`COPYING*`, en-têtes `SPDX-License-Identifier`, manifestes
  des systèmes de design) ; seuls 2 fichiers portent un en-tête SPDX (`three.min.js`, MIT).

## 2. Inventaire

| Famille | Où | Volume | Contenu |
| --- | --- | --- | --- |
| Systèmes de design | `design-systems/<id>/` | 152 paquets | `manifest.json`, `DESIGN.md` (prose pour agents, 3–17 Ko), `tokens.css` (≈56 variables), souvent `components.html`, `preview/`, `DESIGN-<langue>.md` |
| Compétences (skills) | `skills/<id>/SKILL.md` | 171 | animation (GSAP, motion), « taste », critique, brand kit, web-clone… |
| Modèles de design | `design-templates/<id>/` | 116 | decks HTML (`html-ppt-*`, `guizang-ppt`), landing, dashboards, wireframes, posters |
| Modèles bruts | `templates/`, `prompt-templates/` | 4 + image/vidéo | squelettes de deck, prompts image/vidéo |
| Règles « craft » | `craft/*.md` | 12 | couleur, accessibilité, anti « AI slop », RTL… |
| Aperçu et export | `apps/daemon/src/deck-export.ts`, `apps/desktop/src/main/pdf-export.ts`, `deck-capture.ts` | — | PDF via Electron `printToPDF`, PPTX via `pptxgenjs` 4.0.1, captures d’écran du navigateur |
| Plugins / exemples | `plugins/_official/…` | — | démos motion avec polices et vidéos |

## 3. Matrice licence par famille de fichiers

| Famille | Licence constatée | Réutilisable chez nous ? | Condition |
| --- | --- | --- | --- |
| `design-systems/*/DESIGN.md`, `tokens.css` (150 « OpenDesign curated bundled fixture ») | Apache-2.0 (racine, aucun fichier propre) | **Oui**, avec attribution | Copie de la licence, NOTICE, mention des modifications (Apache-2.0 §4) |
| `design-systems/cloudflare-kumo` | MIT, origine tierce (@cloudflare/kumo) | Non retenu | Tiers + nom de marque |
| `design-systems/tom-modern` | origine tierce (Tom-Opencart) | Non retenu | Provenance non vérifiée |
| `design-systems/` nommés d’après une marque (apple, airbnb, stripe, tesla, nike, spotify, figma, clay, shadcn, material…) — ≈95 | Apache-2.0 pour le texte, mais ils décrivent l’identité d’une vraie société et citent ses pages | **Non** | Risque marque / imitation d’une organisation réelle |
| `skills/*` sans licence propre (136) | Apache-2.0 | Possible (texte d’agent) | Attribution ; non repris dans DS01 (voir §5) |
| `skills/*` avec licence propre (31 MIT, 2 Apache-2.0 dont `frontend-design` d’Anthropic) | MIT / Apache-2.0 | Possible au cas par cas | Garder le fichier de licence de chaque compétence |
| `design-templates/*` avec licence propre (36 MIT : `html-ppt-*` @lewislulu, `guizang-ppt` @op7418, `html-ppt-zhangzara-*`) | MIT | Possible au cas par cas | Garder la licence et le copyright de l’auteur |
| `design-templates/*` sans licence propre (79) | Apache-2.0 | Possible | Attribution |
| Polices `apps/web/public/fonts/` (`AlbertSans`, `JiduMonoPro-Regular.otf`), polices hachées des `plugins/_official/video-templates/*/fonts/` | non documentée dans le dépôt pour plusieurs | **Non** | Licence de police non prouvée |
| Polices des exemples motion avec `*-OFL.txt` | SIL OFL-1.1 | Possible | Garder le fichier OFL |
| `three.min.js` (exemples) | MIT (SPDX) | Inutile (pas de 3D ici) | — |
| `tools/pack/resources/win/7zip` | BSD/LGPL (7-Zip) | Non (outil de paquetage) | — |
| Code de l’app (`apps/`, `packages/`) | Apache-2.0 | Non retenu | Dépend d’Electron et d’un démon ; voir §5 |

## 4. Ce que Sklubot avait déjà

| Existant | Rôle | Rapport avec Open Design |
| --- | --- | --- |
| [`server/src/artifact-design.ts`](../../server/src/artifact-design.ts) | jetons CSS « Atelier Zero » + `OpenDesign-LICENSE` pour `artifact_create`, mesure de mise en page d’une référence | Utilise déjà un fichier Open Design avec sa licence ; inchangé |
| [`server/src/brandkit.ts`](../../server/src/brandkit.ts) | charte de marque du compte (couleurs vérifiées WCAG, polices, logo, ton) | Devient le système de design « brand » du studio |
| Créations ([`server/src/agent/creations.ts`](../../server/src/agent/creations.ts)) | trajectoire des rendus d’un travail créatif, versions, comparaison | Un design relié à un agent **est** une Création : chaque version enregistrée y devient un rendu PNG |
| Atelier ([`web/src/components/PageWorkshop.tsx`](../../web/src/components/PageWorkshop.tsx)) | pages/artefacts HTML d’un bot, aperçu, versions | Reste l’outil des pages de code ; le Design Studio couvre le dessin |
| Studio vidéo / motion ([`server/src/studiolayers.ts`](../../server/src/studiolayers.ts), `studiomotion.ts`) | calques animés avec images clés pour la vidéo, export MP4 | Le studio Motion du Design Studio fait des animations d’entrée exportées en SVG/HTML ; le MP4 reste au Studio vidéo |
| Moteur WD02 du propriétaire (PR #113, #116, #117, #119, #120, #123) | voir §6 | Étudié, non fusionné |

## 5. Décision

1. **Systèmes de design : repris** (P0 du brief). 50 systèmes **génériques de style** (atelier-zero, default,
   warm-editorial, bento, brutalism, glassmorphism, neumorphism, editorial, luxury, retro, vintage…) sont importés par
   [`scripts/design/import-open-design.mjs`](../../scripts/design/import-open-design.mjs) dans
   `server/templates/design-systems/open-design/` : `catalog.json` (DESIGN.md inchangé + 7 jetons extraits de
   tokens.css), `LICENSE` (Apache-2.0 d’Open Design, inchangée) et `NOTICE` (commit, fichiers repris, modifications).
   Le script refuse un autre commit que celui audité, un système avec sa propre licence et une origine tierce. Chaque
   système porte son attribution dans l’API et dans la bibliothèque du studio ; la licence complète s’ouvre en un clic.
   Aucun système portant le nom d’une marque n’est importé (test `server/test/design-studio.test.ts`).
2. **Compétences, modèles HTML, polices : non repris dans ce lot.** Les modèles du studio sont écrits pour Sklubot
   (`web/src/components/design/designTemplates.ts`) et suivent n’importe quel système de design. Une reprise future
   d’une compétence ou d’un deck MIT se fera fichier par fichier en gardant sa licence propre (matrice §3).
3. **Aperçu et export : réécrits, pas repris.** Ceux d’Open Design dépendent d’Electron (`printToPDF`) et de `pptxgenjs`,
   absents chez nous. Le studio dessine chaque design une seule fois en SVG (`design-svg.ts`, copie identique côté web et
   côté serveur) ; le serveur en tire PNG et PDF avec `sharp` (déjà une dépendance), HTML autonome, et PPTX avec le
   petit écrivain zip maison (`zipwrite.ts`). Chaque fichier est relu et vérifié avant le téléchargement.
4. **Agents : propositions relues.** Un agent (outil `design_propose`) ou l’assistant local gratuit propose une liste
   d’opérations ; le propriétaire voit le diff avant → après et un aperçu, puis accepte (nouvelle version) ou refuse.
5. **Image IA optionnelle.** Le chemin gratuit (import, visuels Higgsfield statiques de la maison, formes, modèles) est
   toujours disponible ; l’image payante affiche son coût estimé et exige une case cochée à chaque appel, avec la même
   réservation de budget que l’outil `image_generate` des bots.

## 6. Éditeur de calques du propriétaire (WD02) : réutilisable ?

Lu sur `origin/feature/wd02-asset-library` (pile #113 → #116 → #117 → #119 → #120 → #123, toutes basées sur `main`,
toutes ouvertes) :

- #113 `prototypes/immersive-web/scene.mjs` : scène de parallaxe à 3 calques SVG fixes (`far`, `mid`, `near`).
- #116 `prototypes/immersive-web/editor/` : éditeur Konva 10.13 + Motion 15 **dans un prototype autonome** (son propre
  `package.json`, `esbuild`, page HTML), limité aux trois assets fixes (`ASSETS`), réglant opacité / ancrage /
  déplacement de parallaxe, historique borné à 50.
- #117/#119 : frise temporelle d’images clés et export web de cette scène ; #120/#123 : traitement d’image `sharp` et
  bibliothèque d’assets temporaire côté serveur (`immersive-assets.ts`, `immersive-library.ts`).

Conclusion : ce n’est pas un canevas de mise en page générique (pas de texte, formes, sélection multiple, redimensionnement,
rotation, alignement), et Konva n’est pas une dépendance de `web/`. Le fusionner aurait ajouté une seconde chaîne de build
et un poids de bundle sans couvrir le besoin. **Rien n’est fusionné ni cherry-pické** ; le Design Studio a son propre
éditeur SVG natif (`web/src/components/design/`), dont l’historique borné et le modèle validé reprennent les mêmes
principes que `model.mjs` de #116. Le moteur de frise de WD02 reste le bon candidat pour un futur export vidéo du studio
Motion une fois ces PR fusionnées.
