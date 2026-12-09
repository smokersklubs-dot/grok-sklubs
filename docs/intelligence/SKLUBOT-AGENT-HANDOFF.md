# SKLUBOT — Relais de développement C01–C04 / OSA04

Ce fichier est le point d'entrée de reprise pour Claude Code, Codex, ChatGPT, OpenCode, DeepSeek ou tout autre agent de développement. Il ne dépend pas d'un historique de conversation. Lire AGENTS.md en premier. Date de référence : 2026-12-09. Dépôt smokersklubs-dot/grok-sklubs ; PR #124 ; branche feature/c01-c04-competitor-integration. Base inspectée : 7e11f5f83b6038c85eb2b1ac0a2455d09c3c94a0. Les SHA ultérieurs doivent être vérifiés avant toute modification.

## 0. Mission immédiate
Continuer à coder, pas seulement produire des plans. Ne pas repartir de zéro. Ne pas installer les applications concurrentes comme services autonomes. Maintenir une branche de travail propre, enregistrer les changements réels et leur preuve. Aucun accès à la production, aucune dépense, aucune fusion forcée. Si une étape exige un accès non disponible, documenter précisément le blocage et poursuivre les tâches indépendantes. Les autres chantiers en parallèle restent propriétaires de leurs fichiers.

## 1. Démarrage reproductible
Utiliser le clone de travail autorisé de l'utilisateur, pas une copie de secrets. Exécuter depuis la racine :
```sh
git status --short --branch
git fetch origin
git log -8 --oneline origin/feature/c01-c04-competitor-integration
# Si le worktree est propre et que la branche locale existe :
git switch feature/c01-c04-competitor-integration
git pull --ff-only
git log -1 --format=%H
# Si la branche locale n'existe pas : git switch --track origin/feature/c01-c04-competitor-integration
node --version
npm --version
npm ci
```
Node >=22.13, CI Node 22. Ne pas écraser un worktree modifié, ne pas utiliser reset --hard/force push. Vérifier les PR ouvertes et les conflits de migrations avant d'écrire. Si gh est installé et authentifié : gh pr view 124 ; gh pr checks 124 ; gh pr list --state open.

Lire le code et les fichiers suivants :
- docs/intelligence/COMPETITOR-INTEGRATION-C01-C04-STATUS.md et COMPETITOR-INTEGRATION-C01-C04.md
- server/src/db.ts, migrations/index.ts, migrations/037-native-terminal-registry.ts
- server/src/competitor/terminal-registry.ts, terminal-protocol.ts, ssh-profile.ts, terminal-wire.ts, terminal-display.ts
- server/src/native-terminal.ts, native-terminal-stream.ts, routes.ts, linux.ts, scheduler.ts
- server/src/chantierrunner.ts, chantiers.ts, agent/goals.ts, agent/failures.ts, agent/session-rebuild.ts, remoteagents.ts, agent/team.ts
- web/src/components/NativeTerminalPanel.tsx, TerminalSnapshot.tsx, web/src/lib/native-terminal-stream.ts
- server/test/native-terminal-registry.test.ts, native-terminal-protocol.test.ts ; rechercher les autres tests via git ls-files '*terminal*test*' et '*chantier*test*'
- .github/workflows/ci.yml, package.json, server/package.json, docs/DEPLOIEMENT.md et docs/RECETTE.md.

## 2. État de référence — ne pas confondre code, preuve et production
- 1645a672 : migration 37, registre SQLite, exclusion entre processus partageant cette même base, observation tmux live/missing/closed, jeton d'opération et absence de rejeu automatique. Les métadonnées survivent au redémarrage, pas les processus détruits. Les opérations incertaines ou abandonnées restent bloquées, sans expiration automatique.
- Commentaire PR #124 #issuecomment-7561078574 : un test SQLite ciblé annoncé réussi par l'intervention précédente avec adaptation des imports et helpers isolés ; reproduire sur les fichiers exacts avec la commande ci-dessous avant de le considérer validé. Ce n'est pas une qualification du serveur ou de Docker.
- 4720be56 : politique opérateur 1–16 terminaux, 60–86400 secondes (4/3600 par défaut). Le présent lot aligne le panneau sur la politique serveur et expose le blocage sans déclencher de commande. Revalider i18n, build et comportement UI.
- OSA02/03 : snapshots WebSocket et OpenSSH strict via tmux ; ni SFTP ni PTY brut ni connexion réelle qualifiée.
- La CI du SHA inspecté n'a pas retourné de workflow dans la requête ; résultat non établi. PR brouillon, aucun merge ni déploiement.
- SQLite est la base native de cette branche. PostgreSQL appartient à l'orchestrateur central : ne pas inventer un deuxième ledger ou un deuxième orchestrateur.
- La vraie autorité CPU/GPU/RAM est dans CM07 PR #118, branche feature/cm07-distributed-compute. Vérifier la dernière tête, les contrats et les preuves, puis intégrer sur une branche de consolidation. Ne pas copier le ledger ou déduire une capacité à partir d'une simple télémétrie.
- Avatars : PR #84/#89/#90 et branche claude/tripo-boule-3d. Catalogue 216 portraits ≠ 216 modèles 3D terminés ; Boule 01 pilote, 17 masters restants. Préserver la DA et les préférences.

