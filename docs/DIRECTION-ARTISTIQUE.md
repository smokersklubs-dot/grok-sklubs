# Direction artistique des personnages Sklubot

*Proposition du 14 novembre 2026, à valider avant production.*

> **7 décembre 2026 :** la collection officielle est désormais celle des **compagnons en peluche** (18 formes, vraies couleurs) : voir [COMPAGNONS.md](COMPAGNONS.md). Les personnages dessinés ci-dessous restent proposés comme types « classiques ».

## Ce que font les grandes marques en ce moment

1. **Le retour de la mascotte.** Les marques remettent un personnage au centre, souvent à la place du logo seul : c'est le « visage » du produit.
2. **Formes simples, peu de traits.** Silhouettes franches, deux ou trois couleurs, visage réduit à l'essentiel — souvent juste deux yeux. Le modèle cité partout : un rond, deux yeux, une antenne.
3. **« Plushcore » : le jouet doux en 3D.** Rendus mats, ronds, comme de la peluche, de la pâte à modeler ou du vinyle doux, en réaction aux visuels trop lisses « faits par IA ».
4. **Chaleur et jeu.** On quitte le look clinique des années 2010 pour du chaleureux, presque enfantin.
5. **Un personnage = un système.** Le même personnage doit marcher dans l'app, en marketing, en stickers, au support, avec des états (écoute, réfléchit, parle, content).
6. **Le mouvement compte plus que le dessin.** Les assistants IA animent surtout les yeux (regard, clignement, suivi du curseur) et la bouche synchronisée sur la voix, avec des couches séparées : corps, yeux, sourcils, bouche.

## La direction proposée : « un personnage, deux rendus »

| | Dans l'application | En image et en GIF |
|---|---|---|
| **Rendu** | Vecteur plat animé en direct | 3D douce « peluche / vinyle mat » |
| **Sert à** | Barre latérale, discussion, appel vocal, réglages | Page d'accueil, présentation de l'équipe, réseaux, stickers, autocollants |
| **Fabriqué avec** | SVG + animations (fait par l'app) | **Codex** (génération d'images) ; GIF animés capturés depuis l'app |
| **Bouge** | Oui : yeux qui suivent, clignent, états en temps réel | GIF en boucle par état (salut, réfléchit, travaille, content, dort) |

Les deux rendus partagent **la même silhouette, la même couleur, les mêmes yeux, le même accessoire**. Un bot reste reconnaissable partout.

## La grammaire du personnage

- **Corps** : nos 12 formes (rond, squircle, hexagone, losange, bouclier, goutte, arche, étoile, trèfle, gélule, triangle, octogone), adoucies — angles arrondis, légère « chair ».
- **Couleur** : nos 11 teintes, une seule par bot, avec un reflet clair sur le dessus. Pas de dégradés criards.
- **Yeux** (l'âme du personnage) : rond, ovale, grand, point, endormi, visière. Grands, bas sur le visage, beaucoup d'espace au-dessus : c'est ce qui rend « mignon » sans infantiliser.
- **Bouche** : optionnelle, une simple courbe qui change avec l'état.
- **Joues** : optionnelles, deux taches rosées très douces.
- **Accessoires** : antenne, pousse, nœud, casque-micro, casquette, auréole. Un seul à la fois.
- **Pas de** : bras et jambes détaillés, texte, logos, contours noirs épais, style « emoji » générique, rendu plastique brillant.

## Le mouvement (l'essentiel)

| État du bot | Ce que fait le personnage |
|---|---|
| Au repos | Respire doucement, cligne des yeux, suit le curseur du regard |
| Réfléchit | Regarde en haut sur le côté, tête inclinée, trois points qui tournent |
| Travaille | Petits rebonds rapides, regard concentré vers le bas |
| Attend ta réponse | Se balance lentement, petite bulle « ? » |
| Parle (appel vocal) | Se compresse et s'étire au rythme de la voix, bouche qui bouge |
| Écoute | Se penche en avant, yeux grands ouverts |
| Content (réponse finie) | Petit saut, sourire plissé |
| Dort (ordinateur en veille) | Yeux fermés, respiration lente, « z » qui flottent |

Réglable par bot : type de mouvement au repos, intensité, suivi du curseur, clignement. Si l'appareil demande moins d'animations, tout s'arrête sauf les expressions.

## Pour les images Codex (3D)

Gabarit de consigne (en anglais pour Codex) :

> Soft 3D character, matte plush vinyl toy look, {shape} body in {colour}, large friendly {eye style} eyes placed low on the face, {accessory}, tiny subtle smile, soft studio lighting from top left, gentle contact shadow, light warm-grey seamless background, centred, front three-quarter view, no text, no logo, no arms or legs.

Formats : 1:1 (portrait de bot), 16:9 (l'équipe réunie), fond uni ou transparent.

## Sources

- [The return of the brand mascot — Envato](https://elements.envato.com/learn/the-return-of-the-brand-mascot-and-how-to-create-your-own)
- [3D Design Trends 2026 — Envato](https://elements.envato.com/learn/3d-design-trends)
- [10 Logo Design Trends for 2026 — Vistaprint](https://www.vistaprint.com/hub/logo-design-trends)
- [10 Logo Design Trends 2026 — Zeka Design](https://www.zekagraphic.com/10-logo-design-trends-2026/)
- [6 Brand Mascot Design Trends for 2026 — SVG App](https://svgapp.ai/blog/mascot-design-trends-2026/)
- [Best Brand Mascots 2026 — Ziggle](https://ziggle.art/best-brand-mascots)
- [Rive Animation for App Development in 2026](https://uianimation.medium.com/rive-animation-for-app-development-in-2026-the-complete-developers-guide-8da6cf80ed34)

## Production avec Codex (commande vérifiée le 14 novembre 2026)

Codex 0.169.0 connecté à un abonnement ChatGPT (`codex login --device-auth`), fonction `image_generation` active :

```bash
codex exec --json --skip-git-repo-check --sandbox workspace-write - < prompt.txt
```

`prompt.txt` commence par « Use your image generation tool to create ONE image and save it in the current folder as <nom>.png », suivi de la description. Codex enregistre l'image dans le dossier courant. Premier essai : `characters/juno_3d.jpg` (Juno, rond indigo, yeux ronds, antenne, joues).
