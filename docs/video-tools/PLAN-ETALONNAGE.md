# Plan : étalonnage du Studio Vidéo

État : **phases 0 et 1 faites et testées** (voir « Résultats mesurés »), phases 2 à 4 à faire. Il couvre les 13 outils manquants de la famille « Étalonnage professionnel » du [registre](VIDEO-TOOLS-MASTER.json). Le périmètre de [CLAUDE.md](../../CLAUDE.md) est la stabilisation : ce chantier est une nouvelle fonctionnalité, voulue par le propriétaire, à lancer sur son feu vert (phase 0 comprise).

## Ce qui existe

- Quatre « looks » de film (`neutral`, `warm`, `cine`, `soft-bw`) : `applyLook` dans `web/src/lib/studioPresets.ts`, dessinés par modes de fusion du canvas. Qualifiés.
- Des effets pseudo-colorimétriques (duotone, poster, mono, vignette) : `server/src/studioeffects.ts`, dessin dans `web/src/lib/studioEffects.ts`. Posables sur le film, un calque image ou un **calque d'ajustement** (qui modifie tout ce qui est dessous).
- Le même code de dessin sert à l'aperçu et à l'export (Chromium + FFmpeg) : un étalonnage écrit une fois est identique aux deux endroits.
- Le bot a déjà `effect_add`, `effect_set`, `effect_remove` et `film {set:{look}}`.

## Décision d'architecture

**Un type d'effet `grade`, pas un deuxième moteur.** Il hérite gratuitement des trois portées (film, calque, calque d'ajustement), de l'ordre, de l'annulation, de la validation serveur et des opérations bot. Seul changement de format : un objet optionnel `grade` dans l'effet, validé par une fonction pure sans import (comme les autres modules partagés).

Paramètres de `grade` (tous optionnels, neutre = absent) : `exposure`, `contrast`, `saturation`, `vibrance`, `temperature`, `tint`, `highlights`, `shadows`, `whites`, `blacks`, `curves {master,r,g,b}` (points), `hsl` (8 teintes × décalage teinte/saturation/luminosité), `wheels {lift,gamma,gain}` (RVB + luminance), `lut {path, amount}`.

**Calcul : une fonction pure `gradePixel` sur ImageData** (CPU), identique en aperçu et export. Raison : `ctx.filter` ne couvre ni courbes ni LUT et n'est pas fiable sur Safari iOS. Pour tenir 30 i/s en 1080×1920 : table de correspondance 1D précalculée pour exposition, contraste, courbes, blancs/noirs ; matrice 3×3 pour température, teinte, saturation ; LUT 3D 33³ à interpolation trilinéaire pour roues, HSL et LUT importée. Une seule passe par image, sautée si le grade est neutre. À mesurer avant de promettre : coût par image en aperçu sur téléphone (repli : aperçu à demi-résolution, export plein).

## Phases

| Phase | Contenu | Outils du registre | Preuve visée |
| --- | --- | --- | --- |
| 0 | Format `grade` + validation serveur + `gradePixel` (réglages de base) + opération bot | exposition/contraste, luminosité/saturation, température/teinte, hautes lumières/ombres, blancs/noirs | Tests purs sur des pixels connus (neutre = identité octet pour octet) ; export réel FFmpeg comparé à l'aperçu (écart max mesuré) ; test bot `effect_add` grade |
| 1 | Interface mobile : feuille « Ajuster » (curseurs, réinitialiser, avant/après par appui long), calque d'ajustement en un geste | idem, côté UI | Test Chromium iPhone 13 ; curseurs ≥ 44 px ; undo/redo |
| 2 | Courbes RGB, HSL, roues lift/gamma/gain | courbes, HSL, roues | Tests de LUT 3D (identité, inversion) ; rendu de référence conservé |
| 3 | Import de LUT `.cube` (analyseur écrit ici, sans dépendance) avec dosage | LUT | Fichier `.cube` fictif ; refus des fichiers invalides ; limites de taille |
| 4 | Histogramme et waveform (calculés sur l'image courante) ; vectorscope et correspondance entre plans | histogramme, waveform, vectorscope, shot-match | Mesures sur images synthétiques ; correspondance : test sur deux plans de teinte connue |

Chaque phase met à jour le registre (état, tests, commande bot) et ne passe un outil en « qualifié » qu'avec ses preuves, selon le vocabulaire de CLAUDE.md.

## Règles à respecter

- Aucune dépendance nouvelle, aucun service payant : tout est du calcul local.
- Les LUT importées sont des fichiers de l'utilisateur ; aucune LUT de marque tierce n'est embarquée. Les looks fournis restent ceux de SKLUBOT.
- Les looks existants ne changent pas d'aspect (un projet ancien se relit à l'identique, test de non-régression déjà en place dans `studio-motion`).
- Chaque réglage est appelable par le bot : `effect_add {target, effect:"grade", grade:{…}}` et `effect_set` ; aucun bouton sans commande.
- Les écarts aperçu/export sont mesurés et publiés, pas supposés nuls.

## Risques et inconnues

- **Performance mobile** de la passe CPU : inconnue tant que la phase 0 n'est pas mesurée.
- **Fidélité de l'espace colorimétrique** : tout est en sRVB 8 bits ; pas de HDR ni de gestion d'espaces larges. À écrire noir sur blanc dans l'interface et la doc.
- **Cohérence export** : la chaîne d'export (Chromium puis FFmpeg) peut convertir les couleurs ; la comparaison aperçu/export de la phase 0 tranche.
- Appareil réel iOS/Android toujours non testé.

## Estimation

Phase 0 : un chantier court, bloquant pour les suivantes. Phases 1 à 4 : indépendantes entre elles après la 0 ; ordre proposé ci-dessus (valeur utilisateur décroissante).

## Résultats mesurés (13 décembre 2026)

- Effet `grade` : neuf curseurs de -1 à 1 (exposition, contraste, saturation, température, teinte, hautes lumières, ombres, blancs, noirs). Le bot les règle par `effect_add` et `effect_set {grade}` (fusion, 0 remet un curseur à neutre). Un projet sans `grade` se relit à l'identique.
- Calcul : tables de 256 entrées, une passe par image. Mesure en Node sur ce conteneur, avec d'autres processus actifs : environ 11 ms par image en 540×960 et 37 ms en 1080×1920. Le budget d'une image à 30 i/s est de 33 ms ; **la performance sur téléphone reste non mesurée.** Les masques d'ombres et de hautes lumières sont calculés sur la luminance de l'image source, avant exposition.
- Aperçu : test Chromium (iPhone 13 émulé), le curseur d'exposition éclaircit le canevas et le brouillon enregistré contient la valeur.
- Export réel (Chromium + FFmpeg) : la fonction de grade appliquée à l'export non gradué prédit l'export gradué avec un écart moyen de 2,85/255 (biais signé R, G, B : 1,7, 1,1, 1,0) sur la partie haute de l'image ; le grade déplace l'image de 8,8/255 en moyenne. L'écart restant n'est pas décomposé (compression, sous-échantillonnage des couleurs et double passage). Les sous-titres, la barre de progression et l'étiquette IA sont dessinés après les effets du film : le grade ne les colore pas.
- Non fait : courbes, HSL, roues, LUT, scopes (phases 2 à 4), appareil réel, HDR.

## Décision attendue du propriétaire

Poursuivre avec les phases 2 et 3 (courbes, HSL, roues, LUT) ?
