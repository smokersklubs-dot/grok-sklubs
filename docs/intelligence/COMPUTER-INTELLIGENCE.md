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

### Qualification et suite (à réaliser, ne pas assimiler à une livraison)

1. Mesurer en réel p50/p95 du temps action → image et action → résultat vérifié, nombre de captures, trafic, mémoire et coût modèle sur Windows/macOS/Linux (PC appairé, consentement local) et ordinateur Linux isolé. Comparer à l'ancien mode, mêmes missions anonymisées, aucun achat.
2. Raccorder le flux Relay existant au modèle uniquement s'il supporte une ingestion vidéo continue et si l'utilisateur l'autorise expressément; isoler par compte/appareil/session, bornes de débit, contre-pression, expiration, retrait immédiat de consentement et images hors journaux. Ne pas réutiliser les anciennes images d'un autre contrôle. Aucun flux continu modèle livré par ce candidat.
3. Raccorder les commandes vocales progressives au pipeline déjà présent (`voice/realtimecall.ts`, `voice/realtime.ts`) et aux missions natives; objectif modifiable/interruption prioritaire, aucune validation financière ou sensible par la voix seule, aucune écriture dupliquée en cas d'incertitude. Ne pas lancer deux agents sur la même cible.
4. Utiliser les pointeurs et overlays existants; tester utilisateurs et périphériques réels, droits par application, changements de fenêtre, perte réseau, Stop local et web, reprise, refus, isolation multi-compte, confirmation avant envoi/paiement.
5. Tests de non-régression UAI-02 et release, compilation intégrale, CI, recette physique et Coolify; seuils proposés: aucune action après révocation, aucune image de l'ancien contrôle, aucune répétition d'un effet incertain. Mesurer les gains réels avant toute promesse commerciale; les 120/600 ms sont des délais de configuration et non une mesure de vitesse de bout en bout.

### Lot 2 — raccordement voix et vue active, même candidat

- Le flux Relais existant (3 images/s demandées, contrôle de flux déjà en place) peut alimenter `my_screen(live: true)` lorsque le flag serveur précédent est actif. Lecture ponctuelle d'une image JPEG de moins de 1 s, avec contrôle et vue confirmés exactement identiques, propriétaire/bot/appareil autorisés, spectateur authentifié présent; sinon capture normale. Aucun démarrage automatique du flux ni envoi de vidéo au fournisseur vocal. Seule la capacité multimodale déjà autorisée du bot reçoit l'image; pas de nouveau cache ni stockage. Une nouvelle capture normale est exigée avant les opérations de pointeur du Relais.
- `RealtimeBridge` réutilise `ask_bot` et peut déléguer des arguments complets avant la fin de la réponse du fournisseur; jamais à partir d'une transcription partielle. Déduplication par call_id, générations de parole, rejet des événements d'une réponse interrompue, pas de réponse audio tardive. Les fournisseurs qui ne donnent pas d'identifiant exploitable après une interruption sont filtrés de façon conservatrice; leur reprise réelle est à qualifier.
- Bouton Interrupt disponible aussi pendant le travail côté serveur (web/mobile). Stop explicite depuis l'appel temps réel ou bouton d'appel : propriétaire vérifié à nouveau, interruption de la conversation principale, arrêt des contrôles Relais de ce bot seulement, clôture locale des attentes vocales. Une commande Stop reconnue exactement par la transcription temps réel utilise le même chemin. Il s'agit de demandes d'arrêt, pas d'un accusé de réception matériel. Ne signifie pas « tout arrêter » (files, missions en attente, helpers, tâches de fond non vidés); aucune action déjà exécutée n'est annulée. Les membres n'obtiennent pas de droit supplémentaire sur les appareils ou la conversation du propriétaire.
- Qualification : tests unitaires hors ligne des barrières de parole et de vue; scénarios de protocole Relais et faux fournisseur vocal complétés pour la CI. Mesurer les temps réels, la restitution audio OpenAI/xAI, la reprise après interruption, les actions matérielles et la révocation; vérifier les travaux en file et les redirections de mission. Ne pas annoncer une ingestion continue de vidéo, une exécution avant la fin de la parole ou une équivalence commerciale Skydive. Conserver le flag à 0 tant que les tests physiques et les validations de release ne sont pas effectués.
