# Audit court : VoltAgent/awesome-design-md comparé à Sklubot

Date : 07/12/2026. Lecture seule. Rien n'a été modifié dans Sklubot (seul ce fichier est ajouté).
Dépôt lu : `VoltAgent/awesome-design-md`, commit `7bbe41f` (06/12/2026, « Link all README collection entries to getdesign.md »). Lus par `gh api` : README, CONTRIBUTING, LICENSE, l'arborescence complète (360 entrées : 134 dossiers de marque, chacun avec un `DESIGN.md` et un petit `README.md` qui renvoie vers getdesign.md), et 3 `DESIGN.md` en entier pour la structure (`claude`, `notion`, `stripe`). Lu aussi : le README de la spécification du format, `google-labs-code/design.md` (commit `db977b3`, Apache-2.0), dont ces fichiers suivent la version « alpha ». Rien n'a été exécuté ; l'outil `npx @google/design.md lint` n'a pas été lancé.

Côté Sklubot : copie `E:\sklubot-audits-20261207` (branche `claude/audits-openworker-dusk-designmd`, depuis `main` 7a35422). Lus : `server/src/brandkit.ts`, `botthemes.ts`, `agent/tools-theme.ts`, `agent/prompt.ts`, `agent/pagetools.ts`, `botcare.ts`, les compétences `fiche-de-charte`, `entretien-de-marque`, `design-de-marque`, `themes-sans-marque`, `regles-de-mise-en-page`, `docs/DESIGN.md`, `docs/ARTEFACTS.md`, `web/src/components/BrandKit.tsx`, `web/scripts/check-contrast.mjs`, et les audits voisins `AUDIT-HALLMARK.md`, `AUDIT-STITCH-SKILLS.md`, `AUDIT-MODERN-WEB-GUIDANCE-SRC.md`, `A-FAIRE.md`.

Fichier du propriétaire `E:\DESIGN.md` (lu, pas modifié) : ce **n'est pas un DESIGN.md SKLUBS**. C'est le modèle générique « Taste Standard » de la compétence `stitch-design-taste` (curseurs Créativité 8 / Densité 4 / Variance 8 / Mouvement 6, palette zinc, accents au choix, polices interdites). Aucune couleur, police ni règle propre à SKLUBS, aucune mention de SKLUBS ou des sachets. Il peut servir de « goût » de départ, pas de charte.

## Comptes

| Statut | Nombre |
|---|---|
| FAIT | 8 |
| PARTIEL | 8 |
| MANQUANT | 4 |
| DIFFÉRENT | 1 |
| NON REPRIS | 2 |
| **Total** | **23** |

Lecture rapide : le dépôt n'est **pas un logiciel**, c'est un **recueil** de 134 fiches Markdown, chacune décrivant le style d'un site de marque connue (Claude, Notion, Stripe, Apple, BMW…) pour qu'un agent de code fasse « une page qui ressemble à ça ». Chaque fiche = un en-tête de **jetons** (couleurs, typographie, arrondis, espacements, **composants** qui renvoient aux jetons comme `{colors.primary}`) + une prose fixe : Aperçu, Couleurs, Typographie, Mise en page, Profondeur, Formes, Composants, À faire / À ne pas faire, Comportement selon l'écran, **Guide d'itération**, **Lacunes connues**. Le recueil lui-même ne se reprend pas (marques de tiers). **Ce qui vaut d'être pris, c'est la forme** : Sklubot a déjà l'idée (la « Charte de marque » des réglages, envoyée à chaque bot, et la fiche `charte.md`), mais en deux endroits qui ne se parlent pas, et la version des réglages est mince (4 couleurs, 2 polices). Les trois gains : (1) **une seule charte au format DESIGN.md**, lue d'office par tout bot qui fait une page ; (2) **la charte SKLUBS elle-même** ; (3) **une charte par client** pour les créations d'emballage, avec son accord.

---

## 1. Licence (et la question des marques)

**Deux licences, pas une.** Le dépôt lui-même est sous **MIT** (© 2026 VoltAgent, `LICENSE`) : README, liste, outils. Mais **une partie des fiches porte sa propre licence** : 50 des 134 `DESIGN.md` (compté le 07/12/2026 sur les 15 premières lignes de chaque fiche) ont dans leur en-tête la ligne `license: "getdesign.md License — https://getdesign.md/license"`, avec un commentaire qui demande de garder les lignes `analyzedBy`, `source` et `license`. Pour ces fiches, c'est cette licence qui compte, pas la MIT du dépôt.

