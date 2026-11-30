# Balayage ligne par ligne : AUDIT-HALLMARK (Nutlope/hallmark)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de hallmark n'a pas été ouvert : tout vient de `AUDIT-HALLMARK.md` et du code de Sklubot.

**Résumé.** Le tableau de comptes de l'audit annonce 14 PARTIEL et 20 MANQUANT, mais les tableaux en contiennent en réalité **45** (18 PARTIEL, 27 MANQUANT). J'ai relu les 45 une par une. Résultat : **20 FAIT, 19 PARTIEL, 6 MANQUE, 0 ÉCARTÉ**. Dans la liste « À faire » (§ 5), un seul point n'est pas couvert par une ligne : installer l'outil `sloplint` → **ÉCARTÉ** (décision n° 10 du propriétaire). Les 3 écarts du § 4 sont couverts par les lignes D3, D7, D9, D24, T1, T2.

En clair : depuis l'audit, Sklubot contrôle tout seul chaque page publiée (`server/src/pagecheck.ts` : débordement sur téléphone, contraste, titre visible au premier écran, focus clavier, mouvement réduit, `transition: all`, `100vw`, couleurs en dur…), une compétence « Page d'un commerce par métier » reprend l'anatomie par métier, la question unique sur la matière, une feuille de style de base et la relecture à froid, les photos libres de Wikimedia Commons sont créditées automatiquement, et une page refaite signale ce qui a disparu. Ce qui reste : la variété d'une page à l'autre (le « Journal de design » garde les choix de couleurs et polices pour que les pages se ressemblent, mais rien ne retient la forme déjà servie pour en changer), quelques règles qui ne sont que du texte (pas contrôlées par le code), et un banc d'essai pour mesurer la qualité.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| P1 | Toutes les couleurs et polices passent par des variables | Contrôle automatique : plus de 8 couleurs écrites en dur = signalé (`server/src/pagecheck.ts` `staticFindings`, règle `colors`) ; règle écrite dans `page-commerce-par-metier` § 5 et `themes-sans-marque` | Les polices écrites en dur ne sont pas contrôlées ; jusqu'à 8 couleurs en dur passent sans remarque | peu | S |
| P3 | Jamais un seul mot en italique dans un titre droit | Rien (grep « italique », « italic » dans les compétences) | Tout : ni règle écrite, ni contrôle | non | S |
| P11 | Pas de dégradé violet-bleu, de carte dans une carte, d'emoji en icône, de fausse fenêtre de navigateur dessinée | Règles écrites (`metier-du-design` § 3, `page-commerce-par-metier` § 5, `regles-de-mise-en-page`) | « Fausse fenêtre de navigateur dessinée » absente du texte ; aucune de ces quatre règles n'est contrôlée par `pagecheck.ts` (le dossier dit lui-même « no gradients ») | peu | S |
| P12 | Titre, phrase et bouton principal visibles sans défiler à 1280×800 | Contrôle `fold` : signale le `h1` qui finit sous le premier écran (`pagecheck.ts` `PAGE_RULES_JS`) | La phrase d'accroche et le bouton principal ne sont pas contrôlés, seulement le titre | oui | S |
| P15 | « Tampon » en tête du CSS : les choix faits, pour reprendre la page plus tard | Rien (grep « tampon », « stamp ») | Tout | peu | S |
| D4 | Choisir un genre de page (ambiance, moderne, ludique, éditorial) selon les mots de la demande | Choix par les mots entre 2 styles écrits, « Neutre moderne » et « Éditorial chaleureux » (`styles-de-base` § 1) ; « autre chose (ludique…) : écris ta fiche » | Les genres « atmosphérique » et « ludique » ne sont pas écrits | peu | S |
| D5 | Savoir si on fait un composant seul, un écran d'appli ou une page | Guide « artefact » (`server/src/agent/guides.ts` l.14) | Aucune étape qui fixe cette portée avant de construire | non | S |
| D6 | La forme de la page suit la matière fournie (avec photos → on ouvre sur une photo) | La compétence demande la matière (`page-commerce-par-metier` § 1) et propose une structure « Photographique » | Pas de règle « la structure dépend de ce qu'on a reçu » : la structure suit le métier, pas la matière | oui | S |
| D8 | 21 formes de page variées | 9 structures (`page-commerce-par-metier` § 3) + 13 recettes (`modeles-de-pages`) | 12 formes manquent (bento, chiffres d'abord, manifeste, spécimen, portfolio, carte/diagramme…) | peu | S |
| D10 | Une « signature » : la chose dont le visiteur se souviendra, au premier écran | « Une âme : 20 % d'un choix assumé » (`metier-du-design` § 3) | Pas de consigne « une signature, placée au premier écran » | peu | S |
| D12 | Beaucoup de thèmes sans marque | 10 thèmes Hallmark (`themes-sans-marque/files/*.md`) + 10 de `theme-factory` + 2 de `styles-de-base` | 40 thèmes Hallmark non repris ; polices non vérifiées une à une | peu | M |
| D17 | Modèles de contrôles : 8 états, emplacement d'image, fait manquant, formulaire qui n'envoie pas | 5 états (`metier-du-design` § 4) ; blanc visible pour un fait manquant (`.fill` dans `page-commerce-par-metier`) ; emplacement d'image signalé | Rien n'explique au visiteur qu'un formulaire de la page n'envoie rien (le bac à sable les bloque, `pages-soignees` § 2) : le visiteur peut croire avoir réservé | oui | S |
| D18 | Construire le premier écran seul, le contrôler, puis le reste | Titre de section « Construire : le premier écran d'abord » et ses règles (`page-commerce-par-metier` § 4) | Pas d'étape « publier ou regarder le premier écran seul et le faire relire avant le reste » : la relecture n'arrive qu'à la fin (§ 6) | oui | S |
| D24 | Relecture finale à froid par un autre, verdict en un mot, demande de matière finale | Relecture « comme un visiteur » et liste de la matière manquante à la fin (`page-commerce-par-metier` § 6) ; deux relecteurs indépendants lancés avec `helper_start` (`verifier-avant-de-livrer` § 2) ; contrôle automatique au `page_publish` | Dans « Page d'un commerce », c'est le même bot qui relit ; pas de verdict en un mot (refaire / corriger / livrer) | peu | S |
| D27 | Refonte : rien de perdu (liens, champs, titres) | Comparaison avant/après à chaque republication ou `page_edit` : sections, liens, images, textes, fichiers, carte « Ces parties ont disparu » (`server/src/pagekeep.ts`, test `server/test/pages-l157.test.ts`) | Les champs de formulaire (`input`, `select`) et les boutons ne sont pas comparés un à un (un `form` compte seulement comme section) | peu | S |
| D28 | Références à la demande : graphiques, sombre, défilement scénarisé, texture, polices, formulaires | Sombre (`styles-de-base`, `pages-soignees`), graphiques (`pages-soignees` § 3), formulaires (`regles-de-mise-en-page`) | Défilement scénarisé et texture : rien | non | S |
| T1 | Le correcteur de page (≈ 114 règles en 3 niveaux, sortie JSON) | ~13 règles du code (`pagecheck.ts`) + Lighthouse et axe (`server/src/pageaudit.ts`, outil `page_audit`, test `page-audit.test.ts`) | Pas de niveaux (bloquant / à justifier / finition) ni de dérogation écrite ; règles absentes : emoji-icônes, dégradé violet-bleu, carte dans carte, surtitres en capitales, points médians, italique isolé | oui | M |
| T2 | Rendu de la page à 8 largeurs avec mesures | 2 largeurs, 390 et 1280 px, captures renvoyées au bot (`pagecheck.ts` `CHECK_SIZES`) | 6 largeurs, et le mode sombre ne fait pas partie du contrôle automatique (le bot doit le faire lui-même avec `browser_screenshot dark`) | peu | S |
| T3 | Tirage de thèmes, échafaudage, journal, photos | Proposer 2-3 thèmes selon les mots (`themes-sans-marque`), feuille de base (`page-commerce-par-metier` § 4), photos (`server/src/commonsphotos.ts`) | Tirage de structure qui évite le déjà-vu et journal (voir D9, D23) | peu | M |
| T5 | Traiter les photos selon le thème (sépia, sourdine) | ImageMagick et Pillow sur l'ordinateur du bot (`retouche-d-images`) | Aucune consigne qui accorde le traitement des photos au thème de la page | non | S |
| D9 | Ne pas refaire deux fois la même forme de page | Rien pour varier (grep « rotation », « varier ») ; seul `modeles-de-pages` dit « change au moins une section » | Tirage de structure, héros, navigation qui évite ce qui a déjà servi pour ce compte | oui | M |
| D23 | Journal des choix de design par compte | « Journal de design » par compte : couleurs, polices, mise en page, notés par le bot ou le patron, rendus à chaque nouvelle page, avertissement si la page n'utilise aucune couleur du journal (`server/src/designjournal.ts`, Réglages → Pages, test `server/test/pages-l157.test.ts`) | Il sert à garder la même allure, pas à varier : rien n'enregistre page par page la structure, le héros, la navigation ou les photos déjà utilisés (ce dont D9 aurait besoin) | oui | S |
| D25 | Vérification budgétée : une inspection, un lot de corrections, au plus une ronde | `verifier-avant-de-livrer` autorise jusqu'à 3 tours de relecture | Pas de budget de corrections pour une page | peu | S |
| D26 | Mode rapide (« vite », « brouillon », « prototype ») | Rien (seul « pas pour un brouillon interne » dans `verifier-avant-de-livrer`) | Une version courte du déroulé quand le patron veut juste un brouillon | oui | S |
| T11 | Banc d'essai pour mesurer la qualité des pages | Rien | Briefs d'essai (dont « tente des chiffres inventés »), grille de juge, comparaison des modèles | non | L |

## 2. Écarté exprès

| Item | Raison |
|---|---|
| § 5 point 2 : installer `sloplint` sur l'ordinateur du bot | A-FAIRE § 5, décision n° 10 « DÉCIDÉ (25/11/2026) : tout le lot (sauf `sloplint`, qui n'existe pas comme paquet publié) ». Les règles utiles sont dans `pagecheck.ts` ; `puppeteer-core` est dans l'image. |

