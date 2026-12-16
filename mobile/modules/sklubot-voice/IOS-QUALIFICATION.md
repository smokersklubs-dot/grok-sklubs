# Voix iPhone — candidat de qualification

État : **code ajouté, gate fermé par défaut, pas de qualification physique**. Ce lot ne certifie ni la compilation Swift, ni la qualité sonore, ni une disponibilité App Store. Le pipeline Android existant est conservé. Base inspectée : `e4154ea1b929b0c70fe3bfbd1fa6b17736a10d28` ; le main suivant `d667c6d3ec9a76ee8ed34ea277aa65b08ca2fb15` ne modifie pas ces fichiers voix.

## Chemin raccordé

Le bouton d’appel existant utilise `src/voice/call.ts`. Pour iOS, sa disponibilité exige le module Expo **et** sa constante native `iosPreviewEnabled=true` **et** la fonction native de permission. `startCall` demande ensuite le microphone, consulte le mode voix du bot, puis réutilise `ServerCall`, son WebSocket authentifié et les autorisations du serveur. Aucun moteur de conversation, fournisseur, stockage de transcript ou écran parallèle n’est créé.

Le module Apple s’enregistre dans `expo-module.config.json` et compile via `ios/SklubotVoice.podspec`. La clé native `SKLUBOTVoicePreview` est toujours écrite dans l’Info.plist : `false` par défaut, `true` uniquement avec `SKLUBOT_IOS_VOICE_PREVIEW=1`. Cette valeur explicite révoque une ancienne prévisualisation pendant un prebuild incrémental. Le variant `store` refuse explicitement ce flag. La garde native de `begin` vérifie également l’Info.plist ; un changement JavaScript seul ne l’active pas.

Comportements codés :

- Permission microphone via `AVAudioApplication` à partir d’iOS 17, avec compatibilité `AVAudioSession` pour iOS 16.4. Un refus renvoie vers les réglages existants.
- `AVAudioSession.playAndRecord`, mode `voiceChat`, traitement vocal Apple activé, même `AVAudioEngine` pour entrée et sortie ; une erreur de traitement vocal fait échouer la capture.
- Capture convertie en **PCM signé 16 bits, little-endian, mono 16 000 Hz**, événements de **320 échantillons / 640 octets**, avec niveau RMS. Le format physique du microphone n’est pas supposé être 16 kHz.
- WAV autonomes PCM16, mono ou stéréo, 8 à 48 kHz ; conversion vers la sortie mono 48 kHz. Les convertisseurs conservent leur état entre morceaux du même format. Chaque morceau du streaming serveur possède son propre identifiant.
- Lecture ordonnée avec `AVAudioPlayerNode`; `onPlayed(id)` utilise `.dataPlayedBack`, qui inclut la latence de sortie de l’appareil. Un fichier invalide produit une erreur ; il n’est pas présenté comme entendu.
- Arrêt, interruption et suspension incrémentent les générations ; les callbacks de capture/lecture déjà en attente sont ignorés. La file de lecture est bornée à 20 secondes et 128 buffers, en complément de la fenêtre plus courte du serveur.
- Une perte de focus coupe la réponse, envoie également l’interruption au serveur et met l’appel en sourdine. Le retour du focus ne réactive pas la transmission du microphone sans action de l’utilisateur.
- Haut-parleur explicite ; sinon iOS choisit l’écouteur ou le casque raccordé. Changement de route, interruption système et réinitialisation des services audio reconstruisent le graphe si nécessaire.
- Passage de l’application en arrière-plan : fin de l’appel. **Le fonctionnement écran verrouillé n’est pas livré sur iPhone par ce candidat.**
- iOS utilise uniquement le pipeline serveur déjà configuré. Sans ce pipeline, le parcours affiche l’indisponibilité ; pas de recours silencieux à la reconnaissance Apple, ni de service payant supplémentaire.
- Le bouton indépendant « Écouter une réponse » reste réservé à Android. L’autolinking du nouveau module Apple ne l’active pas : son cycle de lecture sans appel n’est pas encore qualifié sur iOS.

Les annulations durant la demande de permission ou la lecture du statut serveur sont identifiées par tentative, y compris si l’utilisateur rappelle le même bot. Les morceaux `text: ""` du streaming conservent le sous-titre précédent.

## Vérification reproductible

Depuis `mobile/`, exécuter les tests JavaScript et le typage :

```sh
npm ci
npm run typecheck
npm test -- --runInBand __tests__/voice.test.ts __tests__/voice-call.test.ts __tests__/voice-config.test.ts
```

Les tests couvrent notamment les sous-titres du streaming, les acquittements après lecture, l’arrêt avec callback tardif, le gate iOS, les permissions refusées, les demandes concurrentes du même bot, l’absence du service serveur et la perte/reprise du focus. Ils ne simulent pas la qualité du microphone, l’annulation d’écho ou le comportement Bluetooth réel.

