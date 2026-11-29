# Balayage ligne par ligne : AUDIT-STITCH-SKILLS (google-labs-code/stitch-skills)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le dépôt stitch-skills n'a pas été ouvert : tout vient de `AUDIT-STITCH-SKILLS.md` et du code de Sklubot.

**Résumé.** L'audit ne marque pas ses 16 compétences « PARTIEL / MANQUANT » mais « ADAPTER / IDÉE / NON » : je les ai donc toutes relues, plus les 9 mécanismes PARTIEL (4) ou MANQUANT (5). Soit **25 lignes relues** : **12 FAIT, 8 PARTIEL, 1 MANQUE, 4 ÉCARTÉ**. Les 3 écarts du § 4 et les 8 points du § 5 « À faire » sont tous couverts par ces lignes (6 faits, 1 en partie, 1 manquant).

En clair : les cinq grosses adaptations demandées existent comme compétences de la bibliothèque, avec leur licence et leur mention d'origine : « Fiche de charte (design) », « Site en plusieurs passes », « Préciser une demande de page », « Règles de mise en page contre l'air générique » et « Visite guidée vidéo d'un site ». Le contrôle automatique d'une page publiée (deux captures renvoyées au bot) existe aussi dans le code. Ce qui reste de stitch-skills, ce sont des morceaux plus fins : une règle écrite à l'envers (charte et demande mélangées), la copie d'une page **du web** en un seul fichier, les fiches détaillées pour lire la charte dans du code, et la méthode « refaire un site existant ».

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| M12 et À faire n° 7 | Quand une charte existe, ne pas redonner couleurs et polices dans chaque demande de page ou d'image (sinon les deux se contredisent) | « Design de marque » lit `~/team/charte.md` en premier (`server/skills-library/design-de-marque/SKILL.fr.md`, étape 0) | La règle n'est écrite nulle part (grep « ne redonne », « déjà dans la charte » : rien). « Préciser une demande de page » fait même l'inverse : son cahier recopie fond, accent, texte et polices avec leurs codes à chaque page. Rien non plus pour `image_generate` | oui | S |
| Compétence n° 7, M9, À faire n° 6 | Garder une copie d'une page **du web** en un seul fichier HTML (pour archiver, garder un « avant », repartir d'un site existant) | Copie HTML autonome d'une page **publiée par Sklubot** (`server/src/pageextras.ts` `standaloneHtml`, route dans `chatcomfortroutes.ts:161`, test `pages-l157.test.ts`) : c'est un bouton pour toi, pas un outil du bot | Le bot n'a aucun outil pour enregistrer une page ouverte dans son navigateur en un seul fichier (styles en ligne, images incluses). Pas d'options (largeur, thème sombre, hauteur totale, délai) | oui | M |
| M17 | Retirer bandeaux de cookies et barres fixes avant une capture | Le bot sait reconnaître ce qui couvre un bouton (`server/src/screen-elements.ts`, `agent/elements.ts`) | Aucune option « capture propre » : les captures de rapport gardent le bandeau de cookies et les barres collées (grep `cookie banner`, `position: fixed` : rien côté capture) | oui | S |
| Compétence n° 6 | Lire la charte dans le code d'un site existant (React, Vue, Svelte, Angular, CSS simple) | Un paragraphe dans « Fiche de charte » : lire les fichiers sources sans les lancer, thème, variables, quelques composants (`server/skills-library/fiche-de-charte/SKILL.fr.md`) | Les 5 fiches par type de site, le repérage du type par `package.json`, la lecture du réglage Tailwind, le recensement des composants. La compétence n'a aucun fichier joint (`ls` : seulement SKILL, NOTICE, LICENSE) | peu | S |
| Compétence n° 8 | Tables « mot vague → mot précis » et « termes de design » | Une table de 8 lignes dans « Préciser une demande de page » | Les deux tables complètes de la source ne sont pas reprises (pas de fichier joint). La règle de séparation charte / demande manque (voir M12) | peu | S |
| Compétence n° 10 | Refaire un site existant : capturer la page + en tirer la charte, puis reconstruire | « Fiche de charte » sait partir du site du patron ; contrôle « rien de perdu » quand on republie une page Sklubot (`server/src/pagekeep.ts`) | Aucune section « refaire un site existant » dans « Site en plusieurs passes » (l'audit la demandait). Le contrôle « rien de perdu » ne compare pas avec l'ancien site du web | oui | S |
| Compétence n° 12 | Cinq règles pour une petite appli ou un site : vrais liens, logo qui ramène à l'accueil, pas de couleur en dur, mode sombre, données séparées | Vrais liens à la place de « # » (« Site en plusieurs passes » étape 4) ; couleurs en variables, clair et sombre, données dans un fichier `.json` (« Pages soignées ») ; règle « couleurs en dur » du contrôle automatique (`server/src/pagecheck.ts`) | « Le logo ramène à l'accueil » n'est écrit nulle part. Pas de compétence « appli React » (voulu : voir § 2) | peu | S |
| M5 | Garder, pour chaque page, d'où vient sa charte et quand elle a été alignée | Journal de design par compte, daté, redonné au bot à chaque nouvelle page avec alerte « aucune couleur du journal utilisée » (`server/src/designjournal.ts`) ; 20 versions par page | Une page ne note pas quelle version de la charte elle suit ni la date du dernier alignement : après un changement de charte, rien ne dit quelles pages sont en retard | oui | S |
| Compétence n° 5 (réserve) | Un site = des pages qui vont ensemble | La compétence « Site en plusieurs passes » fait tout par méthode : plan coché, menu commun, relais `page-suivante.md` | Dans le code, un site n'existe pas : chaque page reste seule dans Réglages → Pages (pas de groupe « site », pas de menu partagé mis à jour d'un coup : le bot doit refaire `page_edit` sur chaque page). Compté FAIT ci-dessous car l'audit demandait une compétence ; noté ici comme limite | oui | M |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| n° 11 `upload-to-stitch`, M11 (clé lue dans des fichiers de config) | Audit : « service + lecture de clés dans des fichiers de config », contraire au coffre. A-FAIRE § 4 : « Services payants ou tiers » |
| n° 13 `react-native`, n° 15 `shadcn-ui`, M7 (validateur de composants) | Audit : « public non visé », « demande un projet React complet ». A-FAIRE § 4 : « Public développeur ; seule une famille Développeur optionnelle est gardée » |
| n° 14 `react-vite-dashboard` | Audit : « doublon partiel ; Web3 hors sujet ». La liste de contrôle est couverte par « Pages soignées » et `pagecheck.ts` |
| M10 (capture haute définition `=w…`) | Propre au service d'origine |
| Noms « Stitch », « Google » | A-FAIRE § 4 : « Marques : jamais dans un nom de compétence ni dans l'interface ». Vérifié : aucun titre de compétence ne les porte ; ils n'apparaissent que dans NOTICE et la ligne d'origine |