Ce que dit la licence getdesign.md (page lue le 07/12/2026, mise à jour indiquée au 02/12/2026) :
- **autorisé** : usage personnel, interne, commercial et pour des clients, y compris livrer un produit fini construit avec la fiche ;
- **interdit** : redistribuer, revendre ou sous-licencier la fiche (seule, dans une collection, un pack, une place de marché ou un jeu de données) ; la republier publiquement ou la mettre telle quelle dans un dépôt public ; s'en servir pour entraîner ou affiner un modèle ; s'en servir pour un annuaire ou un générateur de DESIGN.md concurrent ; la présenter comme une analyse originale ou comme la charte officielle de la marque ;
- **à garder** : les lignes d'attribution dans toute copie partagée ou publiée ; marques, logos et polices ne sont pas concédés ; les droits s'arrêtent d'eux-mêmes en cas de violation.

Conséquence pour Sklubot : une fiche de ce recueil **ne peut pas** être embarquée dans Sklubot, ni dans son dépôt (public ou partagé), ni dans un catalogue de thèmes proposé aux utilisateurs, ni servir de base à un générateur de DESIGN.md. La spécification du format, `google-labs-code/design.md`, est elle sous **Apache-2.0** (reprise possible avec la mention et le fichier NOTICE, comme pour `fiche-de-charte`) : c'est elle, et non les fiches, qui sert de référence.

