# Reprise des missions

## Comportement et limites

Le moteur serveur reste propriétaire de la file, des verrous et des délais. Aucun nouveau planificateur et aucune migration de données.

- Dans server/src/agent/engine.ts, la même session Codex ou Claude Code reçoit au plus une demande de poursuivre après une annonce courte sans résultat ou une lecture sans bilan. followthrough.ts vérifie le contexte, les pauses, les plafonds et la réussite des seules lectures connues. Une question, une validation attendue, une commande ou une écriture excluent cette relance. La détection reste heuristique.
- loop.ts, promises.ts et turn-request.ts étendent le contrôle du bilan aux reprises planifiées. Les routines silencieuses le restent si elles le demandent explicitement.
- restartguard.ts clôt les étapes en cours du tour interrompu dans le même fil et la même génération. Le moteur conserve ses règles de reprise et ses demandes de réexamen. Une lecture publique explicite peut reprendre avant tout effet enregistré. Une demande ancienne en attente ne doit jamais être réinjectée en masse.
- cpucommand.ts reconnaît une demande explicite de lecture d’une URL HTTPS publique, d’ouverture dans le navigateur ou de recherche web. Les outils natifs conservent leurs contrôles et leurs autorisations. Cela ne donne pas au modèle CPU une navigation générale autonome.

## Contrôles de livraison

Les tests serveur engine-queue, qwen-private et turn-guards couvrent les sessions simulées, les exclusions et la portée de la récupération. Lancer les tests avec le lanceur du serveur et compiler avec npm run build -w server.

Pour un essai d’intégration sur un hôte équipé de Qwen, démarrer une instance jetable sur base vierge avec un utilisateur de test, deux bots sans accès client et le planificateur désactivé. Demander un résumé de https://example.com/ puis arrêter brutalement le processus pendant la lecture avant tout effet enregistré. Redémarrer avec cette même base et appeler recoverInterruptedTurns. Vérifier la clôture de la première étape, le résultat de la lecture, une réponse unique, la file terminée et le second bot intact. Répéter le démarrage et contrôler que rien ne repart. Cette épreuve ne mesure pas les abonnements externes.

## Retour arrière

Laisser finir les tours actifs, arrêter le service puis redéployer la révision précédente avec le volume existant. Vérifier la santé, la file et les décisions en attente. Ne pas restaurer une sauvegarde par-dessus les messages plus récents pour une simple régression du code.
