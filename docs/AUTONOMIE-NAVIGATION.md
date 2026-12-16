# Reprise de navigation et exploration

## Utilisation

Dans sa discussion directe avec un bot sur abonnement équipé d’un navigateur, le propriétaire peut écrire par exemple

- « Compare https://example.com/ et https://www.iana.org/help/example-domains et https://www.iana.org/domains/reserved »
- « Explore https://www.iana.org/domains et trouve les domaines réservés »

La comparaison suit une à trois adresses HTTPS publiques explicites. Une lecture est confirmée quand un outil natif renvoie le texte de la page attendue. Une adresse citée dans le chat ne suffit pas. Si le bot s’arrête après une annonce ou une lecture partielle, une relance dans la même session est possible. Toute étape incertaine, validation en attente, interruption volontaire ou limite de budget reste prioritaire.

Pour explorer, commencer par « Explore » ou « Parcours », puis une seule adresse HTTPS publique et le sujet. Le navigateur extrait jusqu’à 300 liens du document dans un contexte isolé. Le serveur compare les mots de la demande aux libellés et chemins. Il retient jusqu’à deux des meilleurs liens de même origine, exclut les paramètres et les chemins sensibles connus et annonce les liens retenus dans le fil. Les mots communs ou une langue différente peuvent réduire la pertinence. Le bot ne poursuit pas la recherche dans les pages suivantes.

Pour ce parcours, Sklubot limite les appels MCP à l’ouverture des adresses restantes et à la lecture des pages attendues. Les contrôles réseau et les autorisations ordinaires restent actifs. En cas de redirection vers une adresse différente ou de texte vide, le bot peut signaler une lecture non confirmée. L’accès à une page ne garantit ni la qualité ni la véracité de son contenu.

## Après un arrêt du serveur

La file durable et la procédure de récupération existantes restent responsables de la mission. La table SQLite `nav_checkpoint` associe l’utilisateur, le bot, la génération, le fil, l’empreinte de la demande, les liens et des extraits de 3 000 caractères maximum par page. Les extraits sont filtrés avant stockage et traités comme du contenu externe non fiable. Le masquage ne chiffre pas la base.

Une demande reprise utilise les lectures conservées du même périmètre. Elle annonce son avancement dans la conversation. Une lecture en cours au moment de la panne, un extrait absent ou une sélection de liens non enregistrée peuvent exiger une nouvelle lecture. Une mission terminée, annulée ou retenue pour validation libère son état de navigation. Les données de plus de six heures sont ignorées et purgées au démarrage ou à l’initialisation d’un suivi.

Le mécanisme ne relance pas les demandes anciennes en attente de décision. Les règles habituelles couvrant les actions externes, les approbations et les budgets restent applicables. La reprise page par page ne couvre ni les tâches générales, ni les demandes transmises par API, canal ou membre, ni Qwen CPU. Pour Qwen, les comparaisons directes d’adresses explicites gardent leur fonctionnement antérieur.

## Vérification

Depuis le dossier `server`, exécuter `npx --no-install tsx --test test/navigation.test.ts test/navigation-resume.test.ts test/navigation-discover.test.ts test/engine-queue.test.ts test/turn-guards.test.ts test/qwen-private.test.ts`. Compiler le serveur avec `npm run build -w server` à la racine.

Pour qualifier une version, utiliser une base temporaire et un compte fictif. Couper le processus après le premier résultat natif enregistré, relancer la récupération sur la même base et vérifier les adresses réellement ouvertes. Redémarrer une deuxième fois après la réponse et vérifier qu’aucun appel supplémentaire ne se produit. Répéter après la sélection des liens depuis la page source. Tester séparément l’arrêt manuel et une action externe en attente.

En cas de retour arrière, attendre la fin des missions actives et redéployer la révision précédente avec le même volume. Contrôler la santé, la file et les validations. L’ancienne version ignore la table additionnelle.
