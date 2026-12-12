# SKLUBOT — Audit d’unification et branche livrable v1 (2026-12-12)

Branche : `release/unified-v1` (PR vers `main`).
Construction : `main` @ `0f2c5ef` (Qwen privé, choix du modèle routeur) + fusion de
`integration/fin03-functional-ui-closure` @ `db3a17d` (PR #156, elle-même empilée sur
`integration/fin03-unified-rc` @ `5bb310f`), puis intégrations sélectives énumérées au §3.

Règles : `AGENTS.md` racine — un produit, une autorité ; ancres natives existantes ;
aucun scheduler/auth/store/shell UI parallèle ; provenance et licences vérifiées
(`THIRD_PARTY_NOTICES.md`) ; définition de fini = call site natif + autorisation +
propriété des données + chemin UI/API + migrations/rollback + tests **exécutés**
(les skips ne sont pas des succès). Aucun accès production, aucune dépense, aucun
merge forcé : cette branche attend la CI complète avant tout merge dans `main`.

## 1. Constats de départ (vérifiés le 2026-12-11)

- `main` @ `0f2c5ef` : typecheck server+web vert.
- 49 PR ouvertes, 191 branches distantes. FIN03 est 918 commits au-dessus de `main`
  (ancêtre commun `fc7d1cf`, 2026-12-08) ; `main` a 29 commits absents de FIN03
  (Spec 09 #108/#109/#115, versions 1.3.0 #131, APK #132, Qwen GPU #133, modèle routeur).
- CI GitHub des candidates FIN03 : #156 rouge (server : bouche compagnon, motion
  compositeur, saut d’expression, picker Mascotte, page 390 px, tap Docker ;
  mobile : `characterLifecycle`) ; #151 et #154 verts ; #155 web-browser rouge ;
  #153 rouge (rôle : forcer les 7 tests desktop/média skippés).
- Migrations FIN03 : le registre est propre — versions 1–38 identiques à `main`, puis
  39 `native-terminal-registry`, 40 `agent-ask-receipts`, 41 `agent-ask-recovery`,
  42 `native-terminal-binding`, 43 `unified-creative-schema`,
  44 `unified-current-creative-schema`, 45 `unified-mission-schema`,
  46 `unified-social-schema`, 47 `unified-design-schema` (`lineage-guard` actif).
  Les fichiers `033-…`–`042-…` sont les briques importées par les schémas unifiés et les
  tests de lineage. Les fichiers `046-creative-director`…`052-compute-deliveries`
  (doublons blob-à-blob des 033–038) ne servent qu’à la fixture hors-ligne V52
  (`offline-v52.test.ts`) : à renommer hors série numérotée (P2 cosmétique, zéro impact runtime).

## 2. Fusion FIN03 → main (21 fichiers en conflit)

Résolution par **union**, jamais par écrasement d’un côté :
- `main` fait foi pour Qwen routeur (11/12) : `pilotModels`/`chooseModel`/`modelIds`,
  `QWEN_PRIVATE_MODELS`, `qwenModelChoices`, propagation du champ `model` (gateway + orchestrateur).
- FIN03 fait foi pour : `executionPriority` (MA03), migrations 39–47, enregistrement des
  routes workflow/social/design + mission boards, `screen-fit` en `mustRun`, clés i18n
  `finChief/finStrategy/finStudio`, section Gallery `evaluation`.
- Unions manuelles : `TurnOptions { model?, priority? }` ; appel orchestrateur
  `{ model, priority: req.executionPriority }` ; imports des routes dans `routes.ts` ;
  import `SecretFound` dans `shared.ts` (l’usage `EXTRA_SECRET_FORMATS` vit désormais
  dans `shared-secrets.ts`, import mort retiré en §4).

## 3. Disposition des 49 PR ouvertes

Méthode : `git cherry` (patch-id) + présence effective des modules dans l’arbre unifié.
FIN03 ayant recréé la plupart des commits (patchs différents, fonction équivalente),
l’équivalence de patch n’est pas l’équivalence fonctionnelle — d’où la vérification par fichiers.

### A. Intégrées par la fusion FIN03 (modules présents dans l’arbre)
#103 Product Master (ancêtre), #118 CM07 (consolidation FIN03 `8389279` ; correctifs tardifs
du 09/12 23:xxZ réconciliés partiellement — voir §5), #124 C01–C04 (ACP via `remoteagents.ts`,
terminal natif migrations 39–42, frontend natif), #128 WF01 (`workflow-draft-*`, `universal-*`,
`workflow-result-*` présents), #143 MA03 (`mission-*` présents), #145 (ancêtre des commits
de réconciliation FIN03), #150 MRI01-D (mission supervisor présent), #151 MRI01-E/F
(schémas unifiés 043/044), #154 sécurité (override `mailauth → fast-xml-parser 5.12.1` présent),
#153 CI (commit `b969a11` présent), #156 FIN03 (fusionnée).

