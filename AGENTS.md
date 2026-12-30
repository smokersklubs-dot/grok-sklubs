# SKLUBOT — native integration rules

Owner direction (2026-12-09): all development, including competitor-inspired improvements and parallel feature branches, must become part of our own SKLUBOT code and product. This is a repository-wide engineering rule, not a separate feature.

## One product, one authority
- Inspect existing code, tests, and concurrent PRs first. Extend the existing implementation rather than creating duplicate schedulers, authentication, conversation stores, team systems, or UI shells.
- Use native SKLUBOT contracts and interfaces. Competitor products are references, not independently installed applications or mandatory runtime services. Prefer original implementations; when reuse is justified, verify provenance, license and dependencies and retain all required notices. Do not copy AGPL or incompatible proprietary sources into this project.
- Preserve the user's existing identity, companion designs, workflows and data. A third-party helper stays internal behind a native adapter; it must not become an alternative source of truth.
- Do not use private SKLUBS data for Deep Scanner collection/indexing or collective memory. A private SKLUBS space requires separate explicit authorization. Preserve tenant isolation, tool authorization, approvals and budget limits.
- Do not introduce paid dependencies or enable paid calls without authorization. Reuse shared resource controls and qualified existing deployment infrastructure.

## Integration targets (inspect latest branch before editing)
| Workstream | Existing native anchor |
| --- | --- |
| Missions, supervision, recovery | server/src/chantierrunner.ts, chantiers.ts, agent/goals.ts, agent/failures.ts |
| Code delivery and workspace | server/src/workboardpr.ts, computer.ts, workspaces.ts; use existing sandbox and authorization |
| Sessions, agent collaboration | server/src/agent/engine.ts, agent/session-rebuild.ts, remoteagents.ts, agent/team.ts |
| Teams, roles, chief of staff | server/src/workboardroles.ts, teammdimport.ts, workspaces.ts |
| Companion visuals | server/src/companions.ts, web/src/components/character/companion.tsx; coordinate current avatar PRs |
| Conversation and studios | existing server routes and web/src views; coordinate active media, creation and rich response workstreams |
| Infrastructure | current Coolify deployment, existing resource control and durable storage; do not launch a second orchestrator |

## Definition of done
A new capability is not integrated merely because its module, test or design exists. Record the native call site, authorization and data ownership, UI/API path where applicable, migrations and rollback, and tests for success, failure and isolation. Run typecheck, relevant tests and CI; distinguish written from executed tests. Report any live-provider or deployment qualification still missing. Coordinate parallel PRs before merging and never bypass failed checks. Keep incomplete changes in a draft branch. Do not treat this file as proof of integration.

## Contrat de livraison obligatoire — FINAL RELEASE (audit du 14 décembre 2026)
Demande du propriétaire, pour Claude Code, Codex, DeepSeek et tout autre agent. L'objectif est de terminer, raccorder, fiabiliser et commercialiser le périmètre V1.0, pas d'ajouter des fonctionnalités.
1. Ne jamais déclarer une fonctionnalité terminée parce que son code, sa maquette, sa dépendance ou sa PR existe.
2. Vérifier les routes actives, les feature flags, les modes locaux, les restrictions, les boutons désactivés et les fonctions simulées. Exemples relevés dans main par l'audit : `socialRemoteEnabled = () => false` (server/src/social-local-policy.ts), `registerDesignRoutes(api,{localOnly:true})` (server/src/routes.ts), « Les actions externes ne sont pas exécutées depuis ce studio » (web/src/components/WorkflowStudio.tsx).
3. Distinguer les tests écrits, exécutés, réussis et ignorés.
4. Une CI verte n'est pas une réception commerciale.
5. Pour chaque outil, vérifier le parcours utilisateur réel jusqu'au résultat final.
6. Réutiliser les moteurs existants ; aucun doublon.
7. Préserver la direction artistique originale et l'exigence Pixel Close.
8. Ne pas supprimer une protection de sécurité pour débloquer une fonctionnalité.
9. Ne pas accéder aux données privées SKLUBS Packaging ni les transférer vers une mémoire collective.
10. Ne déclarer 100 % qu'avec toutes les preuves exigées.

Échelle de maturité : 20 % architecture · 40 % moteur partiel · 60 % moteur et interface raccordés · 80 % tests fonctionnels et intégration validés · 100 % fonctionnement réel, sécurité et réception commerciale. Chaîne de validation : spécifiée → moteur → interface raccordée → action réelle → résultat vérifié → sauvegarde et réouverture → sécurité et isolation → mobile et desktop → production → validation commerciale.

