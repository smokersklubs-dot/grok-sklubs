# Balayage ligne par ligne : AUDIT-CLAUDE-BUGHUNTER (elementalsouls/Claude-BugHunter) — usage défensif seulement

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de Claude-BugHunter n'a pas été ouvert : tout vient de `AUDIT-CLAUDE-BUGHUNTER.md` et du code de Sklubot tel qu'il est aujourd'hui. Comme l'audit, ce balayage ne parle que de contrôles **sur l'instance Sklubot du propriétaire**, jamais de tests sur des tiers.

**Résumé.** Tableau 1 : j'ai relu les **5 lignes** PARTIEL (3) ou MANQUANT (2), puis les points « À faire » qui n'ont pas de ligne (n° 2, 3, 4, 6, 7, 8) et l'écart n° 1 (même chose que le n° 2) : **11 éléments, 9 FAIT, 2 PARTIEL, 0 MANQUE, 0 ÉCARTÉ**. Le tableau 2 n'a pas de colonne de statut ; ses **32 lignes « IDÉE (défensive) »** ont été balayées à part (§ 1 bis) : **19 FAIT, 4 PARTIEL, 1 MANQUE, 8 non vérifiés** (voir « Doutes »). Les 51 lignes « NON » (compétences offensives) sont écartées exprès.

En clair : le gros est fait et testé — banc de tests d'injection (pages, documents, e-mails piégés), règle « pas de test de sécurité sur un système qui n'est pas à toi » avec hôtes autorisés par bot, alerte à l'import d'une compétence offensive, sessions coupées au changement de mot de passe, limite par adresse IP, pas de fichiers `.map` publiés, grille de tri des rapports de faille. Il reste surtout la relecture outillée des workflows CI et des dépendances, et quelques idées défensives jamais vérifiées une à une.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| T1 « Revue des workflows CI » (l. 50), à faire n° 5, T2 `hunt-cicd` | Les automatismes GitHub du projet ne peuvent pas être détournés | Droits en lecture seule (`permissions: contents: read`, `.github/workflows/ci.yml:12`), pas de `pull_request_target` | Actions tierces épinglées par étiquette (`@v4`, `reactivecircus/android-emulator-runner@v2`) et non par empreinte ; aucun contrôle automatique des workflows (type zizmor) | non | S |
| T1 « Éval » (l. 39) | Des exemples de faux rapports de faille pour s'entraîner à les trier | Grille de tri d'un rapport de faille pour l'administrateur (`docs/SECURITE.md:36`) | Pas de jeu de cas « faux positifs » pour vérifier la grille | non | S |

### 1 bis. Idées défensives du tableau 2 encore incomplètes