### B. Intégrées par cherry-pick/merge sur `release/unified-v1` (exécuté)
- Merges : `qualification/fin03-companion-original-recovery` (3 commits),
  `qualification/fin03-higgsfield-original-loops` (récupération des 177 séries + bonus).
- #110 fournisseurs gratuits/SambaNova/Z.AI (2 commits), #98 lot11 (1), #135 COM01 (1, docs),
  #94 commercial readiness (3, docs), #126 audit Creative Studio (3, docs),
  #125 V001 skill vidéo (7, skills-library natif + test), #59 combineur médias (1, `kie.ts` + test).
- #153 : `3131b58` porté (ordre de préférence Chrome complet d’abord pour H.264/AAC, dans le
  `studioBrowser` unifié plus strict) ; `99a5d8d` **sauté** car HEAD contient déjà la version
  supérieure (validation `STUDIO_E2E_BROWSER` + tests dédiés) — cherry-pick vide vérifié.
- #155 (sélection volontaire, pas de fusion en bloc) : cherry-pickés `b0df743` et `6bce0e6`
  (docs d’acceptation), `4b7c899` (renderer du papier peint), `fac5b7a` (WorkBoard/dashboard
  : `WorkBoard.tsx/css`, `lib/workboard.ts`, tests — résolu `HomeView` supprimé par FIN03,
  `WorkflowStudio` gardé côté FIN03 plus complet, et son delta unique `canDiscard` porté à la main) ;
  commit dédié pour `canDiscard` + règles `.status-chip` de base (absentes de l’arbre unifié,
  utilisées par les composants Social ; le reste de `destinations.css` est supersédé par
  `xfield-unified.css`). **Sautés** : `57dd33f`/`475323cf`/`8a46c363` (destinations/CreationsView
  supersédés), `4c2a177a` (papier peint déjà présent blob-pour-blob identique + assets),
  `981ea1a1` (TeamAskMatrix supprimé par FIN03 ; sa logique askMatrix reste à re-porter dans le
  panneau unifié si besoin), `c06fb3e` (bloc FINAL RELEASE déjà verbatim dans HEAD).

### C. Déjà contenues (0 patch unique) — à fermer comme supersédées après merge
#54, #97, #99, #103.

### D. Parkées (branches conservées, hors v1 — règle « une seule UI shell native »)
- #84/#89/#90/#92 NOVA/plush 3D : maîtres 3D non terminés (HANDOFF §2) ; la v1 livre la
  récupération officielle 2D des 177 compagnons. Reprise = lot avatars 3D dédié.
- WD02 #113/#116/#117/#119/#120/#123 : éditeur Konva concurrent du Design Studio natif FIN03.
  L’idée Sharp (WD02.4) pourra être portée dans l’ancre native.
- CS01–CS05 #127/#129–#141/#144/#147–#149, #130 SM01, #111 WD01, #142 CG01 (import snap MIT
  non câblé, licence OK) : studios alternatifs ; FIN03 fournit les studios natifs ancrés.
  Les moteurs (FFmpeg, motion, LUT/tracking) se porteront par lots post-v1 dans les ancres
  natives (`server/src` créatif existant), pas par fusion de chaînes divergentes de 100–300 commits.
- #104 compagnons animés : 3 compagnons via URL de stockage ; supersédé par le manifeste FIN03
  (177 séries). Réconcilier les gestes manquants le cas échéant.
- #134 desktop 1.3.2 : divergence squash (26 patches fantômes) ; seul un bump de version,
  relève du processus de release desktop.

Après merge de `release/unified-v1` dans `main`, fermer en « superseded by unified-v1 » les PR
des groupes A/B/C ; conserver D ouvertes comme backlog de recherche, en référence à ce document.

## 4. Correctifs appliqués pendant l’unification (preuves au §6)

1. **i18n WorkBoard** : clés `cap.action.retry`, `missions.search`, `missions.filter.agent`,
   `work.filter.any`, `work.filter.clear` ajoutées en/fr (autres langues : `PartialDict`, repli EN).
2. **Rainbow compagnon borné** : `cmp-rainbow` passe de `infinite` à 3 cycles (≈ la célébration) —
   un filtre animé sans fin garde le thread principal en repaint permanent, contrairement au
   motion compositeur exigé par le test du dépôt.
3. **Tests compagnons réécrits sur le contrat actuel** : la bouche SVG mascotte est retirée par
   FIN03 (rendu compagnon officiel unique) ; le test vérifie désormais la boucle « talk » du
   compagnon animé + le meter audio réel (silences inclus). Le test de saut échantillonne depuis
   Node (plus de promesse longue dans la page), HMR désactivé dans le serveur de test, et vérifie
   l’absence de navigation. Le test du picker vérifie le contrat `TypeCards` actuel
   (compagnon officiel uniquement proposé à la création).
