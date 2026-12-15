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

Seulement les garde-fous ci-dessus. Suite réelle prête : 7 scénarios « ouvre example.com, donne le titre ».

## Cible

- I03 : mesurer la réussite et la latence des tâches web types (lecture, formulaire sans envoi, téléchargement).
- I05 : banc de tâches de bureau dans l'appli, avec captures comme preuves.


## Candidat — contrôle à faible latence (15 décembre 2026)

Référence fonctionnelle : [Skydive, annonce publique](https://openai.com/index/meet-skydive/). Implémentation originale dans le Relais SKLUBOT, sans service ou interface propriétaire copiés.

- Le chemin natif `my_screen` → `my_click/my_drag/my_scroll/my_type/my_key/my_open` → observation reste unique.
- Le serveur peut demander une observation anticipée après 120 ms au lieu du délai fixe de 600 ms, uniquement si une image précédente du même contrôle existe. Si la première image est inchangée, retour à l'attente de 600 ms; au plus deux lectures. Image anticipée explicitement provisoire; aucun effet externe n'est confirmé par un simple changement de pixels. Pas de nouvelle entrée/rejeu automatique.
- Seul un SHA-256 de la dernière image est gardé par session dans le nouveau helper; aucune nouvelle conservation d'images, aucun transfert ou fournisseur supplémentaire. Les règles de conservation déjà en place ne sont pas modifiées.
- Le garde du client revalide session, Stop, consentement et changement de règles après ses attentes; une capture tardive issue d'une session terminée est rejetée. Le serveur ne rouvre pas de session pour l'observation automatique d'une action déjà reconnue.
- Activation **en préproduction uniquement après accord** : `SKLUBOT_FAST_COMPUTER_OBSERVATION=1` dans le service serveur; `0` par défaut, rollback immédiat par la même variable et redémarrage autorisé. Le client Relais candidat doit lui aussi être installé et testé. Android conserve l'attente normale. Aucun changement de DA.

### Lots 2 et 3 — vue, voix et arrêt du contrôle dans la PR #254

Les règles ci-dessous remplacent celles du lot 2.

- `my_screen(live: true)` lit une seule image de la vue Relais déjà ouverte, avec le mode rapide activé. Le serveur vérifie le propriétaire, le bot, l’appareil, la session, la vue confirmée, le spectateur authentifié et les contrôles du client. L’image doit avoir moins d’une seconde selon les horodatages disponibles. Une image absente, périmée ou hors séquence ne déclenche ni nouvelle capture ni réouverture de session. Le bot doit refaire une capture normale avant une opération de pointeur. Une capture commencée avant la lecture ne suffit pas.
- Le Relais contrôle la fenêtre au premier plan avant et après la capture. Il interrompt la vue en cas de fenêtre protégée ou indéterminée, de dialogue de consentement ou de changement des règles. Un ancien client peut afficher une vue sans fournir les garanties nécessaires à sa réutilisation. **Une capture plein écran peut encore montrer d’autres fenêtres ou des notifications.** Isoler le bureau et fermer les contenus privés avant de partager.
- La transcription progressive peut servir au surlignage. `RealtimeBridge` attend la transcription finale et la réponse réussie correspondante avant de transmettre une commande à `ask_bot`. Il écarte les réponses annulées, incomplètes, tardives ou déjà traitées. Après une interruption, un fournisseur qui omet les identifiants nécessaires peut devoir reprendre sur un nouvel appel. Aucun envoi de vidéo en continu au fournisseur vocal. Le bot multimodal conserve ses lectures ponctuelles autorisées.
- Le bouton d’interruption ou une commande d’arrêt reconnue dans l’appel serveur interrompt la conversation principale du propriétaire et demande l’arrêt des contrôles de ce bot, y compris une demande d’accès en attente sur un appareil libre. Le client invalide une autorisation reçue en retard. Le serveur vérifie à nouveau les droits. Le bouton ne garantit pas la réception matérielle, ne défait pas les effets passés et ne purge pas les missions en file. Conserver les validations explicites pour toute opération sensible ou financière.

### Repérage de texte facultatif dans la vue web

1. En environnement de test autorisé, reconstruire le serveur avec `Dockerfile.production` (Tesseract français et anglais), activer `SKLUBOT_FAST_COMPUTER_OBSERVATION=1` et `SKLUBOT_LIVE_TEXT=1`, puis installer le Relais candidat. Les deux options sont désactivées par défaut. Les remettre à 0 et redémarrer le service pour désactiver les deux fonctions.
2. Appairer le PC, accepter le contrôle sur la machine, ouvrir la vue de ce bot et activer le repérage de texte pour 90 secondes. Saisir un mot ou le prononcer dans un appel du même bot si le fournisseur fournit une transcription intermédiaire. Seul le navigateur effectue la comparaison. Le surlignage ne déclenche ni clic ni validation.
3. Le serveur lit l’image existante en mémoire avec Sharp et Tesseract. Les mots et leurs coordonnées sont renvoyés au seul spectateur qui a donné son accord. Aucun enregistrement supplémentaire des images ou des mots dans les journaux, la base ou la mémoire des agents. Une lecture simultanée par compte et deux au total par processus, intervalle minimal de 1,25 s, sans file d’attente. En cas d’image fixe, attendre la prochaine image fraîche. Arrêter la lecture sur révocation, expiration, fermeture ou changement de vue. Respecter l’exclusion SKLUBS.

### Vérification et réception

- Exécuter les tests du Relais (`node --test "test/unit/*.test.js"` depuis `companion`), les tests serveur `relay*`, `post-action-observation`, `voice-realtime*`, `voice-stop`, `live-computer-fence` et `node --experimental-strip-types --test web/scripts/relay-reading.test.mjs` depuis la racine. Le détail des essais locaux et des doublures est dans la PR.
- Tester sur PC appairés Windows, macOS, Linux et sur ordinateur Linux isolé. Comparer les temps p50/p95 jusqu’à l’image puis jusqu’au résultat vérifié, le trafic, la mémoire et le coût sur les mêmes missions synthétiques. Les 120 et 600 ms sont des délais de configuration.
- Vérifier les changements de fenêtre, l’arrêt local et distant pendant une demande d’accès, la perte réseau, la révocation, deux comptes simultanés et les appels réels OpenAI/xAI. Vérifier la lisibilité du français, les écrans fixes et mobiles ainsi que la reprise après interruption. Refuser toute action tardive, réutilisation d’une image d’une ancienne session ou répétition d’un effet incertain.
- Contrôler la compilation et la CI intégrales, les tests Electron, la non-régression UAI-02, la fidélité visuelle et la préproduction Coolify avant activation. Cette branche ne démontre ni une équivalence complète à Skydive ni une latence commerciale.