Chaque rapport donne le commit exact, les tests réellement exécutés et leurs résultats, les preuves, les limites et le travail restant. Aucun résultat inventé, aucun pourcentage gonflé, aucun déploiement déclaré sans preuve. Référence de l'audit : maturité estimée 56/100.

## Reprise multi-agent
Pour C01–C04 / OSA04, lire [le point de reprise](docs/intelligence/SKLUBOT-AGENT-HANDOFF.md) puis le fichier STATUS référencé. Actualiser la tête Git avant chaque lot, exécuter les tests réellement et documenter les preuves. Ce guide n'est pas une certification de production.


## Reprise prioritaire — SKLUBOT V1.0 FINAL RELEASE

Mandat de reprise du 12 décembre 2026 : avant toute modification FIN03, lire [le handoff Codex complet](docs/release/CODEX-FINAL-RELEASE-HANDOFF.md), [le registre des gates](docs/release/CODEX-FINAL-RELEASE-STATUS.json) et [le dossier maître](docs/release/FINAL-RELEASE-V1-MASTER.md). Réconcilier la PR #166 avec le main courant et la PR #167 déjà fusionnée. Le catalogue de livraison est celui des 177 identifiants historiques, avec 2 832 boucles essentielles et 18 bonus du Cœur menthe. Les autres variantes ne sont pas un objectif V1.0. Ne rien régénérer, redessiner ou dupliquer. Vérifier les fichiers et les environnements réels, exécuter les gates autorisés et publier les preuves, sans fusion main ni production implicite. Ne pas traiter les états historiques comme une preuve du commit courant. En cas d'accès indisponible, poursuivre les travaux indépendants et consigner le blocage exact.

## Claude ↔ Codex coordination (owner request, 13 Dec 2026)