4. **Mobile `usePhase`** : ne dépend plus du callback de `stopAnimation` (jamais invoqué pour une
   valeur native par le mock Jest, asynchrone sur device — la boucle ne redémarrait pas après
   arrière-plan) ; la phase courante est mirroirée par listener et la boucle repart en synchrone.
5. **store-check Windows** : les chemins rapportés sont normalisés en `/` (labels de manifestes
   PrivacyInfo et chemins de fuites) — le test échouait hors Linux sur les séparateurs `\`.
6. **`shared.ts`** : import mort `EXTRA_SECRET_FORMATS` retiré (l’usage est dans `shared-secrets.ts`).
7. **Metro mobile** : `server/src` ajouté aux `watchFolders` de `mobile/metro.config.js`.
   FIN03 importait `companionFor` depuis `server/src/companions` (données pures, zéro import),
   hors du seul dossier surveillé `clientshared` — le bundle Android échouait dans
   `createBundleReleaseJsAndAssets`. Vérifié par `expo export --platform android` local
   et par le job emulator CI (vert sur la PR #157).
8. **Helpers de tests navigateur durcis** : timeouts de premier chargement portés à 90 s et HMR
   désactivé dans les serveurs Vite de test (`character-live`, `companions`) — un timeout de 30 s
   au premier test d’un fichier (transform Vite à froid) a fait échouer un run CI push alors que
   le run PR du même commit passait ; reruns locaux verts.

## 5. Migrations et rollback

Registre final 1–47 (§1), aucune migration existante modifiée, uniquement des pas additifs.
Rollback existant du dépôt : copie pré-migration (`copyBefore`, 3 copies), refus d’ouverture si
la DB est plus récente que le code (`NewerDatabaseError`), restauration depuis le backup pris
avant migration. Ne jamais rouvrir une DB v47 avec un ancien binaire sans examiner les écritures
récentes (HANDOFF §5). Le lineage est gardé par `lineage-guard` et les tests
`consolidation-migrations` / `cm07-migration-lineage` / `offline-v52`.

## 6. Preuves exécutées sur `release/unified-v1` (2026-12-11/12, machine Windows locale)

| Vérification | Résultat |
|---|---|
| `npm run typecheck` (server+web) | vert |
| `npm run build` (web vite + server tsc) | vert |
| `npm run check:size` / `check:i18n` | verts |
| Server ciblé (qwen, contabo, migrations, consolidation, isolation, combineur, skills, missions, workflow) | 173 pass / 0 fail |
| `character-live.test.mjs` (Chromium installé) | 9/9 |
| `companions.test.mjs` | 3/3 (1er passage : timeout de démarrage à froid, confirmé flake au rerun) |
| `download-page.test.mjs` (ex-#180 CI FIN03) | 6/6 |
| `touch-screen.test.mjs` | vert (15 tests affichés ok) |
| Mobile `qa` (tsc + jest + scripts store) | vert après correctifs §4.4–4.5 |
| Export Metro Android (`expo export`, `SKLUBOT_VARIANT=store`) | vert après correctif §4.7 |
| CI PR #157 (commit `9171118b`) | emulator ✓, simulator ✓, web-browser ✓, mobile ✓, security-audit ✓, contracts ✓, inventory ✓, qualification ✓, browser ✓, cm064-* ✓ ; server : run PR vert (18m49), run push rouge sur le timeout cold-start du §4.8 (corrigé) |
| Suite server complète locale | détaillée par fichiers ciblés ci-dessus ; les tests Docker/GPU/SSH skippent hors environnement dédié (gates CI/staging) |

Écrit ≠ exécuté : les tests Docker réels (`browser-*`, `desk`, `wave7/10-linux`…), GPU physique,
SSH réel et émulateurs n’ont **pas** été exécutés sur cette machine (pas de Docker) ; ils restent
des gates CI/staging. Aucun provider live (Claude/OpenAI/xAI/OpenRouter) n’a été appelé.

## 7. Reste ouvert avant production (inchangé, assumé)

Fencing physique CM07 multi-hôte + preuve de quiescence (HANDOFF §8 : intégration dédiée, pas de
copie d’autorité), SFTP natif, PTY réel bout-en-bout, profils SSH réels (clés limitées opérateur),
recouvrement multi-hôte, qualification Coolify staging + backup/rollback réels, Android/iOS
émulateurs, correctifs CM07 tardifs du 09/12 (fencing de génération de session, quotas XFS,
réservations vision liées au journal) à réconcilier dans le lot d’intégration CM07.
Le test CI #501 (tap sur vrai ordinateur Docker) reste un gate de la PR : non reproductible ici.
