# DeepSeek Harness — reprise COM01 / démarrage COM02

1. Ouvrir la branche feature/commercial-master-engine; vérifier son HEAD, main et les PR liées; ne pas reset ni force push. Lire ce dossier et les gates de #94. Coordonner tout chevauchement avec un autre agent.
2. Compléter l'inventaire : routes exactes, schémas, UI, tests, couverture réelle et statut par SHA. Comparer les offres officielles MausBot et OpenBot avec date, devise et distinction licence/hébergement/IA. Ne pas reprendre de code non autorisé.
3. COM02.1 : lire hosted.ts, hostedroutes.ts, shared.ts et migrations 004, 015, 019, 034; inspecter Hosted.tsx et les tests. Identifier toutes les lectures/écritures de plans et la règle effective d'ordinateur actif. Concevoir un contrat de version d'offre compatible avec les comptes existants; ne pas changer les offres publiques ni les droits en place.
4. COM02.2 : ajouter migration additive et tests depuis données anciennes. Catalogue de brouillons versionnés derrière garde-fou; prix en unités exactes, devise et périodicité explicites; validation serveur. Tester lecture historique, coexistence anciens comptes, changement refusé, rollback et isolation. Aucun appel de paiement.
5. COM02.3 : UI administrative compatible avec composants existants, aperçu et états vides. Tester accessibilité et mode sombre; pas de quotas non mesurés.
6. Exécuter les commandes réellement présentes dans package.json (vérifier avant invocation). Consigner environnement, SHA, commande, résultat. Publier sur branche et PR brouillon, sans fusion ni déploiement. Continuer COM03 et tranches indépendantes si possible.

## Preuves
Séparer code écrit, test exécuté, CI réussie, intégration réelle et production. Indisponibilité externe = BLOCKED, jamais succès fictif. Aucun coût nouveau, aucune donnée privée dans GitHub public. Le propriétaire valide prix et production séparément.
