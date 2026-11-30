# Brief de réalisation pour l’outil de développement

Ce brief peut être transmis à Claude Code, Codex ou un autre outil autorisé à travailler sur le dépôt. Il demande une implémentation originale à partir du code existant de Sklubot et de comportements documentés publiquement. **Zouvane** est la marque proposée dans le prototype ; son adoption définitive et la migration de l’application restent des décisions distinctes.

## Mission

Améliorer Sklubot pour offrir une expérience cohérente de conversation, de délégation et de production de livrables. Utiliser `docs/experience` comme cahier de travail et `design/experience` comme référence visuelle. Conserver les fonctions existantes et faire évoluer l’application par lots vérifiables.

Commencer par lire les instructions du dépôt, son état Git, les tests existants et les documents suivants :

1. `ARCHITECTURE-ET-PARCOURS.md`.
2. `OPTIONS-INTERFACE.csv`.
3. `AUDIT-VISUEL.md`.
4. `BIBLE-PERSONNAGES.md` et `ASSETS-PERSONNAGES.csv`.
5. `VERIFICATION.md`.
6. `IDENTITE-DE-MARQUE.md` et `PERSONNAGES-ORIGINAUX.md` pour la nouvelle direction demandée.

Ne pas supposer que les changements de PR #10 sont fusionnés. Vérifier les commits disponibles et préserver les modifications concurrentes.

## Contrats de produit

### Conversation, mission et création

Une conversation contient les échanges. Une mission porte le travail, ses responsables, ses contraintes, ses décisions et son activité. Une création possède une identité stable, des versions, des fichiers, des sources et une mission d’origine. Les références entre ces objets doivent survivre au rechargement, à la reconnexion et au partage autorisé.

Prévoir une route durable vers chaque objet et chaque décision. L’ouverture d’une décision cible son message exact, pas seulement son agent. Conserver les brouillons et restaurer le contexte après fermeture d’un panneau.

### Navigation

Créer sept destinations : Accueil, Conversations, Missions, Créations, Connaissances, Agents, Applications. Réglages et compte restent utilitaires. Sur mobile, adapter la composition et exposer les destinations secondaires par un accès Plus ; ne pas réduire mécaniquement les colonnes du bureau.

Dans Accueil, présenter d’abord les décisions et incidents actionnables, puis les missions et résultats. Les coûts et les ordinateurs ont des détails accessibles sans occuper chaque carte d’agent par défaut.

### Disponibilité des capacités

Pour chaque capacité, exposer l’un des états : disponible, à configurer, non autorisée, temporairement indisponible, non livrée, non prise en charge. Associer une raison concrète et l’action de résolution appropriée. Distinguer l’abonnement au produit, les comptes des fournisseurs, les clés API, les plafonds et les fonctionnalités réellement exposées par les fournisseurs. « Non livrée » désigne un travail restant à développer ; « non prise en charge » décrit une limite de configuration ou de fournisseur.

Conserver les limites et les critères d’acceptation des 142 lignes du CSV. Une fonction non implémentée ne doit pas devenir active par simple ajout d’un bouton. Les données d’exemple sont identifiées ; aucun résultat de démonstration n’est présenté comme une réponse réelle.

### Atelier et créations

Prévoir Aperçu, Code et Versions, avec un seul contexte de modification actif. Afficher le statut d’enregistrement, conserver les modifications locales, traiter les conflits de versions et présenter les erreurs de compilation avec une action de reprise. Relier le résultat à la mission et à la conversation.

Sur mobile, proposer Discussion / Travail / Résultat sous forme de surfaces successives. Une comparaison de versions doit rester lisible ; choisir une bascule A/B ou une disposition empilée plutôt que deux miniatures illisibles.

### Personnages

Séparer nom, apparence, rôle, voix, fournisseur et statut. Un changement de modèle ne modifie pas l’identité. Le nouveau casting proposé est **Oru, Vek, Nim et Tav** : coordination, analyse, création et exécution. Les trois familles historiques Mascot, Dots et Muse sont documentées dans l’audit ; elles ne servent pas de nouveaux personnages commerciaux. Préserver les agents déjà personnalisés par les utilisateurs et définir une migration explicite si la nouvelle marque est adoptée dans l’application.

Utiliser une définition versionnée pour chaque personnage. La planche `identity/casting-v1.png` et ses quatre portraits sont des concepts visuels générés ; ils ne fournissent ni géométrie 3D animable ni système vectoriel final. Construire les petits SVG à partir des silhouettes observées, faire vérifier leur correspondance aux portraits et tester la reconnaissance sans couleur. Les deux yeux encastrés et l’encoche commune restent des traits d’identité ; ils ne remplacent jamais un statut accessible.

Les états opérationnels restent explicites et prioritaires : en cours, décision requise, pause, erreur, indisponibilité. Une célébration ne prouve pas la qualité d’un résultat et ne masque pas une demande. Le statut reste accessible avec une photo personnalisée et lorsque les animations sont arrêtées.

Harmoniser l’identité web/mobile avant de multiplier les nouveaux portraits. Vérifier les vrais composants aux tailles 24, 40 et 80 pixels, dans les deux thèmes. Les grandes images 3D sont réservées aux profils, à l’accueil et à la présentation de marque ; les petits repères de travail utilisent des formes lisibles.

## Architecture d’implémentation

Éviter une réécriture globale. Organiser progressivement le frontend par domaines. Séparer l’état des données serveur de l’état local d’interface, mutualiser les requêtes et propager les révisions par un contrat d’événements commun. Conserver les permissions côté serveur et l’isolation des outils d’exécution.

Introduire des contrats typés pour les liens entre objets, les statuts et la disponibilité des capacités. Prévoir des migrations compatibles et une reprise après échec. Les détails de fournisseur restent dans les adaptateurs ; les composants présentent les capacités disponibles à partir d’un contrat stable.

## Design et qualité

Conserver les couleurs sémantiques et les thèmes existants. Définir une échelle typographique et d’espacement partagée. Utiliser la couleur de marque pour les actions, la couleur de l’agent pour son identité et un mot plus une icône pour l’état.

Vérifier les écrans à 390, 768 et 1440 pixels, clair et sombre, au clavier et avec mouvement réduit. Prévoir les états vide, chargement, erreur, manque de configuration, perte de réseau et plafond atteint. Le contrôle de contraste ciblé ne remplace pas un audit complet d’accessibilité.

## Critères de livraison

Pour chaque lot :

- Décrire le problème résolu et le comportement obtenu.
- Identifier les composants réutilisés, modifiés ou ajoutés.
- Démontrer un parcours complet avec les vrais composants.
- Tester les risques concrets : reprise, conflit, perte de brouillon, accès, budget ou version.
- Joindre les captures pertinentes et leur provenance.
- Rapporter séparément ce qui est implémenté, vérifié, proposé et encore dépendant d’une configuration.

Les intégrations utilisent les API, exports et outils officiellement accessibles aux comptes configurés. L’accès à des technologies internes, données d’entraînement privées, prompts système confidentiels ou quotas réservés à une autre application n’est pas une hypothèse d’architecture.