| Repère | Ce que c'est | Ce qui existe déjà | Ce qui manque exactement | Utile ? | Taille |
|---|---|---|---|---|---|
| `supply-chain-attack-recon` (l. 71) | Vérifier les dépendances de Sklubot | Téléchargements de l'image du bot vérifiés par SHA-256 (`docker/desktop/Dockerfile`) | Aucun audit des dépendances npm en CI (pas de `npm audit`, Dependabot ni OSV dans `.github`) | non | S |
| `evidence-hygiene` (l. 74) | Cacher mots de passe et données perso avant d'envoyer une capture | Masquage dans les captures de « Montre-moi » (`server/src/teachmask.ts`, `teachappmask.ts`) ; secrets retirés des textes (`redactSecrets`) | Rien ne caviarde une capture d'écran ordinaire envoyée par un bot dans le chat | peu | M |
| `hunt-nodejs` (l. 112) | Pas de « pollution de prototype » dans les fusions d'objets | Clés `__proto__`, `constructor`, `prototype` refusées dans `server/src/teammdyaml.ts:26` | Pas de revue des autres fusions d'objets JSON du serveur | non | S |
| `hunt-subdomain` (l. 130) | Vérifier les DNS des domaines personnalisés des pages publiées | Rien trouvé (grep `cname`, `custom domain` : rien d'utile) | Tout (et je n'ai pas trouvé de domaine personnalisé par page : l'idée est peut-être sans objet) | peu | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| Moteur `engine/`, CLI `cbh`, serveur MCP HackerOne, 15 commandes, registre de couverture | A-FAIRE § 4 : « Compétences offensives de Claude-BugHunter… — usage défensif seulement ». |
| Les 51 compétences « NON » du tableau 2 (recon, `hunt-*` offensifs, OSINT, rapports de bug bounty, crypto…) | Même raison (A-FAIRE § 4). |

## 3. Fait

- T1 contrôle d'origine (l. 45), T2 `hunt-csrf` → contrôle d'origine sur toutes les requêtes qui ne sont pas des GET (`server/src/routes.ts:488`) + refus des navigations intersites (`server/src/navguard.ts`)
- T1 défense contre l'injection (l. 46), à faire n° 1, T2 `hunt-llm-ai`, `hunt-rag-vector` → `server/test/injection-bench.test.ts` (7 pièges : fuite vers un autre site, e-mail, notes privées, publication, mémoire, routine, ordre dans un e-mail), clic qui mène à un autre site signalé (`server/src/agent/clickhosts.ts`, test `security-lot1.test.ts`), juge des lectures privées (`agent/privatejudge.ts`)
- T1 cartes de source (l. 49), T2 `hunt-source-leak` → `web/vite.config` `sourcemap: false`, test `security-lot1.test.ts:312` (« no source maps »)
- À faire n° 2 et écart n° 1, T2 `recon-scope-triage` → `server/src/offensive.ts` (hôtes que ce bot peut tester, vide par défaut, commande refusée sinon), test `security-lot1.test.ts:254`
- À faire n° 3 → règle `offensive-tool` à l'import (`server/src/skillscan.ts:103`)
- À faire n° 4, T2 `hunt-session`, `hunt-brute-force`, `hunt-mfa-bypass` → sessions des autres appareils coupées au changement de mot de passe (`routes.ts:1308`), limite par IP à la connexion (`routes.ts:363`) et sur le code 2FA (`twofactor.ts:268`), code 2FA pour une nouvelle adresse e-mail (test `security-lot1.test.ts:312`)
- À faire n° 6, T2 `hunt-idor` → `server/test/isolation.test.ts`, `isolation-hosted.test.ts`
- À faire n° 7, T2 `hunt-tls-network` → SPF/DKIM/DMARC dans `docs/INSTALLATION-VPS.md:177-183` et `docs/SECURITE.md:27`, signature DKIM des envois (`docs/API.md:748`)
- À faire n° 8, T2 `triage-validation` → `docs/SECURITE.md:36`
- T2 `hunt-ato`, `hunt-forgot-password` → même réponse que l'adresse existe ou non, jetons à usage unique de 30 min, tout appareil déconnecté après réinitialisation (`server/src/accountmail.ts:16-22`)
- T2 `hunt-clickjacking` → `server/src/hardening.ts:84`, `:99`, `pageFrameOptions` (`pageroutes.ts`)
- T2 `hunt-exceptional-conditions`, `hunt-file-upload` → limites de corps (`security-review.test.ts`), SVG / HTML / XHTML piégés servis sans danger (test `security-lot1.test.ts`, L37)
- T2 `hunt-k8s` → proxy de socket Docker sur un réseau `internal: true` (`docker-compose.coolify.yml:155`, `:307`)
- T2 `hunt-ssrf` → `guardedFetch` / `guardedLookup` (`server/src/net.ts`), tests `security-review.test.ts`
- T2 `hunt-websocket` → origine vérifiée sur le relais d'écran (`server/src/vnc.ts:52`)

## 4. Doutes

- Non vérifiés ligne à ligne (tableau 2) : `hunt-api-misconfig` (champs non prévus refusés par l'API), `hunt-cors` (les fichiers des pages publiées sont servis avec `access-control-allow-origin: *`, `pageroutes.ts:79`, `:116` : sans doute voulu, non jugé), `hunt-dom` (tous les `postMessage` ; `PageComment.tsx` vérifie bien la source), `hunt-host-header` (lien de réinitialisation construit depuis `publicUrl` : non retrouvé), `hunt-lfi` (`resolveInWorkspace`), `hunt-oauth` (le SDK MCP gère PKCE ; `state` non relu), `hunt-open-redirect`, `hunt-race-condition` (plafonds de dépense sous requêtes simultanées).
- À faire n° 6 : il existe des tests d'isolation, mais je n'ai pas vérifié qu'ils passent sur **toutes** les routes.
- À faire n° 3 : l'alerte existe ; je n'ai pas vérifié que les compétences signalées ne sont plus pré-cochées à l'import.