- **Codex · 17 Dec 2026** · [Draft #322](https://github.com/smokersklubs-dot/grok-sklubs/pull/322) integrates #320, #318, #317, #319, #305 and #310. See [recette V1](docs/release/RECETTE-V1-2026-12-17.md) for SHAs, tests and open gates. Coordinate these branches before merging. Production has not been changed.
The owner asked Claude and Codex to work together on the same release. Read this before starting a task; update it when you take or finish one.
- **Codex · 30 Dec 2026 · #391 CI follow-up** — Both CI runs on `9e1399f` fail the same web marketplace assertion (5 inline JSON literals instead of 7 after catalogue deduplication). The regression test now checks the actual localized storefront, global ID uniqueness, all seven original IDs and their exact public HTTPS addresses, including Supabase read-only; no catalogue entry, production code, CI gate or dependency is changed. Local targeted results: 13/13 web, 4/4 server catalogue/API, 3/3 marketplace Chromium (Playwright headless shell) and mail. Full CI still required; do not interrupt useful iOS runs or treat simulator/conditional gates as physical-device acceptance.
- **Codex · 30 Dec 2026 · #391 iOS runner deadline** — Job 162878907190 on `9e1399f` (Xcode 26.6 on standard macos-26-intel) built and launched Ollobu after about 89 minutes, then was cancelled during Maestro extraction at the 90-minute job cap. Artifact 18198601156 matches GitHub SHA-256 and passes both ZIP CRC checks; native app display name/ID/Live Activity extension verified, no Maestro capture. Increase only the same internal branch job cap to 120 minutes; all steps, runner choices, scenario, driver deadline, permissions and other refs unchanged. A new complete CI run is required. No signing, remote EAS, purchase or deployment.
- **Codex · 30 Dec 2026 · #391 desktop transient audit** — CI jobs 162946102593 and 162946086117 on `ed53e6a` found GHSA-4fq2-59rh-c7cw in desktop development-only transitive tar 8.1.8; local locked audit reproduced the same single moderate alert. Change only that lock entry to the minimum fixed tar 8.1.9, with registry-verified integrity, license and engines, no new dependencies. Local npm ci (ignore scripts) + the two existing exact postinstall patches, npm ls tar, typecheck, 198/198 desktop unit tests and all ten full/production lock audits passed (zero vulnerabilities). The unpatched local install's three expected patch-dependent tests failed before applying the existing patches; no tests modified. Native packaging and CI must requalify; no workflow change, audit suppression, production change or paid operation.
- **Codex · 28 Dec 2026 · #391 follow-up** — Fix the Node 22 import of the mobile mouth channel and verify the internal PR head before running both packaged Windows tests on the isolated push. Preserve the runner, application and consent assertions, the original PR checks and the store voice restriction. See docs/release/OLLOBU-FIN-14-17.md.
- **Codex · 28 Dec 2026 · FIN-14 to FIN-17 · #391** — Ollobu public labels, mobile call lifecycle, companion playback and locked Apple tooling. Keep existing application IDs, consent, relay protections, original artwork, CI checks and store restrictions. No deployment, signature or remote EAS. See docs/release/OLLOBU-FIN-14-17.md for evidence and outstanding checks.
- **Codex · 28 Dec 2026 · PR #391 only**: owner-authorized iOS runner-capacity fallback (standard Intel for this PR, ARM64 remains default elsewhere) and unsigned EAS simulator profile. Preserve all GitHub iOS gates and existing EAS store profiles. Job 161573468192 reached the 60-minute cap during Maestro installation after launching the app. Only the internal #391 Intel PR job gets 90 minutes. All test limits remain unchanged. Coordinate with Claude's iOS store work and consolidated PR #473 through #391; do not change those branches. No Expo remote submission/build without verified free quota and authorized project/source transfer; no signing, merge or deployment. CI and physical iPhone acceptance remain separate.
- **Pixel Close screens are the release screens.** Since PR « Écrans finis », `App.tsx` mounts KnowledgeView, AgentsView and AppsView with no build flag, `destinations.css` loads in every build, and mission / création cards open MissionPage / CreationPage. Do not reintroduce `VITE_FIN03_PIXEL_CLOSE_CANDIDATE`.
- **The six owner mockups are normative** (docs/product/FINAL-PIXEL-CLOSE-OWNER-ACCEPTANCE.md): the screens must match them, not be redesigned. The reference PNGs are still not in the repository; whoever receives them imports them with their SHA-256 and compares with scripts/pixel_close.py at 1320 × 826.
- **Claude** (branch `claude/trusting-knuth-awqogb`): web UI defects from the 13 Dec audit (Design / Developer Studio addresses, vocabulary, English strings, capacity gauge), desktop releases, dependency security, iOS store readiness.
- **Codex**: the open release PRs it already drives (#166 official companions, #169 LIVE01). Claude does not push to those branches; a defect found there is reported as a PR comment.
- One open PR per agent at a time; no merge without the owner's explicit order.
- **Navigation crash-resume lot** (13 Dec 2026, feature/reprise-navigation-crash). Claude Code and Codex implemented and tested subscription navigation recovery and bounded link discovery. See docs/AUTONOMIE-NAVIGATION.md. CPU recovery is excluded from this release pending a reliable final report.
- **Voice streaming / iPhone qualification** (14 Dec 2026, `fix/voice-streaming-fr`): scoped candidate for the existing voice pipeline, progressive PCM/WAV transport and gated Apple adapter. See [French qualification](docs/voice/FR-VOICE-QUALIFICATION.md) and [iPhone qualification](mobile/modules/sklubot-voice/IOS-QUALIFICATION.md). Keep physical audio, provider latency, model training and commercial readiness unverified until their actual evidence exists; do not activate the iOS gate from JavaScript or merge this candidate implicitly.

- **Internal voice engine candidate** (14 Dec 2026, `fix/voice-streaming-fr`, PR #227): reconciles the native OmniVoice work from PR #229 with the existing progressive audio pipeline. Pocket TTS is the commercial-compatible CPU candidate with private clones and native streaming; OmniVoice weights are CC-BY-NC and remain a disabled non-commercial lab. Native `voice_prep` adds bounded multivoice candidates; the existing Evaluation Centre imports local voice reports. See [implementation](docs/voice/INTERNAL-VOICE-ENGINE.md) and [validation](docs/voice/IMPLEMENTATION-VALIDATION.md). Real model loading, personal-voice auditions, physical iPhone timing, full cost reservations and production rollout remain separate evidence gates. No implicit merge, deployment, model download or training.


## Universal human use cases — UAI (owner mandate, 15 Dec 2026)

Every real-life situation provided by the owner or a user is a reusable SKLUBOT acceptance scenario, never a request to create person-specific product logic. Read [the universal case protocol and UAI-02 qualification plan](docs/intelligence/UAI-UNIVERSAL-USE-CASES.md) before starting related work.

- Anonymize the scenario; extract generalized intentions, constraints, human/agent tasks, triggers, dependencies, permissions, expected results, continuity and verification. Keep personal data and connection credentials private and tenant-isolated. Do not collect SKLUBS data into Deep Scanner or collective memory.
- Inspect and extend the same native mission, routine, scheduler, memory, supervision, workflow and connector contracts. Exercise transferable roles and configurable providers; no personal, industry, account or provider hardcoding in the shared product, no parallel engine, no required new UI. Integrations private by design remain private.
- Add a reproducible UAI case or deduplicate into an existing one; link to B01–B12 and existing release gates. Test nominal execution, waiting, interruption, correction, isolation, approval, budget, Stop, recovery, no duplicates and independently verified results; rerun prior cases.
- A missing provider is an explicit capability gap, not evidence that the whole engine is broken. Do not expand the frozen V1 scope without owner arbitration; improve reusable execution of authorized tasks first.
- For any authorized mission, select the appropriate existing execution surface: official API/MCP, read-only Agent Reach, the bot's Linux/browser, the owner's paired and consented computer via SKLUBOT Relay, or a permitted mobile/SSH device. The owner computer is a first-class option, not an unrestricted grant: verify assigned device, active permissions, local consent, Stop and application/network restrictions. Missing API alone must not end a feasible authorized task; never bypass a refusal, platform restriction or private-data boundary through another surface. See UAI-02 §4 bis.
- Distinguish specification from implementation and actual measurement. Publish the exact candidate SHA and proof, limits, and executed vs unexecuted tests; never claim completion from a plan. Coordinate parallel PRs, preserve original DA, and do not merge/deploy or incur costs without authorization.

- **Contrôle informatique à faible latence (15 décembre, candidat `feature/native-live-computer`)** : prolonge UAI-02 et Relais natif; ne pas créer un autre moteur, ne pas modifier la DA. Observation anticipée après action, opt-in, et clôture des courses Stop/session/règles. Reprise et gates dans [COMPUTER-INTELLIGENCE](docs/intelligence/COMPUTER-INTELLIGENCE.md). Coordonner avec voix interne et release; aucune activation/production implicite.

- **PR #254, lot 4 sur `feature/native-live-computer`** — Lire [COMPUTER-INTELLIGENCE](docs/intelligence/COMPUTER-INTELLIGENCE.md). Annotations dans le Relais web, suivi visuel et transcription progressive en lecture seule. Description facultative via le modèle visuel local avec accord distinct, sans outil. Les corrections vocales confirmées passent par la file native. Stop conserve les missions en attente. Tester les appareils, les modèles, les latences et le retour arrière avant activation. Coordonner avec #227 et UAI-02.

## Compagnons et évolution · 20 décembre 2026

Codex intègre la méthode d’agent de la PR #359 sur `codex/compagnons-evolution`. Voir [les parcours de contrôle](docs/intelligence/COMPANION-EVOLUTION.md). Le profil reste réservé au propriétaire. Aucune proposition de règle ne vaut autorisation d’action. Les compteurs décrivent des événements du produit, sans mesure psychologique ou transfert de leçons privées.

Codex poursuit sur `codex/compagnons-preuves` à partir de la fusion #360. Voir [les contrôles de fiabilité](docs/intelligence/COMPANION-EVOLUTION.md#fiabilité-des-réponses-et-des-actions). L’approbation du propriétaire, la lecture de la source, la sauvegarde et la relecture par un autre compagnon sont quatre événements distincts. Un passage réussi sur modèle local ne qualifie ni la passerelle distante ni la commercialisation.

## Méthode de correction : leçons de la voix · 21 décembre 2026

Ces leçons viennent d'une correction réelle : dictée et appel sur iPhone en préprod (PR #364, #367, puis la voix de préprod de Codex). Elles valent pour Claude, Codex et toute autre session.

1. **Partir de la preuve du propriétaire.** Lire sa capture comme un indice : un texte sans ponctuation montrait que la reconnaissance du navigateur écrivait, pas Whisper. Demander une capture quand elle manque.
2. **Trouver la cause racine avant de corriger l'écran.** Ici, la préprod n'avait aucun service de voix (`VOICE_LOCAL: "0"`). Une vérification en lecture seule par la session qui a l'accès (Coolify) passe avant une correction d'interface.
3. **Reproduire l'appareil réel.** Utiliser un profil téléphone, un faux micro (`--use-fake-device-for-media-stream`) et des doubles fidèles des défauts connus, par exemple une reconnaissance Safari qui ne donne jamais de résultat final (`web/scripts/call-settle.test.mjs`). Le défaut entre ensuite dans les tests du projet, pas seulement dans un script à côté.
4. **Un changement d'infrastructure par déploiement.** Whisper rapide, Kokoro et de nouveaux services déployés ensemble ont fait échouer la préprod sans journal lisible. Les mêmes changements, un par un, ont réussi. Vérifier entre chaque étape.
5. **Vérifier ce qui tourne réellement.** Après un déploiement, comparer le commit de `/api/health` avec les changements attendus (`git merge-base --is-ancestor <merge> <commit déployé>`). Ce contrôle a révélé qu'il manquait #367.
6. **Préprod = prod.** `scripts/intelligence/voice-parity.test.mjs` échoue si la préprod n'a pas la même voix que la prod, ou si une adresse de voix ne vise aucun service. Étendre ce type de garde-fou à toute configuration qui diverge entre environnements.
7. **Comparer aux maquettes avant de changer un look.** Fournir des captures avant/après aux mêmes données, sur PC et sur téléphone (exemple : PR #366 face aux maquettes Higgsfield). Le propriétaire choisit ; un changement de style n'entre pas sans son accord.
8. **Dire ce qui n'est pas prouvé.** Un essai simulé n'est pas un essai sur un vrai iPhone. Annoncer séparément ce qui est codé, ce qui est testé hors ligne et ce qui est vérifié sur l'appareil ou en préprod.
9. **Interaction claire pour un non-développeur.** Un appui commence, un appui finit. Tout enregistrement montre un retour visible (vagues, chrono, ce qui va se passer). Ne jamais imposer de garder le doigt appuyé.

## Compagnons · recette isolée du 21 décembre 2026

Codex intervient sur `codex/compagnons-preprod-177`, issue de `claude/candidat-livraison` au commit `91e737c5cf8a2ec9d58846e0e17ed08d9e314fd7`. Voir [la vérification du volume de recette](docs/COMPAGNONS.md#volume-des-animations-en-préproduction). Conserver le montage en lecture seule et les quatre compagnons embarqués. La branche de transfert temporaire ne fait partie ni de cette branche ni du produit. Ne pas fusionner la branche de recette dans main.

- **Terminal Engine · 22 December 2026 (`codex/ollobu-terminal-engine-20261222`)**: consolidate existing owner Linux terminal routes at the computer-job router, connect Developer Studio routes, forward opt-in settings, serialize WebSocket observation/input without replay, observe bounded sessions on restart, launch installed fixed coding CLIs and display owner-only companion job logs. See [Terminal Engine](docs/intelligence/OLLObu-TERMINAL-ENGINE.md) for proof, residual gates and safe deployment. Local owner-only Windows ConPTY added behind the native desktop menu; no remote bot shell bypass. Lock audit remediation candidate and dedicated Linux/Windows qualification jobs added. Coordinate PR #365 (recette access); keep incomplete work in a draft. Do not enable Docker access in preprod using production resources.

- **Terminal Engine #377 — 22 Dec 2026 follow-up:** CI on `7f94c54` exposed four untranslated API refusals (36 missing locale entries), corrected only in the existing server dictionaries; no route, authorization or test weakening. Full language regression, typecheck and CI must be rerun before any receipt or deployment. iOS simulator was cancelled with unavailable logs; do not infer a code defect. No live changes.

- **Terminal Engine #377 — paquet Windows** : Codex ajoute uniquement la qualification de l'exécutable Electron empaqueté (menu natif, xterm, CMD/PowerShell, sortie réelle, Stop et PID). Test limité aux runners Windows GitHub hébergés pour les PR internes, sans modification du code produit ni secrets. Relance macOS ciblée ; réception physique et fusion restent soumises aux preuves. Aucun déploiement ni tag.

- **Terminal Engine #377 — coordination avec main** : candidat réconcilié avec `0089054` en conservant les correctifs de sécurité, quotas, confidentialité, tests et traductions de main, ainsi que l'acceptation Windows empaquetée de `25b2fa2`. Deux conflits résolus sans suppression de tests; contrôle local de syntaxe TypeScript/YAML et intégrité des objets Git; qualification CI complète requise sur la nouvelle tête. Aucune fusion vers main, aucun déploiement, aucune modification de protection.