## 3. Fait

- n° 1 `design-md` (À faire n° 1, écart n° 1) → `server/skills-library/fiche-de-charte/` ; écrit `~/team/charte.md` ; lue en premier par `design-de-marque/SKILL.fr.md` (étape 0) ; aussi citée par `modeles-statiques`, `themes-sans-marque`, `entretien-de-marque` ; dossier d'équipe avec versions et verrou : `server/src/agent/tools-teamfolder.ts`, `server/src/teamlock.ts`
- n° 2 `taste-design` (À faire n° 4) → `server/skills-library/regles-de-mise-en-page/` (3 curseurs, `100dvh`, états vide / chargement / erreur, clichés interdits). Compétence à part, pas fusionnée dans `metier-du-design` : même effet
- n° 3 `enhance-prompt` (À faire n° 3, écart n° 3) → `server/skills-library/preciser-une-demande-de-page/`
- n° 4 `site-md` et n° 5 `stitch-loop` (À faire n° 2, écart n° 2) → `server/skills-library/site-en-plusieurs-passes/` (fichier `site.md`, plan coché, une page par passe, relais)
- n° 9 point d'arrêt avant d'enregistrer la charte → `fiche-de-charte` (« Montre-la au patron et demande-lui de la corriger »), `entretien-de-marque` (« définitive qu'après son oui clair »)
- n° 16 `remotion` (À faire n° 5) → `server/skills-library/visite-guidee-video/` ; renvoie vers l'atelier `remotion` de `server/src/videoworkflows.ts:14`
- M2 portes vérifiables → « Site en plusieurs passes » (ligne d'arrivée « chaque ligne du plan cochée », `goal_propose`) ; rapport automatique que le bot doit reprendre (`server/src/pagecheck.ts`)
- M3 et À faire n° 8 capture renvoyée au bot après publication → `server/src/pagecheck.ts` (`withPageCheck`, image à 390 et 1280 px), `server/src/pagecheck-browser.ts`, appelé dans `server/src/agent/pagetools.ts` ; tests `pagecheck.test.ts`, `pagecheck-browser.test.ts`
- M6 relais écrit → `page-suivante.md` dans « Site en plusieurs passes » (étape 7)
- M14 formes décrites en mots → `fiche-de-charte` § 4 (« boutons en forme de pilule »), reprise dans le cahier de « Préciser une demande de page »
- Attribution → chaque dossier a `LICENSE.txt` (Apache-2.0) et `NOTICE` avec le commit `62fdcd6` ; entrées dans `server/skills-library/catalog.json` (l. 95-125) ; liste vérifiée par `server/test/skills-library.test.ts:96`

## 4. Pour renforcer encore le projet avec stitch-skills (demande du propriétaire)

Dans l'ordre de ce qui te sert le plus :

1. **Corriger la règle charte / demande** (S) : une phrase dans « Design de marque », « Préciser une demande de page » et la description de `image_generate` : « si `charte.md` existe, écris seulement "suivre la charte", ne recopie pas les codes ».
2. **Outil du bot « garder une copie de la page »** (M) : réutiliser `standaloneHtml` pour une page ouverte dans le navigateur du bot, avec l'option « sans bandeau de cookies ni barre fixe » (M17). Sert aussi aux rapports et à « refaire mon site ».
3. **Section « Refaire un site existant »** dans « Site en plusieurs passes » (S) : copie de l'ancien site, charte tirée de lui, liste de ce qui doit être gardé.
4. **Un vrai « site » dans le code** (M) : regrouper les pages d'un site dans Réglages → Pages et partager le menu, pour ne plus modifier chaque page à la main.
5. **Charte datée** (S) : une ligne « version et date » en tête de `charte.md`, notée dans chaque page publiée, et une alerte « cette page suit une ancienne charte ».
6. **Fiches jointes** (S) : les tables complètes de mots et les 5 fiches « lire la charte dans le code » comme fichiers de la compétence (Apache-2.0, avec mention).

## 5. Doutes

- Les compétences sont des textes : j'ai vérifié qu'elles existent, qu'elles sont au catalogue et que leur contenu couvre la ligne. Je n'ai pas vu un bot les suivre en vrai.
- « Site en plusieurs passes » demande de vérifier chaque page dans le navigateur du bot, mais « Pages soignées » dit qu'une page privée ne s'y ouvre pas. Le contrôle automatique renvoie bien deux captures ; le parcours du menu d'une page à l'autre, lui, n'est sans doute pas faisable tant que le site est privé.
- « Fiche de charte » dit d'écrire `~/team/charte.md` sans nommer l'outil `team_file_write` ; si le dossier d'équipe est éteint dans le compte, la fiche part dans la bibliothèque du bot et les autres bots ne la voient pas.
- L'origine du style de `taste-design` (point de vigilance de l'audit) n'est pas mentionnée dans le NOTICE de `regles-de-mise-en-page` au-delà de stitch-skills.
- Recouvrement entre « Visite guidée vidéo » et l'atelier `shotcraft` : non comparé texte à texte (comme dans l'audit).