Sur un Mac avec Swift, vérifier le parseur WAV natif :

```sh
node scripts/test-voice-ios-codec.mjs
```

Le script échoue si `swiftc` manque. Il compile le code Swift réellement utilisé, puis vérifie WAV PCM16, chunk de 200 ms, stéréo, métadonnées impaires, troncatures, formats interdits et bornes de taille/durée. Il n’effectue aucune requête ni capture audio. La compilation de l’app entière reste nécessaire : ce test isolé ne compile pas les API AVFoundation/Expo.

La CI `.github/workflows/ios.yml` recompile le module dans le build simulateur courant, avec le gate voix fermé. Pour préparer un build interne permettant la recette, dans une copie de travail dédiée :

```sh
SKLUBOT_VARIANT=complet SKLUBOT_IOS_VOICE_PREVIEW=1 npx expo prebuild -p ios --clean --no-install
pod install --project-directory=ios
```

Exécuter ensuite le build Xcode existant avec le schéma effectivement généré, puis installer sur un iPhone de recette. Ne pas confondre compilation simulateur et validation physique. Le flag de prévisualisation exige une nouvelle génération native ; aucune API payante, souscription, publication ou mise en production n’est incluse dans ces commandes. Les certificats, appareils, builds signés et autorisations de publication restent dans le parcours opérateur existant.

## Recette physique avant ouverture du gate commercial

Conserver pour chaque scénario : commit, modèle d’iPhone, version iOS, réseau, sortie audio, fournisseurs configurés et résultat observé. Utiliser uniquement des phrases de test autorisées ; ne pas journaliser de conversations privées.

| Scénario | Résultat requis |
| --- | --- |
| Installation propre, premier appel, microphone autorisé | L’appel existant ouvre son pipeline serveur, le compteur audio avance et les réponses sont audibles. |
| Microphone refusé puis appel relancé | Erreur claire et ouverture des réglages ; aucun début de capture. |
| Annulation avant fin de permission ; deux appels rapides au même bot | Seule la tentative active peut lancer le graphe. |
| WAV 200 ms successifs pendant une réponse française | Lecture dans l’ordre sans trous audibles, sous-titre unique, `played` au terme réel de chaque morceau. |
| Interruption pendant la phrase et pendant l’arrivée d’un morceau | Aucun morceau ancien entendu après la coupure ; aucune reprise tardive due à un callback. |
| Haut-parleur, écouteur, casque filaire, Bluetooth HFP | Voix intelligible, route attendue, absence de boucle acoustique ; noter le débit effectif Bluetooth. |
| Appel téléphonique ou alerte système prenant l’audio | Bot coupé ; microphone en sourdine après retour ; reprise explicite possible. |
| Débranchement du casque pendant une réponse | Réponse interrompue ; aucune reprise inattendue dans le haut-parleur. |
| Arrière-plan / verrouillage | L’appel se ferme et le microphone s’arrête ; aucune promesse de continuité arrière-plan. |
| Réseau coupé puis rétabli, raccrocher pendant reconnexion | Comportement existant de reconnexion ; aucun audio après raccrochage. |
| Service voix absent, accès refusé ou session expirée | Erreur existante, aucun fournisseur de secours non autorisé. |
| Conversation française de plusieurs minutes | Mesurer premier son, délai fin de parole → premier son, interruptions, erreurs de transcription/prononciation, stabilité et consommation. |

Les objectifs de latence et le choix final des voix doivent être évalués avec la même conversation française et les mêmes appareils que le parcours Web. L’activation commerciale reste fermée jusqu’à une compilation réelle, des preuves physiques et la réception du parcours. Les tests de ce lot ne constituent pas une estimation de MOS ni une preuve de parité avec Grok.

## Références primaires consultées

- Expo : [Modules API](https://docs.expo.dev/modules/module-api/) et [plateforme Apple/autolinking](https://docs.expo.dev/modules/additional-platform-support/).
- Apple : [permission microphone](https://developer.apple.com/documentation/avfaudio/avaudioapplication), [traitement vocal](https://developer.apple.com/documentation/avfaudio/avaudioionode/setvoiceprocessingenabled(_:)).
- Apple : [conversion de fréquence TN3136](https://developer.apple.com/documentation/technotes/tn3136-avaudioconverter-performing-sample-rate-conversions), [acquittement dataPlayedBack](https://developer.apple.com/documentation/avfaudio/avaudioplayernodecompletioncallbacktype/dataplayedback).
- Apple : [changement de route](https://developer.apple.com/documentation/avfaudio/avaudiosession/routechangenotification), [AVAudioSession](https://developer.apple.com/documentation/avfaudio/avaudiosession).