## 3. Fait

- P2 `transition: all` contrôlé, « jamais animer largeur / hauteur / top / left » écrit → `pagecheck.ts` (règle `transition-all`), `page-commerce-par-metier` § 5, `metier-du-design` § 6
- P4 `overflow-x: clip`, jamais `100vw` → feuille de base de `page-commerce-par-metier` § 4 ; contrôles `100vw` et `overflow` dans `pagecheck.ts`
- P5 grilles `minmax(min(100%,16rem),1fr)`, titres `overflow-wrap` → feuille de base de `page-commerce-par-metier`
- P6 focus visible → `pagecheck.ts` règle `focus`
- P7 mouvement réduit contrôlé ; « contenu visible sans scripts » écrit → `pagecheck.ts` règle `motion`, `regles-de-mise-en-page`, `page-commerce-par-metier` § 5
- P13 ~80 mots par écran, héros = titre + phrase + actions → `page-commerce-par-metier` § 4
- P14 conteneur plafonné et centré → `.wrap{max-width:var(--max)}` dans `page-commerce-par-metier`
- P16 contrôle avant de rendre → `withPageCheck` appelé par `page_publish` et `page_edit` (`server/src/agent/pagetools.ts` l.10), test `server/test/pagecheck.test.ts`
- D1 charte partagée lue en premier → `~/team/charte.md` (`design-de-marque` § 0, outils `team_file_read/write` dans `server/src/agent/tools-teamfolder.ts`)
- D3 une question groupée sur la matière, faits jamais déduits, « ce que j'ai supposé » en une ligne → `page-commerce-par-metier` § 1
- D7 le métier de la page (réserver, venir, acheter…) → `page-commerce-par-metier` § 2
- D11 thèmes proposés selon les mots, choix motivé → `themes-sans-marque` « Comment choisir »
- D14 choix montrés avant de construire → cahier montré puis corrigé (`preciser-une-demande-de-page` § 3), 2-3 idées avant un visuel (`regles-de-mise-en-page`)
- D15 garder l'allure pour les pages suivantes → `fiche-de-charte` « Où ça va »
- D16 feuille de base fournie → `page-commerce-par-metier` § 4
- D19 titre ≤ 7 mots, phrase ≤ 12, 6-9 sections → `page-commerce-par-metier` § 4
- D20 montrer, pas décrire ; photos libres créditées ; emplacements signalés → `server/src/commonsphotos.ts` (outil `photo_search`), `page-commerce-par-metier` § 4
- D21 invariants (un bouton principal, une largeur, un arrondi par niveau) → `page-commerce-par-metier` § 4
- T4 captures du vrai produit → `browser_screenshot` (`server/src/agent/tools-browserplus.ts`, test `server/test/browser-extra.test.ts`)
- T12 photothèque Commons créditée automatiquement en bas de page → `server/src/commonsphotos.ts`, test `server/test/pages-l157.test.ts`

## 4. Doutes

- Beaucoup de lignes « FAIT » sont des **règles écrites dans une compétence** : elles ne marchent que si le bot lit la compétence. Je n'ai pas vérifié qu'elle est proposée d'office quand on demande une page de commerce.
- Les 10 thèmes de `themes-sans-marque` n'ont pas été ouverts un par un (polices, contraste).
- Je n'ai pas lancé le contrôle sur une vraie page : le rendu à 390 / 1280 px dépend d'un navigateur présent (sinon seul le contrôle du code tourne, d'après `pagecheck.test.ts`).
- L'écart de comptes de l'audit (14/20 annoncés, 18/27 dans les tableaux) vient de l'audit lui-même.