## 3. Backlog ordonné, définition de fini par lot
| Lot | Action à réaliser | Validation minimale |
|---|---|---|
| OSA04.1 | Rejouer test natif, vérifier migration 37, absence de fuite et états hors ligne, rétention | DB temporaire réelle, migration ancienne/nouvelle et restauration sauvegarde |
| OSA04.2 | Exclusion multi-hôte via autorité CM07, fencing appliqué à l'exécuteur, identifiants idempotents, opérations incertaines | Deux workers concurrents, partition réseau, ancien jeton refusé par exécuteur, aucun double effet |
| OSA04.3 | Reconnexion sûre : UI états frais/périmés, réauthentification, révocation, relecture snapshot seulement | Reconnexion navigateur, session expirée, autre compte, perte ACK sans rejeu |
| OSA04.4 | Récupération des opérations abandonnées avec preuve de quiescence et réconciliation, checkpoints durables des missions existantes | Crash avant/après effet externe, reboot, annulation, reprise au dernier checkpoint confirmé, aucun replay incertain |
| OSA04.5 | Resource Guardian CM07 admission et libération, Power Manager | CPU/RAM/GPU mesurés, saturation, PC GPU hors ligne, failover Contabo admissible seulement |
| OSA04.6 | Politique de durée, interactions idle/power, missions longues | Session et mission longue, limite et quota, arrêt demandé |
| OSA04.7 | Historique privé opt-in, chiffrement et rétention, suppression ; exclure secrets et mémoire collective | Permissions, purge, masquage, effacement propriétaire |
| OSA04.8 | SFTP natif via profil SSH autorisé, host keys, paths et quotas, transfert atomique | Hôte invalide, traversée/symlink, taille, interruption/reprise, compte étranger |
| OSA04.9 | PTY bidirectionnel réel, taille terminal, backpressure, rendu sécurisé, pas de rejeu | TUI, resize, flux massif, mobile, perte réseau, révocation |
| OSA04.10 | Qualification bout en bout et release | CI verte sur SHA exact, Android, Docker, navigateur, sécurité, staging Coolify, backup/rollback vérifiés |

