# Ollobu · FIN-14 à FIN-17 · PR #391

Le candidat du 28 décembre 2026 part de `d4130d6f7dbd8f9aca228221d97a01f22cc6d476` sur `codex/ollobu-fin-01-13-20261227`. Le commentaire de recette dans [la PR](https://github.com/smokersklubs-dot/grok-sklubs/pull/391) rattache les contrôles au SHA publié. Les résultats du commentaire 8146300411 concernent uniquement le parent.

## Périmètre et limites

- **FIN-14**. Ollobu apparaît dans l’accueil, les traductions, le manifeste PWA, les écrans et permissions mobiles, les widgets, le menu desktop, les courriels et les notifications. Le test Maestro français exige « Ton serveur Ollobu ». Le contrôle iOS exige aussi le nom visible du bundle. Les protections contre le contrôle de l’application elle-même couvrent les deux marques. Les anciens mots de réveil locaux restent disponibles aux utilisateurs qui les ont activés. Les clés de traduction, identifiants Apple et Android, liens, domaines, chemins de profil, nom technique Electron, exécutables et noms d’archives restent compatibles. Les contenus historiques et médias intégrant l’ancienne marque demandent une revue séparée.
- **FIN-15**. Le contrôleur mobile vérifie le premier plan pendant le démarrage et le consentement au microphone. Les événements retardés de synthèse Android restent propres à la lecture concernée. La fermeture du socket tolère la perte de la connexion. Le profil interne `ios-voice-qualification` est réservé au simulateur. La voix iOS reste désactivée pour le magasin. Aucun changement de fournisseur, d’autorisation ou de facturation.
- **FIN-16**. Les portraits en conversation suivent les pauses et fermetures du canal de visèmes synchronisé à la lecture, y compris dans la barre réduite. Les sous-titres attendent l’horloge Web Audio. Un index de boucles partiel peut être redemandé une fois. Le portrait d’origine sert de repli. Aucun dessin, style, modèle ni fichier média remplacé. Le dépôt contient 64 paires essentielles sur 2 832, 18 paires bonus et 177 paires de portraits. Les 2 768 autres paires exigent une restauration autorisée depuis les archives privées. Le rendu actuel ne démontre ni les neuf poses de bouche distinctes ni une synchronisation phonétique parfaite.
- **FIN-17**. Le workflow iOS utilise le verrou de `mobile/` pour le plugin Apple et sharp. L’installation temporaire sans verrou a reproduit cinq alertes, quatre modérées et une haute. Les résolutions XML et UUID sont limitées à la version visée de `@bacons/xcode`. Une alerte faible distincte du verrou a nécessité la mise à jour de node-forge de 1.4.4 à 1.5.0. Aucun autre paquet précédemment verrouillé ne change de version. Les tests exercent la résolution utilisée par le plugin, les UUID v4, la lecture et l’écriture d’un plist et la conversion WebP vers PNG.

## Preuves locales sur Linux

Les vérifications reposent sur des comptes de test, des données synthétiques et les ressources du dépôt. Les suites ciblées peuvent se recouper.

| Vérification | Résultat observé |
| --- | --- |
| Typage serveur, web, mobile et Electron | Réussi |
| Build Vite, contrôle du bundle, langues, taille, palette et contraste | Réussis |
| Serveur avec runtimes Rapier et Three.js | 282 réussites sur 31 fichiers, aucune omission sur la passe finale |
| Protection du relais | 20 réussites avec les deux marques |
| Electron | 192 tests unitaires réussis après les correctifs post-installation existants |
| Mobile | 259 tests Jest Expo et 53 tests Node réussis, contrôle magasin réussi |
| Expo hors ligne | Projets Android et iOS générés en configuration magasin, noms visibles Ollobu vérifiés. Extension testée séparément sur un projet synthétique |
| Appels | Reconnexion WebSocket sur boucle locale avec PCM et WAV synthétiques, légende et raccrochage. Audio natif et fournisseur simulés |
| Compagnons | 96 contrôles web et 24 serveur réussis. Chromium a décodé 354 WebP fixes et 164 animés. Sur sept états successifs dans les deux résolutions, quatre identités animées et 173 portraits fixes |
| Inventaire | 13 tests Python réussis et inventaire local exécuté sans option de publication |
| Audits npm | Zéro alerte sur les cinq verrous, en mode complet et production, dix rapports |

Les premières passes ont signalé le cache du service worker, les anciennes attentes de libellés, un délai Jest dépassé sous charge et le décalage d’un sous-titre. Le hash de cache et les assertions de marque ont été actualisés. Le décalage a été reproduit en suspendant le contexte audio et corrigé. Les tests ont été rejoués sans relever les délais. Les contrôles natifs Windows nécessitent les deux correctifs locaux prévus par le postinstall Electron.

## Reproduction et retour arrière

Avec Node 22 et les dépendances des verrous respectifs, lancer `npm run typecheck`, `npm run build -w web`, `npm run check:bundle -w web` et les suites du workflow CI. Dans `mobile/`, exécuter `npm ci`, `npm run store:check` et `npm run qa`. Dans `companion/`, exécuter `npm ci`, `npm run typecheck` et `npm test`. Dans les cinq dossiers audités par la CI, comparer `npm audit --package-lock-only --ignore-scripts` avec et sans `--omit=dev`.

La tête de branche et `main` à `87405570` présentent 23 conflits préexistants au contrôle local. Les cinq workflows disposent d’un déclenchement additionnel sur cette seule branche, sans signature de distribution. Les déclencheurs de PR restent inchangés. Un résultat sur la tête isolée ne qualifie pas une fusion. Retirer ce déclenchement après la qualification de la branche. Aucun rapprochement de branches, accès au miroir privé, envoi EAS, achat ni déploiement.

Le retour arrière consiste à révoquer le commit du lot sur cette branche et à réinstaller les dépendances depuis le verrou correspondant. Aucune migration de données. Le retour au parent réintroduirait les alertes d’installation iOS. Le contrôle final exige les résultats GitHub du nouveau SHA, la restauration autorisée des originaux et la recette du micro, de la sortie audio et des interruptions sur téléphones physiques.

## Reprise après les contrôles de f23e7b9f

Sur [le contrôle web](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/52370423747/job/161985826301), 1 124 tests sur 1 125 ont réussi. L’échec empêche la suite serveur complète de démarrer. Node 22 charge directement `playbackMotion.ts` et exige l’extension du module de visèmes. L’échec a été reproduit localement sur la branche avant correction (8/9). L’import explicite et l’option TypeScript adaptée au mode sans émission d’Expo rétablissent le chargement. Le contrôle renforcé couvre l’expiration, un nouvel appel et une publication tardive (10/10). Les tests web ciblés avec Chromium passent (42/42, dont ces dix), ainsi que 259 tests Jest et 53 tests Node sur mobile. Metro a généré les deux bundles Hermes du profil magasin et le bundle iOS du profil vocal interne. Le projet iOS interne généré en local porte le drapeau de prévisualisation vocale. Cette vérification ne compile pas le binaire Apple.

Le [paquet Windows](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/52370423727/job/161990990366) a démarré. L’assertion d’événement a ensuite refusé le push avant ConPTY. Le relais partageait cette condition. Pour ces deux tests, une PR interne reste recevable comme auparavant. Pour un push, le contrôle exige le dépôt et la branche de #391, un événement non forcé et le même SHA dans le dépôt local, l’événement, le runner et la PR ouverte sur GitHub. Un échec du GET public sans jeton interrompt le test. Aucune interaction n’a lieu avant ces contrôles sur le runner Windows hébergé. Les 195 tests unitaires desktop passent localement. Le contrôle de tête a été exercé avec un événement synthétique et la réponse publique réelle. La validation de ConPTY et du relais exige toujours le passage natif sur Windows.

Sur le parent, [Android](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/52370423704) a réussi sur émulateur, y compris « Ton serveur Ollobu » sur la capture française. Le contrôle strict des originaux échoue toujours avec 5 536 fichiers de boucles essentiels absents du dépôt. Les poses de bouche dédiées sont un besoin séparé. La comparaison avec `main` à `d6243009` trouve 26 fichiers en conflit sur le parent comme sur `d4130d6`. Aucun rapprochement de branches. Les résultats du parent ne qualifient pas le correctif.