Mais la licence MIT couvre le **texte** des fiches, **pas les marques décrites** : couleurs signature, polices sous licence (la fiche Claude le dit elle-même : polices propriétaires, non publiques), logos, noms. Le dépôt en est conscient (la fiche Stripe s'appelle « Stripi-Inspired »). Pour Sklubot, la règle reste celle de `docs/audits/A-FAIRE.md:320` (« Noms, logos, marques » exclus) et de `server/skills-library/fiche-de-charte/SKILL.fr.md:18` (« Ne décris jamais l'allure d'une autre entreprise pour la copier ») : **aucune des 134 fiches n'est reprise**, ni comme thème, ni comme exemple montré à l'utilisateur. On reprend seulement **la structure du format** (sections, jetons, renvois), qui n'appartient à aucune marque. Le site getdesign.md (demandes payantes, « requêtes privées », sponsors) n'est pas utilisé.

---

## 2. Tableau

| n° | Fonction / idée | Statut | Preuve Sklubot (fichier:ligne) | Ce qui manque | Taille |
|---|---|---|---|---|---|
| 1 | **Un seul fichier texte** de charte : jetons exacts en tête + prose qui explique pourquoi | PARTIEL | Deux formes séparées : « Charte de marque » des réglages en base (`server/src/brandkit.ts:5-13`, une ligne par compte `:22`) et la fiche `charte.md` du dossier d'équipe (`server/skills-library/entretien-de-marque/SKILL.fr.md:15,43`, partie « Allure » écrite par `fiche-de-charte/SKILL.fr.md:38`) | Pas de jetons dans `charte.md` (prose seulement) ; pas de prose dans la charte des réglages ; les deux ne sont pas reliées | S |
| 2 | Le fichier est **lu d'office** par l'agent avant toute création visuelle | PARTIEL | La charte des réglages va dans les consignes de chaque bot (`brandkit.ts:57-72`, appelée `agent/prompt.ts:111`) ; `charte.md` n'est lue que si le bot suit « Design de marque » (`design-de-marque/SKILL.fr.md:12`) | `charte.md` jamais injectée d'office : un bot qui fait une page sans la compétence l'ignore (constat déjà fait dans `AUDIT-STITCH-SKILLS.md:90`) | S |
| 3 | **Couleurs par rôle** complètes : fond, surfaces, texte ×3, accent, sur-accent, états, version sombre | PARTIEL | Réglages : 4 couleurs seulement, primaire / accent / fond / texte (`brandkit.ts:13`) ; la fiche demande tous les rôles en prose (`fiche-de-charte/SKILL.fr.md:23-28`) | Surfaces, textes secondaires, états, version sombre absents de la charte des réglages et de `brand.css` | S |
| 4 | **Échelle typographique** nommée (grand titre → petite mention : taille, graisse, interligne, espacement des lettres) | PARTIEL | Réglages : deux noms de police (`brandkit.ts:43-45`) ; fiche : en prose (`fiche-de-charte/SKILL.fr.md:29`) | Pas d'échelle en valeurs réutilisables | S |
| 5 | **Arrondis, espacements, ombres** en jetons | PARTIEL | En prose dans la fiche (`fiche-de-charte/SKILL.fr.md:30-31,33`) ; l'appli elle-même les a (`docs/DESIGN.md:26-28`) | Rien dans la charte des réglages ni dans `brand.css` | S |
| 6 | **Composants** (bouton, carte, champ, badge…) décrits avec **renvois aux jetons** (`{colors.primary}`) et variantes (actif, désactivé) | MANQUANT | La fiche demande « une ligne chacun » en prose (`fiche-de-charte/SKILL.fr.md:32`) | Pas de renvois, donc un changement de couleur ne suit pas dans les composants | S |
| 7 | **À faire / À ne pas faire** de la marque | FAIT | Champ « à ne jamais faire » (`brandkit.ts:69`), « jamais de gabarit générique » (`brandkit.ts:63`) ; « Jamais » des thèmes (`themes-sans-marque/SKILL.fr.md:42-45`) ; « Personnalité (adjectifs et limites) » (`entretien-de-marque/SKILL.fr.md:43`) | — | — |
| 8 | **Comportement selon l'écran** (téléphone / tablette / ordinateur, cibles tactiles) | FAIT | `regles-de-mise-en-page/SKILL.fr.md:3,49-50` (390 px, 44 px, 100dvh) ; « ce qui change en largeur téléphone » (`fiche-de-charte/SKILL.fr.md:33`) ; `docs/DESIGN.md:11` | — | — |
| 9 | **Polices de remplacement** gratuites quand la police de marque est sous licence | FAIT | `fiche-de-charte/SKILL.fr.md:29` ; « police système la plus proche, jamais un autre style » (`brandkit.ts:66`) | — | — |
| 10 | **Style des photos et illustrations** | FAIT | `fiche-de-charte/SKILL.fr.md:34` | — | — |
| 11 | **Guide d'itération** (un composant à la fois, jamais de code couleur en dur) et **Lacunes connues** (ce que la fiche n'a pas pu vérifier) | MANQUANT | — (la règle « jamais en dur » existe ailleurs, voir n° 23) | Une partie « Ce qui n'est pas encore décidé » dans la charte, utile pour qu'un bot n'invente pas ce qui manque (même esprit que « un prix inconnu reste inconnu ») | S |
| 12 | **Contrôle de contraste** de la charte (l'outil de la spécification vérifie chaque paire texte/fond) | PARTIEL | Charte des réglages refusée sous 4,5:1 (`brandkit.ts:41`) ; thèmes proposés vérifiés sur toutes les paires, clair et sombre (`botthemes.ts:6-13`, `agent/tools-theme.ts:16`) ; appli : `web/scripts/check-contrast.mjs:6` | Une seule paire vérifiée pour la charte ; rien pour `charte.md` (le bot « note » le contraste à la main, `fiche-de-charte/SKILL.fr.md:28`) | S |
| 13 | **Comparer deux versions** de la charte (jetons ajoutés, retirés, modifiés) | MANQUANT | La charte des réglages garde seulement la date (`brandkit.ts:48-50`) ; `charte.md` porte « Date et qui l'a validée » (`entretien-de-marque/SKILL.fr.md:43`) | Pas d'historique ni de comparaison ; une erreur de saisie efface l'ancienne charte | S |
| 14 | **Feuille de variables CSS** tirée de la charte pour les pages | FAIT | `brandCss` (`brandkit.ts:76-84`), donnée aux artefacts avec le thème « brand » (`agent/pagetools.ts:119-121`) | Six variables seulement (suit le n° 3) | — |
| 15 | **Planche d'aperçu** de la charte, en clair et en sombre (`preview.html`, `preview-dark.html` cités par CONTRIBUTING) | PARTIEL | Petit aperçu titre / texte / bouton / filet dans les réglages (`web/src/components/BrandKit.tsx:100-104`) | Pas de version sombre ni de composants | S |
| 16 | **Tirer une charte d'un site** (capture, mesures, sources) | FAIT | `fiche-de-charte/SKILL.fr.md:12-16` (son propre site, ses sources lues jamais lancées, une capture) ; mesures `design_reference_layout` (`server/src/agent/tools.ts:152`) | Résultat en prose, pas au format DESIGN.md (voir n° 1, 19) | — |
| 17 | Le produit **décrit sa propre interface** dans un DESIGN.md | FAIT | `docs/DESIGN.md:1-69` (principes, jetons de `web/src/styles/tokens.css`, composants, écriture, accessibilité, vérification) | Prose sans en-tête de jetons ; destiné aux développeurs, pas lu par les bots | — |
| 18 | **Une charte par bot, par espace d'équipe ou par client** | PARTIEL | Une charte par compte (`brandkit.ts:11`) ; documents d'identité par bot, jusqu'à 8 (`server/src/botcare.ts:12-13,22`) ; `charte.md` unique par dossier d'équipe | Pas de chartes multiples nommées (SKLUBS + chaque marque cliente) ni de choix « pour ce projet, utilise la charte de tel client » | M |
| 19 | **Importer / exporter** la charte au format DESIGN.md (pour Claude Code, Codex, Stitch, un graphiste) | MANQUANT | — | Ni import d'un `DESIGN.md` vers la charte des réglages, ni export ; la charte ne quitte pas Sklubot | S |
| 20 | **Thèmes prêts** comme point de départ | DIFFÉRENT | 10 thèmes **sans marque** (`themes-sans-marque/SKILL.fr.md:14-25`, charte d'abord `:29`) ; Atelier Zero (`docs/ARTEFACTS.md:15`) | La source part de marques réelles ; Sklubot reste sans marque, c'est voulu | — |
| 21 | **Recueil de 134 chartes de marques connues** à copier | NON REPRIS | Exclu : `A-FAIRE.md:320`, `fiche-de-charte/SKILL.fr.md:18` ; 50 fiches sous licence getdesign.md qui interdit de les redistribuer ou de les mettre dans un dépôt public (§ 1) | — | — |
| 22 | Service getdesign.md (demander une fiche, requête privée, kit de site payant) | NON REPRIS | — | Service tiers et commercial ; enverrait le site à un tiers | — |
| 23 | Règle **« jamais de code couleur en dur, seulement des jetons »** | FAIT | `docs/DESIGN.md:16` ; `themes-sans-marque/SKILL.fr.md:36` | — | — |

Déjà listé ailleurs, pas recompté ici : « fichier de charte partagé » (`AUDIT-STITCH-SKILLS.md` n° 1, fait en L107 `A-FAIRE.md:213`), « verrouiller le système en design.md » (`AUDIT-HALLMARK.md` D1, D15), curseurs de goût (`AUDIT-STITCH-SKILLS.md` n° 2). Le présent audit ajoute surtout la **forme** du fichier (jetons + renvois + lacunes connues), le **contrôle**, la **comparaison de versions**, l'**import / export** et les **chartes multiples**.

---

## 3. À faire (par utilité pour le propriétaire d'une PME d'emballages)

1. **Écrire la charte SKLUBS** (S, geste du propriétaire guidé par un bot) : avec « Entretien de marque » puis « Fiche de charte » à partir de **son** site et de **ses** sachets, au format DESIGN.md (jetons + prose + « Lacunes connues »). Résultat : chaque page, devis, fiche produit ou visuel fait par un bot porte les couleurs SKLUBS. `E:\DESIGN.md` (modèle générique « Taste Standard ») peut servir de goût de départ, pas de charte : il ne contient rien de SKLUBS.
2. **Une seule charte, lue d'office** (S) : relier `charte.md` et la « Charte de marque » des réglages (l'une remplit l'autre), élargir les jetons (surfaces, textes secondaires, états, version sombre, échelle de titres, arrondis, espacements) et donner tout cela à `brand.css`. Tout bot qui fait une page l'a dans ses consignes, sans dépendre d'une compétence (n° 1 à 5, 14).
3. **Une charte par client** (M) : SKLUBS fabrique des sachets à la marque de ses clients. Pouvoir garder plusieurs chartes nommées (« SKLUBS », « L'as du cbd »…) et dire « pour ce projet, charte du client X ». Règle : seulement une charte fournie ou validée par le client lui-même (sa marque, son accord), jamais tirée du site d'une autre entreprise sans lui (n° 18).
4. **Importer / exporter au format DESIGN.md** (S) : coller un `DESIGN.md` qu'on possède pour remplir la charte, et télécharger la charte en `DESIGN.md` pour l'utiliser dans Claude Code, Codex, ou l'envoyer à un graphiste ou à l'usine (n° 19). Format de la spécification Apache-2.0, sans aucune fiche du recueil.
5. **Contrôle et versions** (S) : vérifier toutes les paires texte/fond de la charte (clair et sombre) comme pour les thèmes proposés ; garder les anciennes versions et montrer ce qui a changé avant d'enregistrer (n° 12, 13).
6. **Compétence « Charte depuis un site que je possède » au format DESIGN.md** (S) : faire écrire à « Fiche de charte » le même plan que la spécification (jetons, composants avec renvois, À faire / À ne pas faire, écrans, Lacunes connues), en gardant sa règle « jamais l'allure d'une autre entreprise » (n° 6, 11, 16).
7. **Planche d'aperçu clair + sombre** de la charte dans les réglages, avec bouton, carte et champ (S, n° 15).
8. **Charte par bot** (S, moins utile pour une PME) : déjà possible en prose dans les documents d'identité d'un bot ; n'ajouter un vrai réglage que si un bot travaille pour une autre marque que celle du compte (couvert par le n° 3).

Limites de cet audit : 3 fiches sur 134 lues en entier (structure identique vérifiée sur les en-têtes) ; site getdesign.md et dépôt de la spécification lus seulement par leur README ; aucun outil lancé ; comportement réel de la charte dans les pages générées non essayé.
