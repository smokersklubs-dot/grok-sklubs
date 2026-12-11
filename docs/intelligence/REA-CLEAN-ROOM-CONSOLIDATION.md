# REA — programme de réimplémentation indépendante et consolidation C01–C04
Décision propriétaire du 9 décembre 2026 : appliquer le processus REA/salle blanche à chaque outil concurrent, sans reconstruire ce que SKLUBOT sait déjà faire. Baseline PR #124, 509b3e57a7c27ea8297fac548e759a77d19e3947. Complément à FINAL-MASTER-C01-C04.4-TO-C04.9.md et AGENTS.md.

## Processus obligatoire
A. Analyste distinct : utiliser uniquement documentation publique, standards et démonstrations autorisées. Pour chaque comportement, consigner URL/date/version, scénario observé, données synthétiques, entrées/sorties, erreurs et limites. Ne pas contourner accès ni licences. Distinguer comportement observé et exigence proposée par SKLUBOT.
B. Spécificateur : transmettre exclusivement contrats fonctionnels abstraits et critères de réception, sans code, assets, prompts privés, traces internes, secrets ou données personnelles. Noms, graphismes et ergonomie propres à SKLUBOT.
C. Développeur indépendant (DeepSeek REA, Claude Code ou Codex) : n'accède pas aux sources concurrentes pour ce lot ; lire uniquement le contrat fonctionnel validé et les moteurs natifs. Étendre l'existant. Les imports déjà autorisés MIT/Apache restent isolés, documentés et soumis à audit ; ne pas les présenter comme du code salle blanche.
D. Reviewer distinct : contrôle provenance, dépendances, licences, absence de copie non autorisée, tests et comportements. Archiver les références et preuves. Une procédure salle blanche n'est pas une garantie juridique.
E. Réception : aucun statut intégré sans call site natif, autorisations, persistance, tests exécutés et preuve de fonctionnement. Ne pas confondre proposition, observation, implémentation et qualification. Aucune nouvelle dépense.

## Registre de lots — critères proposés, à valider par observation publique
| ID | Référence | Point d'ancrage natif | Delta à qualifier / construire | Test de réception |
| --- | --- | --- | --- | --- |
| REA01 | Timon | chantierrunner, scheduler, agent/failures | dispatch, reprise, contrôle qualité, états et dépendances | 3 agents concurrents, tâche bloquée, correction, aucun double effet |
| REA02 | Orca | workboardpr, native-terminal, Linux sandbox | worktree ou équivalent validé, SSH, PTY persistant, diff et revue | deux tâches sur un repo, coupure SSH, reprise sans replay, publication sans force |
| REA03 | OpenBot | remoteagents, agent/team, session-rebuild | contrats ACP, échanges, ACK, checkpoints, reprise, CLI | perte ACK, annulation, restart, messages étrangers refusés |
| REA04 | OpenMausBot | command, chief-of-staff, chief-strategy | objectifs, hiérarchie, équipes, rapports et délégation | objectif multi-départements, revue distincte, permissions et échéances |
| REA05 | Compagnons / interfaces publiques | characterState, botState, UnifiedStudio, branche Tripo | 18 masters 3D, 12 couleurs, réactions et événements réels | 216 choix, GPU/mobile, états réels et fallback |
| REA06 | Autres références OSA / studios / connecteurs | moteurs existants, PR #118 et branches associées | n8n/Postiz, ressources, création, terminal et outils natifs selon FINAL MASTER | vrais contrats et intégration E2E, aucun service factice |

Ce tableau est un backlog SKLUBOT, pas une affirmation de fonctionnalités observées ou d'accès aux applications concurrentes. Pour chaque nouvel outil, appliquer le même registre avant intégration. Ne pas importer de nouvelles sources concurrentes dans ce lot.

## Consolidation
1. Cartographier les PR actives, leurs bases et migrations ; branche de consolidation commune seulement après revue. Préserver les travaux concurrents.
2. REA01/03 : finaliser contrats de mission et transport, messages durables, idempotence, droits par compte et reprise des actions certaines. Réutiliser ordonnanceur et stockage natifs. Pas de rejeu d'un effet incertain.
3. REA02 : qualifier migration 37 et verrou partagé ; terminer identité de profil SSH, révocation, SFTP et vrai PTY. Pas de second registre.
4. REA04/06 : relier le Resource Guardian de #118, Chief of Staff, objectifs et rapports ; aucun ledger parallèle. Tests de capacité réelle avant admission.
5. REA05/06 : intégrer les branches 3D et studios sans changer palette, maquettes ni shell ; n8n/Postiz réels avec droits et audit.
6. CI, sécurité, tests physiques et staging Coolify ; ne fusionner/déployer qu'après réception et coordination. Les données privées SKLUBS restent exclues du Deep Scanner et de toute mémoire collective ; espace privé uniquement sur autorisation distincte.

## Première correction native de ce lot
Validation ACP JSON-RPC : distinguer requête/notification et réponse, refuser paramètres scalaires/nuls, méthode non textuelle et erreur sans code entier/message textuel. Référence publique https://www.jsonrpc.org/specification (sections 4 et 5). Correction indépendante du validateur natif, sans nouvel import. Tests de non-régression ajoutés ; exécution et CI à établir. Le helper Apache antérieur reste inchangé. Aucun lancement réel DeepSeek ou concurrent n'est revendiqué ici.
