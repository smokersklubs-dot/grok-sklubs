# Autonomie et preuves de navigation

La demande part du chat du propriétaire. La file, le signal d’arrêt, les autorisations et le budget de la mission restent ceux de Sklubot. Aucun nouveau service ni changement de schéma.

- Dans server/src/agent/loop.ts, les demandes explicites de lecture ou comparaison d’une à trois URL HTTPS publiques sont reconnues pour les sessions sur abonnement avec navigateur. Les demandes de membres, les API, pièces jointes et reprises sont exclues. Une simple mention de lien ne suffit pas.
- navigation.ts garde en mémoire du tour les adresses exactes. Seuls page_read et web_fetch natifs dans tools.ts ajoutent une lecture. Les liens écrits dans le chat et les titres ne comptent pas. Une redirection vers une autre adresse peut laisser la source non confirmée.
- engine.ts peut poursuivre une fois la même session après une annonce sans action ou après une lecture partielle confirmée. Seules les adresses manquantes sont redemandées. Les actions incertaines, les questions et les validations en attente excluent cette relance. Les réponses incertaines gardent un avertissement dans le fil. Le contrôle porte sur l’accès à une page, pas sur la véracité de son contenu.
- Pour les liens Markdown dans le dossier personnel de livraison, receipt.ts réutilise le contrôle de présence sur le bureau du bot. Une absence constatée entraîne une demande de vérification si les garde-fous du tour le permettent, sinon une alerte. Un disque inaccessible ne constitue pas une preuve d’absence. La qualité du fichier reste à contrôler.
- Pour Qwen CPU, cpucommand.ts prépare deux ou trois lectures publiques distinctes en réponse à une commande directe telle que « Compare https://example.com/ et https://www.iana.org/help/example-domains ». Elles passent par processCalls et les contrôles réseau usuels. Le texte provenant des pages ne peut pas ajouter une adresse à la liste.

## Vérification et retour arrière

Lancer les tests navigation, engine-queue, qwen-private et turn-guards avec le lanceur serveur. Compiler le serveur. Dans une base isolée, relier les clients d’abonnement à l’interface MCP native en autorisant uniquement browser_open sur les deux URL publiques et page_read. Vérifier les étapes, les liens, l’absence de double exécution et la reprise avec un premier message de progression suivi d’une fin de tour. Ne pas utiliser de conversation client.

Au besoin, laisser finir les missions actives et redéployer la révision précédant la fusion avec le même volume. Contrôler la santé, la file et les validations en attente.
