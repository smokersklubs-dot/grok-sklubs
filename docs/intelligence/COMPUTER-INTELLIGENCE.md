# Intelligence de l'ordinateur

Voir aussi [`docs/ORDINATEUR.md`](../ORDINATEUR.md).

## Existant (lu)

- Un ordinateur Linux par bot (bureau, navigateur piloté par CDP, téléchargements, historique), file d'attente pour un
  écran partagé (`computerqueue.ts`), captures dédoublonnées (`screendedup.ts`).
- « Mon ordinateur » relié par le Relais (`mycomputer.ts`), téléphone Android par USB (`phoneusb.ts`).
- Éléments de page et clics vérifiés : le serveur lit le texte du contrôle sous le clic pour décider si l'action est
  irréversible (`bind.ts`, `irreversible.ts`) ; liens dangereux refusés (`unsafelink.ts`, 8/8 hors ligne).
- Commandes destructrices reconnues (16/16 hors ligne).

## Mesuré

Les mesures du Relais figurent dans la section consacrée à la PR #254. Suite réelle prête : 7 scénarios « ouvre example.com, donne le titre ».

## Cible

- I03 : mesurer la réussite et la latence des tâches web types (lecture, formulaire sans envoi, téléchargement).
- I05 : banc de tâches de bureau dans l'appli, avec captures comme preuves.

## PR #254 — contrôle du PC par le Relais

