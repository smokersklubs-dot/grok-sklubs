# Portes de réception

Référence normative : PR #94, docs/release/COMMERCIAL-V1-GATES.md et recette existante.

- G01 : registre complet et dépendances réconciliées.
- G02 : migrations compatibles, droits historiques et tests de refus serveur.
- G03 : crédits et abonnements réconciliés, idempotence, événements désordonnés, sandbox autorisé avant tout achat réel.
- G04 : coûts estimés/confirmés et payeurs distincts; capacité mesurée, aucune promesse illimitée.
- G05 : isolation, restauration et sécurité validées indépendamment dans environnement autorisé; preuves sensibles privées.
- G06 : tests sur même SHA, parcours client, accessibilité, distribution, documentation et rollback.
- G07 : pilote limité puis décision explicite du propriétaire; pas de production sur seule foi de la CI.

Registre : SHA, commande, date, environnement, résultat observé, preuve. État tenu dans [REGISTRE-PREUVES.md](../release/REGISTRE-PREUVES.md).
