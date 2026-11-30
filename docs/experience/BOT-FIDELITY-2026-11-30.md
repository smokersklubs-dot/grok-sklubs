# Fidélité du personnage existant — 30 novembre 2026

## Direction retenue

Conserver les personnages existants de Sklubot : leurs silhouettes, yeux, familles et couleurs. Cette livraison corrige la conservation de l'identité et la fidélité des réactions ; elle ne remplace pas le personnage par les concepts graphiques proposés auparavant.

Base de travail : `main`, commit `40b4f2a239e7f65e24d207a7832d46fb75bdd7ce`. Le dépôt avait évolué depuis l'audit au commit `cef8af7`. Les corrections ont été réalisées sur une branche dédiée.

## Corrections

### Export et réimportation

Le fichier JSON du bot inclut désormais `character`, normalisé avec le validateur serveur existant. La famille, la couleur personnalisée, les yeux, les accessoires, la bouche, les joues, les réglages de mouvement et de célébration sont conservés après une véritable relecture en base SQLite.

Le format reste en version 1 : `character` est un champ additionnel optionnel. Les anciens exports sans ce champ gardent leur forme/couleur et reçoivent les réglages de personnage par défaut. Les permissions d'un bot importé restent celles du chemin d'import existant.

### Réactions web

- Une demande d'intervention de l'utilisateur conserve l'expression d'attente pendant une célébration.
- L'état d'écoute est disponible dans l'éditeur : les neuf états peuvent être prévisualisés.
- La préférence système de réduction des mouvements est suivie pendant la session, par un abonnement partagé.
- Le changement de préférence nettoie les effets de regard, de clignement, de microgestes et de parole.
- La respiration et la secousse des petits avatars ne sont plus annulées par une règle `transform: none !important`.
- La règle de réduction des mouvements a une priorité effective sur les exceptions euphoriques des petits avatars.
- La transformation temporaire de la bouche est retirée à la fin de la parole.

### Voix web

Dans les appels audio servis par le serveur, un analyseur lit le signal après le gain de sortie. Le personnage suit donc le son effectivement joué, y compris les silences et l'atténuation lorsqu'on l'interrompt. Le niveau est lissé dans le temps, borné, puis partagé avec les avatars qui représentent le bot.

La synthèse vocale propre au navigateur conserve son estimation par événements de parole : elle ne fournit pas de signal audio accessible dans cette intégration. Le changement concerne l'amplitude d'expression ; aucune synchronisation phonème par phonème n'est revendiquée.

Les callbacks de fin d'une ancienne connexion fermée ne peuvent plus effacer l'état vocal global d'un nouvel appel. Les sources et les nœuds d'analyse sont déconnectés lors du nettoyage.

### Mobile natif

- Rendus distincts pour Mascotte, Points et Muse ; la famille enregistrée est utilisée.
- Reprise des vingt silhouettes et des ancrages du visage et des accessoires.
- Six accessoires, joues, ombrage et contour de soutien pour les couleurs extrêmes.
- Reprise des coordonnées des points et des trois contours organiques de Muse.
- Réglages de respiration, flottement, balancement, rebond, immobilité au repos, intensité et clignement.
- Arrêt des animations en arrière-plan et lors de la réduction des mouvements demandée par le système.
- Liaison aux états d'attente, de réflexion, de travail, de parole et d'écoute réellement disponibles dans les stores mobiles.

## Vérifications exécutées

| Contrôle | Résultat |
| --- | --- |
| TypeScript serveur et web | Réussi |
| Compilation web et serveur | Réussie |
| TypeScript mobile | Réussi |
| Tests mobiles | 25 suites, 123 tests réussis, dont 9 nouveaux |
| Tests web ciblés : états, préférences, voix, microphone | 20 réussis |
| Nouveaux tests SQLite export/import | 3 réussis |
| Tests API existants d'inscription et d'export/import sélectionnés | 2 réussis |
| Garde de taille des fichiers | 2 contrôles réussis |
| Contraste des jetons de l'application | 102 paires réussies |
| Absence des galeries de développement dans la compilation de production | Réussie |
| Vérification de whitespace Git | Réussie |

Le build signale un chunk principal volumineux. Cette livraison ne mesure pas les performances générales de l'application et ne traite pas son découpage global.

Commandes principales :