Autres lots C01–C04 : terminer supervision, travail Git/SSH isolé (vrai worktree si utile, clone actuel n'en est pas un), collaboration durable et ACP, Chief of Staff (objectifs, délégation, qualité, reporting), avatars réels et Studio unifié. Conserver intégration native, contrôle propriétaire et cohérence des PR. Ne pas annoncer C01–C04 final tant que les neuf étapes ne sont pas prouvées.

## 4. Points sensibles à auditer avant d'ajouter la récupération
Le registre garde une ligne même après un crash. Ne jamais effacer sur simple âge ou expiration : le processus Docker peut encore agir. Définir preuve de quiescence de l'exécuteur, état d'effet inconnu, identité de worker et fencing effectivement vérifié au point de mutation. Tant que ce protocole n'existe pas, récupération opérateur hors ligne seulement : arrêter tous les workers concernés, vérifier absence d'opération Docker active, réconcilier tmux, sauvegarder la DB, retirer uniquement le verrou identifié par bot_id/user_id/token. Aucun endpoint public de déverrouillage aveugle.
Auditer le cas où le résultat de mutation est réussi mais la réponse HTTP/WS ou la mise à jour des métadonnées échoue ; ne pas assimiler une absence de réponse à une non-exécution. Auditer aussi la révocation d'un profil SSH pendant une session, le nettoyage des buffers, l'autorisation au dernier moment, l'isolation du bot et le redémarrage de l'allocateur. Une session hors ligne reste inconnue, pas supprimée. Le verrou SQLite n'est pas distribué entre hôtes indépendants.

## 5. Commandes de qualification
Exécuter uniquement dans clone/dev avec DB et volumes de test, jamais avec DB de production. Vérifier la configuration de test et les garde-fous du dépôt.
```sh
npm exec -w server -- tsx --test --test-timeout=120000 test/native-terminal-registry.test.ts test/native-terminal-protocol.test.ts
npm run typecheck
npm run check:docs
npm run check:i18n
npm run check:size
npm run build
npm test
npm run computer:build
# Avec prérequis CI installés et environnement de test :
SKLUBOT_REQUIRE_DOCKER=1 SKLUBOT_REQUIRE_BROWSER=1 SKLUBOT_REQUIRE_TOOLS=1 npm run test -w server
npm run qa --prefix mobile
```
Reproduire les étapes exactes de .github/workflows/ci.yml et du workflow Android ; ne pas désactiver les exigences CI ou traiter les skips comme des succès. Docker, SSH de test à clé limitée, GPU physique et Coolify staging doivent être réellement disponibles pour leurs qualifications. Exécuter les scénarios du fichier STATUS, dont arrêt/restart, perte GPU, bascule, interruption SSH, concurrence et accès inter-compte. Pas de nouvelle API payante. Les anciennes versions refusent une DB migrée : sauvegarde et stratégie de rollback explicites, ne jamais restaurer une vieille DB sans examiner la perte des écritures récentes.

## 6. Règles de relais et reporting
Après chaque lot, compléter le STATUS avec date, SHA, fichiers, call sites, tests exacts et leurs sorties, hypothèses, limites, prochain lot. Publier sur branche de travail, vérifier la tête distante, écrire un commentaire PR si utile. Utiliser uniquement des résultats vérifiés ; pas de test inventé. Ne jamais exposer de secrets ni utiliser des données SKLUBS pour Deep Scanner / mémoire collective ; espace privé séparé uniquement avec autorisation explicite. Respecter les licences et mentions.
Livraison commerciale = services réels, interface accessible fidèle à la DA, reprise vérifiée, sécurité, CI/Android/build et tests réels verts, staging, sauvegarde/rollback et autorisation de mise en production. Aucun merge ni déploiement prématuré.


## 7. Dernier lot de reprise — après 3bdbe425
Les listes bloquées/hors ligne/indisponibles exposent des métadonnées historiques avec metadataStale=true (pas une preuve de session active). Le registre snapshot est filtré par propriétaire et bot. Capture et saisie des sessions SSH identifiées vérifient la présence du profil courant ; la fermeture reste possible. La révocation complète (profil modifié sous le même ID, sessions anciennes non identifiées, terminaison effective) reste à réaliser. Le panneau se remonte lors d'un changement de bot et les captures après démontage sont bloquées. Vérifier la CI et reproduire le test SQLite étendu, puis traiter OSA04.4 avec preuve de quiescence. Le studio natif de C01–C04.7 est désormais codé ; voir UNIFIED-STUDIO-RECEPTION.md, sans présumer de la qualification réelle.


## 8. Consolidated migration lineage and SSH launch binding
Baseline 981fd97: PR #124 91 commits, PR #118 head 6960911, both non-mergeable; no workflow runs returned for exact heads. Migration 37 is now member prefs, native terminal registry is 39; agent ask receipts/recovery are 40/41. This tranche appends 42 for launch provenance. Review current lineage before further migrations; do not reuse draft numbers. Terminal launch records before Docker, captures/inputs refuse unknown or changed profile endpoint/principal, WebSocket closes on 403/404. Existing sessions without binding must be closed/recreated; no blind replay. Remaining: real remote key revocation and process termination, CM07 physical fencing/reservations, recovery proof, SFTP/PTY, 3D consolidation and full release qualification. No production access. See STATUS for details.


## 9. Final Integration — synchronisation de main dans la PR #124
Parents : branche C01–C04 `ddd3870a665e7f1512b7ad13c2869a52f42b22e6`, main `3e18bb9b47fe417fd266e31463360981a3425722` ; ancêtre commun 4c7efd7c846d13089e9d7aeefcf8090b4f197362. Inventaire par arbres Git complets non tronqués : 122 chemins de main modifiés uniquement côté main, copiés avec leurs blobs/modes/suppressions exacts ; validation de l'arbre intermédiaire sans différence inattendue. Huit chemins modifiés des deux côtés : agent/loop.ts, agent/tools.ts, migrations/index.ts, routes.ts, store.ts, DetailsPanel.tsx, i18n/en.ts et fr.ts. Fusion à trois versions des modifications de lignes non chevauchantes avec vérification de reconstruction des deux versions ; les deux ajouts de migrations 37/38 de main sont déjà inclus dans la branche (conservation de la migration 43 Creative et des migrations précédentes). Pour les insertions au même emplacement des dictionnaires, union des clés disjointes, vérification des occurrences et parité des 9021 clés détectées FR/EN. Sept fichiers changent par rapport à l'arbre intermédiaire, migrations/index.ts reste identique à la branche. Ceci est une résolution de contenu, pas une preuve de compilation ou de validité sémantique.
Le commit de consolidation a deux parents et ne modifie que la branche de travail. Aucun merge dans main. Vérifier la tête distante, compiler et qualifier tous les changements ensemble avant livraison.
CM07 PR #118 : tête 696091171579c3402866b10b223814b4ae79c6e2, base actuelle release/product-master 695000f15dbdae097832f761b4c213fba19e16d6, ancêtre 621bf77eb6829d5abe26386e8167fe93bb04e5d0. Comparaison : 68 commits côté feature, 132 côté base ; sept chemins modifiés des deux côtés (.github/workflows/ci.yml, server/src/agent/tools.ts, server/src/migrations/index.ts, server/src/shared.ts, web/src/rich-response/DiagramView.tsx, decision-advanced.ts, spreadsheet-io.ts). À consolider séparément en respectant les migrations et le Resource Guardian ; pas de copie aveugle ou d'intégration de l'autorité distribuée annoncée ici.
Critères encore ouverts : CI générale/Android sur la nouvelle tête, migrations et restauration, tests de reprise/fencing, arrêt SSH réel, SFTP/PTY, raccordements CM07, 3D, GPU et Coolify staging. Aucune dépense ni exécution sur production.


## 10. OSA04 — confirmation effective de création et fermeture
Branche de suivi feature/osa04-terminal-confirmation, basée sur a3e7a371704a811bef88ed27b7fdeba0e60b1f43, créée séparément pour préserver les CI actives de la PR #124. Après new-session ou kill-session, le terminal relit réellement l'inventaire tmux ; seul cet inventaire confirme la présence/absence. Si la lecture échoue ou contredit l'effet attendu, réponse 409 et verrou persistant conservé, aucun rejeu. Ce n'est pas une preuve d'arrêt des processus distants SSH. Trois tests ciblés exécutés sur Node 22.16.0, 3 pass/0 fail/0 skip, avec inventaires simulés ; blobs locaux a0aebd9d1b3916ef1e599bc434007aa2b40eb234 et 163678ae43a9a6ccd77ba1e7a0afa6db7c7bfaa0, résolution .js par lien vers .ts. Commande node --experimental-strip-types --test test/native-terminal-confirmation.test.ts. Aucun test Docker, SSH réel ou build dans ce banc. Après CI de #124, intégrer ce lot sur branche de travail et exécuter tests intégrés ; pas de fusion main, déploiement ou dépense. CM07, récupération multi-hôte, SFTP/PTY, 3D et matériel restent ouverts.


## 11. Qualification Docker terminal (lot indépendant)
Le test server/test/native-terminal-docker.test.ts utilise le vrai tmux de l'image sklubot-desktop dans un conteneur éphémère, sans réseau ni volume, borné CPU/RAM/PID. Il exerce les arguments de production, la saisie littérale avec Enter explicite, la séparation de deux sessions et la confirmation de fermeture. En CI SKLUBOT_REQUIRE_DOCKER=1, l'absence de Docker ou de l'image est une erreur et non un succès ignoré. Test ajouté mais non exécuté sur Docker dans cette intervention (Docker et tmux indisponibles). Les trois tests unitaires de confirmation ont été reproduits réellement sur Node 22.16.0, 3 pass/0 fail/0 skip, avec les deux empreintes Git a0aebd9d1b3916ef1e599bc434007aa2b40eb234 et 163678ae43a9a6ccd77ba1e7a0afa6db7c7bfaa0 vérifiées avant exécution. Le test Docker ne couvre pas encore le serveur HTTP/WS ou la terminaison SSH distante. Intégrer après CI #124 ; aucune production ni dépense nouvelle.
CM07: tête b85441a7, runtime créatif actuel déjà doté d'une réservation privée Unix, du registre de workers et de recoverInterrupted(), mais son profil central est exclusivement contabo-linux CPU=1/RAM=2048, GPU=0. Ne pas utiliser cette autorité de profil créatif comme une autorisation générique de terminal ou de machine distante. Il faut un raccordement explicite au contrat d'exécution/fencing central, une preuve de quiescence et des tests réels. Conservation des branches de travail, pas de fusion main.


## 12. CI server recovery follow-up — 2026-12-09
PR #124 commit a3e7a371: GitHub CI 48417526353, server job 148709776953: 2561 pass / 14 fail / 5 skipped; browser and mobile jobs passed, Android 48417526334 passed. The failure groups are missing delivery FR messages, terminal API translations, route isolation fixtures/command route inventory (both hosted and self-hosted), DATA_DIR guard and Wave 9 expecting an automatic handoff after a completed external action. Main feature branch bb53bfefecc57598655bfbac63b9e66104a99b82 contains the first nine-file correction and CI 48425202517 is in progress. This follow-up combines that exact commit with the isolated terminal confirmation/Docker test branch 83afd36f (no overlap in changed paths) and updates Wave 9 to assert the actual safety contract: durable waiting incident, no automatic retry/fallback/handoff, no duplicate execution after Codex reports a completed command and disconnects. The production recovery policy is unchanged. The updated Wave 9 and Docker integration tests have not been executed in this intervention; run the full suite and do not weaken failure assertions. CM07 latest observed head 98e6fb11a4672595b064a5cd651edb405753e4c9, CI pending. Neither branch is a release certificate. No main merge, deployment, paid calls or physical-machine access.


## 13. Qualification green and complete terminal inventory
PR #152 head 941c2f6b133ea309a74d51e87f32b6843537ec78: CI 48426291229 success, Android 48426291339 success. Server job 148740676608: 2579 pass/0 fail/5 skipped out of 2584. Actual disposable tmux Docker test and Wave9 non-replay test passed. The previous 14 server failures are resolved at this exact head. The browser/mobile jobs in the general CI passed. Incorporate the qualified history into #124 by fast-forward only (expected old head bb53bfefecc57598655bfbac63b9e66104a99b82), not main. Additional small corrective change: terminal inventory uses existing Docker output sink rather than the tail-only output buffer; bounded at 96000 bytes, overflow or incomplete read never certifies closure. Three tests actually executed in isolated Node v22.16.0 with synthetic executor callbacks, 3 pass/0 fail/0 skip. Local helper blob cb0d04669adae77e25a5e89f043d21ff223545d1; test blob 93c72a9de8b1f12b4b633c761af81ec1c9d27b7b; .js symlink to exact .ts source. Requalify the new head: previous green CI does not qualify this change or its real Docker integration. No physical machine, SSH/SFTP or full PTY qualification, no Guardian binding, no deployment, no main merge or new spend.


## 14. Release qualification — eliminate missing-prerequisite skips
Baseline 828d785357cea34bb83cb038bb2920e1ccb09d0a. Previous PR #152 server qualification: 2579 passed/0 failed/5 skipped; web 356 passed/0 failed/2 skipped. The five server skips were real Xvnc screen resize, pacing (NumPy), two reframe analyses (NumPy), and real export (Python websocket). Two web skips were ffmpeg follow editor and real Docker touch. Use existing runtime tools on disposable GitHub runner only; no runtime dependencies or production provisioning changed. Build the already existing desktop image before web tests, install existing media/X11 prerequisites, use /usr/bin/python3 for studio tests, enforce existing mustRun guards for all seven tests. Do not waive failures or infer physical owner-machine validation. The new CI is the qualification; no local run or production access. Parent #124 CI must be preserved; separate follow-up branch until qualified. No main merge, deployment, interface change or new paid resources.
