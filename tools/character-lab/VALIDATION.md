# Qualification — NOVA MASTER / passe artistique V6.1

## État de référence

Branche : feat/living-character-3d-lab, PR #84 en brouillon. Base de cette passe : 9a70b160d30cd65d9ada9c3580a49440f786f09a.

Sur cette base, les workflows ciblés Character Lab 47927469005 et Live Companion 47927469058 sont réussis. La CI générale 47927469620 a réussi les jobs serveur et mobile ; son job navigateur était encore en cours à la dernière lecture. Ces résultats ne valent pas automatiquement pour une révision ultérieure.

## Vérification locale de la passe artistique

Environnement : Node 24.22.3, Chromium 158.0.8127.0 avec WebGL2/SwiftShader, Blender 4.3.2. Les dépendances ont été installées depuis les lockfiles, sans les modifier.

| Contrôle | Résultat exécuté |
| --- | --- |
| Tests Node du laboratoire | 23 réussis, dont concordance du MASTER Blender et du preset NOVA |
| Build Vite du laboratoire | Réussi |
| Scénarios Chromium du laboratoire | 5 réussis ; scénario artistique réexécuté après les corrections de cadrage et mouvement réduit |
| Scénarios Chromium du vrai ChatView en galerie | 5 réussis, dont import/persistance, repli WebGL, audio mesuré et NOVA clair/sombre/mobile |
| TypeScript et build web | Réussis |
| Contrôle du bundle de production | Réussi ; galerie absente et renderer chargé séparément |
| Contrôles de langues | 19 tests réussis |
| Adaptateur live, profils et cibles tactiles | 13 tests réussis |
| Export Blender puis réimport GLB | Réussis ; 3 maillages et 4 morphs du corps |
| Parité de sculpture navigateur/Blender | 2 880 points sur les 12 formes, écart nul à la précision des vecteurs testés |
| Parité des ancrages d’yeux | 24 ancrages, écart maximal de position 4,29 × 10⁻⁷ unité |
| Conservation des bornes après réimport GLB | Écart maximal 2,98 × 10⁻⁸ unité |

Les images de réception montrent le canvas réellement rendu. Le script scripts/capture-master.mjs produit huit vues et une courte capture vidéo du moteur. La vidéo est calculée sur rendu logiciel et ne constitue pas un benchmark d’appareil réel.

## Limites de cette qualification

- Les événements de chat et l’oscillateur du test Web Audio sont des données de test ; aucun appel utilisateur authentifié ni mission réelle de modèle n’est revendiqué.
- Le viewport mobile est émulé dans Chromium. Pas de test sur Samsung/iPhone physique, de validation Safari ou de mesure de performance GPU longue durée.
- Le GLB qualifie la pose de repos et la présence de quatre morphs du corps. Le rig des yeux pendant ces morphs et la parité complète des shaders restent à réaliser.
- Aucun travail de cette passe n’intègre le moteur dans l’application Android native. Aucun déploiement ni fusion de main.
- La réception artistique de NOVA reste une décision visuelle du produit ; les tests verts ne prouvent pas une qualité commerciale finale.

## Reproduire

```bash
npm ci
npm run typecheck -w web
npm run build -w web
npm run check:bundle -w web
npm run check:i18n
node --test web/scripts/companion-live.test.mjs web/scripts/touch-targets.test.mjs
npm --prefix tools/character-lab ci --workspaces=false
cd tools/character-lab
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npx playwright test -c playwright.live.config.mjs
node scripts/capture-master.mjs ./artifacts/master
```

Si Chromium est déjà installé, les deux configurations et le script de capture acceptent PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH. Aucun chemin propre à la machine de qualification n’est imposé dans le dépôt. Consulter les résultats Actions de la révision courante avant toute fusion.