```bash
npm run typecheck
npm run build
npm run check:contrast -w web
npm run check:bundle -w web
node --test scripts/file-size-ratchet.test.mjs
node --experimental-strip-types --no-warnings --test web/scripts/character-behavior.test.mjs web/scripts/bot-activity.test.mjs web/scripts/voice-level.test.mjs web/scripts/voice-plus.test.mjs web/scripts/call-summary.test.mjs web/scripts/micchoice.test.mjs
node --import tsx --test --test-timeout=120000 server/test/botfile-character.test.ts
node --import tsx --test --test-name-pattern='setup|L144: export' --test-timeout=120000 server/test/comfort-wave7.test.ts
```

Depuis `mobile/` : `npm run typecheck`, puis `npm test -- --runInBand`.

## Observations dans le navigateur

La route de développement `?dev=characters` monte le véritable composant `Character` et son éditeur. Elle utilise des réglages de démonstration, sans sauvegarde de profil utilisateur. Son code est exclu de la compilation de production. Un lien permet de l'ouvrir dans un cadre de 390 pixels.

Observations réalisées dans Chrome :

1. Les trois familles s'affichent en clair et en sombre, aux tailles 24, 40, 80 et 144 pixels.
2. Une situation d'attente avec célébration simultanée conserve l'expression d'attente.
3. Les matrices de transformation des petits avatars montrent la respiration et la secousse euphoriques actives.
4. Le bouton Écoute de l'éditeur produit l'expression correspondante.
5. Un signal sonore de contrôle de 12 secondes traverse un vrai graphe Web Audio. Le niveau observé passe notamment par 20 %, 57 %, puis 0 % pendant un silence alors que le scénario de parole est encore actif. L'interface revient au repos à la fin.
6. La page web dans un cadre de 390 pixels n'a pas de débordement horizontal : largeur du document et du contenu mesurées à 373 pixels, hors bordures et barre de défilement.

![Personnages existants, thème clair](captures/bot-fidelity-desktop.jpg)

![Personnages existants, thème sombre](captures/bot-fidelity-desktop-dark.jpg)

![Page web dans un cadre de 390 pixels](captures/bot-fidelity-web-390.jpg)

Ces captures montrent la version web avec des réglages de démonstration. Elles ne sont pas des captures de l'application native mobile ni du compte de l'utilisateur.

## Limites et contrôle restant

- Aucun essai sur téléphone physique ou émulateur natif ; aucune mesure de FPS, de consommation ou de fluidité sur l'appareil de l'utilisateur.
- Le changement de préférence de mouvement réduit est couvert par des tests d'abonnement et une correction de cascade CSS ; il n'a pas été reproduit dans les réglages système du navigateur de cette session.
- L'essai sonore utilise un signal de contrôle, pas un appel réel connecté aux services de transcription et de synthèse.
- Sur mobile, la parole suit l'état réel de lecture mais son amplitude reste illustrative.
- La parité mobile n'est pas complète : grain, effets détaillés d'euphorie, remplacement par une photo et cadrage identique au pixel ne sont pas portés dans cette livraison.
- Aucun événement de joie, de sommeil ou de célébration absent du store mobile n'a été simulé pour faire apparaître une fonction comme disponible.
- La combinaison exacte sélectionnée par l'utilisateur sur son compte n'a pas été consultée.

Avant une mise en production de l'application : valider les checks CI de la proposition, puis observer sur Android/iOS le personnage choisi, les transitions d'état, la préférence de mouvement réduit et un appel réel avec interruption.

## Références d'implémentation

- `server/src/botfile.ts` et `server/test/botfile-character.test.ts`.
- `web/src/components/Character.tsx`, `CharacterEditor.tsx`, `web/src/lib/characterState.ts`, `pointer.ts`, `useReducedMotion.ts`.
- `web/src/lib/audioLevel.ts`, `voiceLevel.ts`, `voice.ts`.
- `mobile/src/components/Character.tsx` et les modules de `mobile/src/components/character/`.
- [Web Audio API — AnalyserNode](https://www.w3.org/TR/webaudio/#AnalyserNode) : analyse du signal et sortie d'analyseur pouvant rester non connectée.
- [React Native — AccessibilityInfo](https://reactnative.dev/docs/accessibilityinfo) et [Animated](https://reactnative.dev/docs/animated).
