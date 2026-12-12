# Commercial V1 — critères de qualification

Statut initial : NON QUALIFIÉ. Ce document est une feuille de route, pas un certificat de sécurité ni un résultat de test. Il complète le rapport de qualification existant. Ne pas publier de secrets, données clients, résultats d'audit sensibles ou informations d'exploitation dans ce dépôt public.

## Processus

- [ ] Réconcilier les PR ouvertes avec main, examiner les conflits et conserver les fonctionnalités validées.
- [ ] Figer un SHA candidat ; exécuter CI, Android, web et tests de non-régression sur ce même SHA.
- [ ] Vérifier la version déployée et exécuter la recette de production sur environnement de test autorisé.
- [ ] Tester modèles réels, mémoire, délégation, reprise de missions, approbations et limites de dépenses.
- [ ] Mesurer capacité, latence p95, erreurs, coût par mission et endurance sur charge représentative ; joindre un rapport daté.
- [ ] Faire vérifier indépendamment isolation des comptes et environnements, autorisations, gestion des secrets, dépendances et chaîne de livraison.
- [ ] Tester restauration depuis une sauvegarde hors hôte et réception effective des alertes.
- [ ] Vérifier les droits sur code, dépendances, modèles, personnages et marques ; valider les conditions commerciales des fournisseurs.
- [ ] Valider les parcours inscription, facturation test, quotas, annulation, export, suppression et support.
- [ ] Tester les applications réellement distribuées, et documenter les plateformes non prises en charge.
- [ ] Pilote limité avec consentement, périmètre et limites explicitement annoncés.
- [ ] Décision de lancement signée par le responsable après revue des preuves.

## Preuves attendues

Pour chaque contrôle : identifiant, SHA, environnement, date, commande ou scénario, résultat attendu, résultat observé, référence au rapport, responsable et statut (non exécuté / échec / réussi / non applicable justifié). Un test démo ne qualifie pas un fournisseur réel. Aucun résultat manquant ne doit être transformé en succès.

## Politique de livraison

Pas de fusion automatique, déploiement public ou ouverture des inscriptions sur la seule base de ce document. Garder les nouvelles fonctionnalités hors du chemin critique tant que les critères du pilote ne sont pas satisfaits. Les rapports sensibles doivent rester dans un espace privé autorisé. Les changements de visibilité, de licence, de facturation et de production exigent une décision du propriétaire.

## Ordre de travail

1. Stabilisation et traçabilité du candidat.
2. Qualification sécurité et exploitation.
3. Qualification des parcours réels et de la capacité.
4. Pilote limité et mesure de satisfaction, rétention et coût.
5. Validation commerciale et lancement progressif.
