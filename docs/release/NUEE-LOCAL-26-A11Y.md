# Tâche 26 — Accessibilité de base : clavier, contrastes, libellés

Base : `origin/main` au commit `63692c8` (16 décembre 2026). Aucun changement de code ni de direction artistique :
seulement des contrôles et des preuves.

## Contrôles exécutés et résultats

| Contrôle | Commande | Résultat |
| --- | --- | --- |
| Contrastes des couleurs du thème (clair et sombre) | `npm run check:contrast -w web` | 142 paires sur 142 passent |
| Libellés des boutons, liens et champs, images sans texte, zones cliquables qui ne sont pas des boutons, identifiants en double, `tabindex` positif ; bases de l'appli installable | `npm run check:a11y -w web` (180 pages de la galerie à 390 px) | « nothing found » |
| Focus visible au clavier (touche Tab, jusqu'à 30 éléments par page, à 1320 px) | `keyboard-focus-audit.mjs` (ce dossier) | 1er passage : 2 886 éléments atteints sur 175 pages, 31 signalés (détail ci-dessous, fichier `keyboard-focus-audit-63692c8.json`). 2e passage : 2 884 éléments, 32 signalés (détail non conservé). L'écart vient du moment où les transitions CSS sont lues |

Note : `check:a11y` s'arrête dans ce conteneur parce que la version de Playwright du dépôt ne trouve pas son navigateur.
Il a été lancé avec une copie locale qui ne change que le chemin de Chromium (`executablePath`) ; les règles sont
celles de `web/scripts/a11y-rules.mjs`, inchangées.

## Les 31 éléments signalés par le test clavier

| Élément | Nombre | Verdict |
| --- | --- | --- |
| Nœuds du graphe de chantier (`g.chantier-node`) | 24 | **Faux positif** : le contour est dessiné sur le rectangle intérieur (`Chantier.css` l. 70) |
| Champs de saisie `.input` | 4 | **Faux positif** : l'anneau de focus apparaît par une transition CSS ; vérifié élément par élément |
| Aperçu des pages publiées (`iframe` de `PagePreview`) | 3 | **Défaut mineur réel**, voir ci-dessous |

**Défaut mineur : l'aperçu d'une page publiée.** Quand on y entre avec Tab, rien ne montre où est le focus. Le cadre
est isolé dans un bac à sable (`sandbox`, adresse `blob:`) : Chromium n'applique alors ni `:focus`, ni
`:focus-visible`, ni `:focus-within`. Une règle CSS a été essayée et n'a eu aucun effet ; elle a été retirée.

Correction possible : un petit écouteur JavaScript dans `web/src/components/PagePreview.tsx`, qui pose une classe sur
`.page-preview-frame` quand `document.activeElement` devient le cadre. Elle n'est pas faite ici, puisque le périmètre
actuel est la stabilisation sans nouvelle fonctionnalité. C'est à décider par le propriétaire.

## Ce qui n'est pas couvert

- Lecteurs d'écran réels (NVDA, VoiceOver, TalkBack) : non testés.
- Contraste du texte posé sur des images ou des dégradés : `check:contrast` ne vérifie que les paires de couleurs du
  thème.
- Pages réelles avec données de production : seule la galerie de développement a été contrôlée, avec des données
  fictives.
- Ordre de tabulation logique et pièges à focus dans les fenêtres modales : non mesurés automatiquement.
