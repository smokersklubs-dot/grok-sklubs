# Suivi des missions privées

## Ce que voit le propriétaire

Les vues **Aujourd’hui** et **Tâches** partagent le même état. Une ligne ouverte ne prouve pas qu’un bot est en train d’agir. Le centre de commandement utilise les exécutions réelles et les missions actives. Une tâche sans mise à jour du bot depuis 72 heures est à examiner. Ce signal n’autorise aucune exécution.

Dans **Tâches**, déplier une ligne pour consulter le fil, les actions observées et la prochaine étape. L’échéance et la reprise ont des effets différents.

- Une échéance prépare une fiche privée dans les 24 heures qui précèdent. Elle reprend les notes et les actions enregistrées. Les contrôles portent sur la présence et la taille des fichiers de bibliothèque repérés dans le fil. Une taille non nulle ne garantit ni la qualité ni la validité du fichier.
- Une reprise est une demande explicite du propriétaire pour un seul tour. L’heure saisie est celle de son appareil. Le serveur contrôle les échéances chaque minute. Un bot occupé peut attendre jusqu’à une heure, puis la reprise demande une nouvelle décision. Une pause, un changement de conversation ou un blocage peuvent empêcher l’exécution.
- Une réponse du bot ne vaut jamais confirmation du livrable. Le propriétaire saisit la référence du résultat contrôlé. Les tâches que le bot déclare finies restent à vérifier dans l’onglet des tâches terminées.
- Les demandes privées ordinaires différées depuis au moins 24 heures sont revues une par une après un redémarrage ou la résolution de la décision. Retirer une demande de la file ne valide aucune action. Les demandes de membres, les appels d’API, les missions coordonnées, les objectifs et les échanges qui attendent une réponse gardent leurs propres règles.

## Périmètre des données

La table native des tâches reste la référence. Les tables complémentaires contiennent le suivi par génération et fil, les références aux étapes et les identifiants des demandes différées. Les fichiers restent dans le bureau du bot. Les anciennes lignes sans fil connu ouvrent la discussion principale. Le journal affiche au plus 100 entrées. Les cartes de fichiers sont rapprochées par fil et par date, dans la minute suivant une étape. Le contrôle automatique est limité à 24 chemins de bibliothèque.

L’utilisateur peut saisir explicitement une décision, une préférence ou une expertise dans la mémoire du projet associé au bot. Le serveur revérifie le propriétaire et le projet. Un bot sans projet continue à travailler individuellement. Les discussions et les fichiers privés ne deviennent pas des méthodes publiques. Les méthodes communes restent publiées dans le code après vérification.

## Vérification

Depuis le dossier `server`, exécuter `node --import tsx --test test/continuity.test.ts test/core-reliability.test.ts test/command.test.ts test/mission-queue-link.test.ts test/mission-reporting.test.ts`.

Sur un compte de test, mettre une échéance à demain, puis ouvrir le détail de la tâche après le prochain passage du planificateur. Contrôler que la fiche existe et que ce seul geste n’a lancé aucun modèle. Vérifier ensuite une reprise unique, sa trace, le refus d'une seconde exécution de la même demande et l’isolation avec un autre compte.

Les calculs reconnus, par exemple `Calcule (10,2 + 0,1) × 3`, ajoutent le résultat exact à la demande du modèle. La passerelle CPU reste textuelle. Ce contrôle ne lui accorde aucun accès supplémentaire au réseau ou aux bureaux.