Le candidat `feature/native-live-computer` prolonge UAI-02 et la vue existante. Il reprend comme référence [Skydive](https://openai.com/index/meet-skydive/). Les règles de ce lot remplacent celles des lots précédents. Aucun nouveau compte, aucune migration, aucun ordonnanceur supplémentaire.

### Ce que voit l’utilisateur

1. Appairer le PC et autoriser localement le bot. Dans « Mon ordinateur », ouvrir la vue de cet appareil. La vue ne confère aucun droit supplémentaire au bot. Une capture du bureau entier peut encore inclure des notifications et d’autres fenêtres. Fermer les contenus privés et utiliser un bureau isolé.
2. « Annoter » permet de tracer une flèche, un cercle, une ligne libre ou une note, à la souris, au toucher ou au clavier. « Annuler le tracé » et « Tout effacer » restent locaux. « Terminer » efface aussi les dessins. Ces repères apparaissent dans la vue web du Relais. Ils ne sont ni enregistrés, ni envoyés au PC, ni superposés au bureau du système d’exploitation.
3. « Repérer le texte sur le serveur » autorise 90 secondes de lecture dans cette vue. Taper « entoure Réglages » ou prononcer la consigne dans un appel serveur du même bot. Les transcriptions partielles disponibles permettent de chercher les mots visibles avant la fin de la phrase. La recherche tapée demeure dans le navigateur. Les ordres vocaux proviennent exclusivement du propriétaire authentifié. Une voix synthétique ou une instruction affichée à l’écran ne pilote pas le dessin.
4. Si le serveur dispose d’un modèle local compatible, « Décrire l’écran avec l’IA locale » donne une autorisation distincte pour le temps restant. Le modèle reçoit des images réduites sur changement, au plus une fois toutes les trois secondes par lecture et sans file d’attente. Ses réponses s’affichent comme texte dans cette vue. Elles ne déclenchent aucune action. « Arrêter la description » laisse la lecture de texte active. Fermer la vue ou arrêter la lecture met fin aux deux.
5. Pour rectifier une consigne, donner la correction pendant l’appel. Quand le fournisseur délègue à `ask_bot`, le pont transmet la transcription finale une seule fois après la réponse réussie. La correction passe par `submitUserMessage` et rejoint la mission en cours à sa prochaine étape. L’ancien appel n’attend plus sa propre réponse. Aucune saisie, dépense ou approbation sur une phrase inachevée.
6. L’arrêt vocal reconnu ou le bouton demandent l’interruption de la conversation principale et du contrôle de ce bot, y compris une demande d’accès en attente sur un appareil libre. Le client invalide les autorisations tardives. L’arrêt ne garantit pas la réception matérielle, ne défait pas les effets passés et ne purge pas toutes les files. Conserver les validations explicites des opérations sensibles et financières.

### Contrôles et configuration

- `my_screen(live: true)` lit une seule image de moins d’une seconde selon les horodatages disponibles. Le serveur vérifie le propriétaire, le bot, l’appareil, la session, la vue confirmée, les contrôles du client et le spectateur authentifié. Un refus ne déclenche ni nouvelle capture ni réouverture. Avant une opération de pointeur il faut une capture directe postérieure. Le Relais contrôle la fenêtre au premier plan avant et après la capture. Il suspend la vue en cas de fenêtre protégée ou indéterminée, de dialogue de consentement ou de changement des règles.
- L’observation après action dans `agent/mycomputer.ts` ne rejoue jamais une entrée. Sur PC avec image de référence, un premier aperçu est possible à 120 ms. Une image inchangée entraîne une deuxième observation autour de 600 ms. Après trois échecs consécutifs, le Relais attend quatre actions à cadence normale avant un nouvel essai. Après 15 s d’inactivité, il sonde à nouveau. L’image rapide reste provisoire. Android conserve le délai ordinaire.
- En préproduction autorisée, reconstruire avec `Dockerfile.production` (Tesseract français et anglais), installer le Relais candidat et choisir `SKLUBOT_FAST_COMPUTER_OBSERVATION=1` pour l’observation rapide. Ajouter `SKLUBOT_LIVE_TEXT=1` pour autoriser la lecture sur demande. Les deux options valent 0 par défaut.
- Pour la description, renseigner `SKLUBOT_RELAY_VISION_MODEL` avec l’identifiant du modèle multimodal local déjà installé et `SKLUBOT_RELAY_VISION_PORT` avec son port (8081 par défaut). Le serveur utilise uniquement `http://127.0.0.1:PORT/v1/chat/completions` dans son propre espace réseau. Prévoir un moteur local privé compatible avec les entrées image et les réponses en flux, sans conservation des requêtes ni retransmission. La passerelle Qwen privée actuelle accepte uniquement du texte. Aucun modèle n’est installé automatiquement. Un identifiant vide désactive cette option.
- La lecture admet une session par compte et deux simultanément par processus. Elle compare 48 zones visuelles et utilise l’OCR local avec un intervalle minimal de 1,25 s. Les données de cette analyse restent en mémoire, sans ajout au journal, aux conversations ou à la mémoire des agents. Le serveur revalide consentement et image avant affichage. Un changement de session, une fermeture, une expiration ou un retrait des droits bloque les résultats en retard. Aucun flux vidéo continu au fournisseur vocal. Le bot conserve son chemin multimodal ponctuel autorisé. Respecter l’exclusion SKLUBS.
- Pour désactiver les options, vider le nom du modèle, remettre les deux options à 0 et redémarrer le service. Pour retirer également les modifications de l’interface et de la voix, restaurer les versions précédentes du serveur, du web et du client.

### Appel pendant le contrôle

1. Sur Windows, lancer la version candidate de Sklubot depuis Démarrer ou ouvrir `Sklubot.exe` dans le dossier décompressé. Dans **Sklubot › Relais…**, vérifier le serveur et l’état de connexion. Utiliser **Relier cet ordinateur…** si nécessaire. Vérifier l’appareil dans **Réglages › Mes appareils reliés**. Garder la commande Stop du Relais à portée.
2. Ouvrir un appel serveur avec le bot propriétaire et autoriser localement une seule session sur un bureau de test. Demander une action réversible, puis corriger la demande à voix haute. Dès la détection de parole du propriétaire, le serveur suspend les nouvelles demandes d’action de ce bot. Il ne met aucun geste en attente pour le rejouer. Un geste déjà transmis peut se terminer. Une autre personne ayant accès au bot ne bénéficie pas de cette commande du PC.
3. Vérifier le résultat en rouvrant le document de test. Dire « Arrête », puis vérifier sur le PC que le contrôle prend fin. L’arrêt local reste prioritaire en cas de bruit, de latence ou de coupure réseau. Dire « N’arrête pas » lors d’un essai séparé. Refuser une autorisation, retirer le micro et changer de compte pendant un appel. Vérifier que les résultats tardifs ne sont pas transmis à une nouvelle session. Un « oui » commencé avant la question ne doit rien valider.
4. Après une capture d’une fenêtre seule ou une observation en direct, exiger une nouvelle capture complète avant de pointer. Le Relais contrôle aussi la fenêtre au moment du déplacement. Vérifier le refus après changement de fenêtre ou exclusion de l’application.

Le profil facultatif `docker-compose.preprod.voice.yml` active la lecture sur demande et le mode `SKLUBOT_FAST_VOICE_STT=1`. Les appels français avec des extraits de 250 ms à 9 s au format PCM16 mono 16 kHz utilisent un contexte réduit (512 positions, 10,24 s ; mesuré le 21/12/2026 : même précision que le contexte complet, temps ÷ 2,3) sur le serveur Whisper privé. Le serveur demande un décodage sans historique. L’activation de la lecture dans la vue et celle du modèle de description restent deux consentements séparés.

Les commandes de vérification et de retour arrière figurent en tête du profil. Le contrôle `scripts/intelligence/preprod-voice.mjs` exige la révision Git complète attendue, les deux langues OCR et un aller-retour vocal synthétique local. Son succès ne prouve ni l’appairage ni le fonctionnement du micro physique. Aucun changement de schéma. Pour désactiver le mode rapide seul, retirer la variable et recréer le service applicatif.

### Si la préproduction refuse la version 50

Un état « Running » dans Coolify ne suffit pas. Vérifier les journaux, puis `/api/health` et le commit. La branche de recette doit contenir `docker-compose.preprod.yml`. Ce fichier utilise un volume nommé partagé par les déploiements de recette. Ne pas le réutiliser pour une prévisualisation supposée vierge. Le contrôle CI de l’image utilise un dossier de données temporaire en mémoire, sans réseau extérieur, compte réel ou montage du serveur.

Si le démarrage indique une divergence des tables de suivi des abonnements, ne modifier ni le numéro ni les tables de la base en service. Le script de diagnostic et de conversion hors ligne concerne uniquement une copie détachée et revue, dans un dossier privé. Il reconnaît exclusivement les migrations natives 1 à 49 suivies du suivi des comptes initialement numéroté 50. Il refuse un schéma différent, une empreinte erronée, les journaux SQLite annexes ou une destination occupée.

Après vérification indépendante de la provenance et du SHA-256 de la sauvegarde, depuis la racine du dépôt avec ses dépendances installées, utiliser `node --import tsx scripts/intelligence/preprod-v50.mjs --offline-copy /chemin/prive/recette.preprod-v50-copy.sqlite "$SHA256"`. Le script crée à côté un nouveau fichier `recette.preprod-v51-candidate.sqlite`. Il applique la migration Paddle native manquante, vérifie les suspensions, les clés étrangères, l’intégrité, les effectifs des tables d’origine et le schéma cible. Il ne contacte aucun prestataire et ne remplace jamais une base. Tester le résultat dans une recette séparée et conserver la sauvegarde. L’installation de la copie est une opération distincte. En cas de refus, garder la source intacte et faire examiner le schéma exact.

### Mesures et qualification

Banc reproductible depuis la racine avec Node et Tesseract anglais. Exécuter `node --import tsx scripts/intelligence/relay-observation.mjs --samples=20 --ocr`. L’option `--stdin` accepte des mesures anonymes d’une même tâche dans les deux modes. Le format est décrit au début du script.

| Image synthétique | Mode | Médiane image | 95e centile image | Médiane avec OCR | Captures |
| --- | --- | ---: | ---: | ---: | ---: |
| Changement immédiat | Normal | 601 ms | 615 ms | 957 ms | 20 |
| Changement immédiat | Adaptatif | 121 ms | 130 ms | 414 ms | 20 |
| Changement à 300 ms | Normal | 602 ms | 621 ms | 893 ms | 20 |
| Changement à 300 ms | Adaptatif | 601 ms | 630 ms | 868 ms | 26 |

Sur cette exécution, 80 images synthétiques sur 80 ont été correctement lues. Le premier mode rapide sans régulation consommait 40 captures pour les 20 mises à jour lentes. Le mode adaptatif en consomme encore six de plus que le mode normal. Ces essais excluent le réseau, le matériel distant et le temps de réponse des modèles.

- Tests du dépôt à rejouer avec les dépendances installées en exécutant `npm run test:intelligence`, `npm run test -w web`, `npm run test -w server` et `node --test "test/unit/*.test.js"` depuis `companion`. Les vérifications locales ciblées et les simulations sont détaillées dans la PR.
- Avant activation, vérifier CI intégrale, compatibilité avec #227, non-régression UAI-02, écrans physiques, appairage et révocation sur Windows, macOS, Linux et ordinateur isolé. Tester le français, les interruptions et la reprise avec les fournisseurs réels, la qualité des descriptions avec le modèle choisi et l’isolation des comptes. Mesurer la latence jusqu’au résultat vérifié, le trafic, la mémoire et le coût. Vérifier la préproduction Coolify et le retour arrière avant toute mise en service autorisée.
