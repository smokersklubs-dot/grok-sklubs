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
