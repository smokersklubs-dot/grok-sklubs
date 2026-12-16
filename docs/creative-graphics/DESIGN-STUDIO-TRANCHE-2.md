# Design Studio — deuxième tranche (pages, modèles, charte, historique, effets)

Ce document dit ce qui est fait, comment c'est testé et ce qui ne l'est pas. Les preuves générées sont dans
[proof/](proof/).

## Ce qui existe

| Fonction | Où | Comment elle marche |
|---|---|---|
| **Pages multiples** | `server/src/clientshared/graphicdoc.ts` | La page 1 reste le document lui-même (`width`, `height`, `background`, `layers`), les pages 2 à 30 sont dans `pages[]` : les designs déjà enregistrés s'ouvrent sans migration. Commandes `addPage`, `removePage`, `movePage`, `renamePage` ; chaque commande de calque prend un `page` optionnel. |
| **Redimensionnement avec mise en page adaptée** | `resizeLayers`, commande `resize` | « Adapter » : un seul facteur d'échelle, calques centrés, taille du texte, ombres et flous suivent. « Étirer » : un facteur par axe. « Seulement la page » : l'ancien comportement. |
| **Ombre, flou, polices** | `Layer.shadow`, `blur`, `fontFamily` | 8 polices système (aucun téléchargement, aucun pistage). Le flou est un filtre Konva. Tout est validé par `assertLayer`, côté navigateur et côté serveur. |
| **Animation d'entrée** | `animFrame`, `animLength` | 5 effets (fondu, glissements, zoom, rebond), durée et délai par calque. Fonction pure du temps : l'aperçu, la vidéo et les tests donnent la même chose. |
| **Bibliothèque avec vignettes** | `DesignScreens.tsx`, `GET /api/designs/:id/thumb` | Une vignette JPEG (≤ 120 ko, PNG/JPEG/WebP seulement) est enregistrée avec chaque sauvegarde. Recherche, ouvrir, dupliquer, garder comme modèle, supprimer en deux clics. |
| **Formats et modèles** | `templates.ts`, écran « Formats et modèles » | 4 formats, taille libre, 8 modèles intégrés (textes dans la langue de l'utilisateur) et « Mes modèles » (un design gardé comme modèle, `kind = template`, jamais visible des compagnons). |
| **Charte de marque** | table `graphic_brand`, `GET/PUT /api/designs/brand` | Nom, logo (PNG/JPEG/WebP ≤ 1 Mo), 12 couleurs `#rrggbb`, 4 polices. Les couleurs apparaissent dans l'éditeur, le logo a son outil. Un compagnon lit le nom, les couleurs et les polices (`canvix_brand`) ; **jamais le logo**. |
| **Historique côté serveur** | table `graphic_versions`, `/api/designs/:id/versions`, `/restore` | Une copie par version enregistrée (les 40 dernières), avec l'auteur (vous, un compagnon, une restauration). Restaurer crée une **nouvelle** version : rien n'est perdu. |
| **Exports** | `DesignStudio.tsx`, `pdf.ts` | PNG et JPG à la taille réelle de la page, une page ou toutes, PDF multi-pages écrit sans bibliothèque, WebM de l'animation enregistré depuis le vrai canvas, JSON éditable. |
| **Compagnons** | `design-studio-bot-tools.ts` | `canvix_read` renvoie toutes les pages ; `canvix_edit` accepte les commandes de pages, `resize`, effets et animations, en lot atomique avec le numéro de version lu ; `canvix_brand`. |

## Ce qui est vérifié, et comment

- **Testé hors ligne** : `server/test/graphic-docs-v2.test.ts` (pages, redimensionnement, effets, vignettes, modèles,
  historique et son élagage, charte, compagnons sur les pages, isolation entre comptes) ; `web/scripts/cg01-pages.test.mjs`
  (PDF vérifié jusqu'aux décalages de la table xref, 8 modèles valides, animation) ; `isolation.test.ts` couvre les
  nouvelles routes.
- **Testé en navigateur réel** : `web/scripts/e2e-design-studio2.mjs` (25 contrôles : pages, effets, redimensionnement,
  PNG de chaque page à la taille réelle, PDF 2 pages, vidéo WebM, aperçu de l'animation) et `e2e-design-sync.mjs`
  (54 contrôles avec un vrai serveur et deux comptes : vignettes servies, modèles, charte, historique et restauration,
  compagnon qui ajoute une page animée).
- **Pas validé** : les images de Nano Banana (payant, non lancé) ; le rendu du flou sur de très grandes images ; la
  vidéo WebM est enregistrée à la résolution d'affichage de l'éditeur, pas à celle de la page ; le calque pivoté n'est
  pas recentré pendant l'animation de zoom.

## Limites connues

- Les polices sont limitées à 8 polices système : pas de police importée.
- Un modèle de l'utilisateur copie le design tel quel, y compris ses images.
- L'historique garde 40 versions par design.
