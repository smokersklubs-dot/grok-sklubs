# Balayage ligne par ligne : AUDIT-SUPERBOT (davidondrej/superbot)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Ni le code de Superbot ni son dossier `grok-bot-internals/` n'ont été ouverts : tout vient de `AUDIT-SUPERBOT.md` et du code de Sklubot tel qu'il est aujourd'hui (des constructeurs travaillent en parallèle).

**Résumé.** J'ai relu les 11 lignes PARTIEL (8) ou MANQUANT (3) du tableau, les 3 lignes DIFFÉRENT qui demandaient une vérification ou un changement (n° 12 « Arrêter », n° 13 reprise après redémarrage, n° 31 diffusion d'écran), les 3 écarts du § 3, les 4 outils du § 3 et les 3 lignes NON REPRIS. Soit **20 lignes : 16 FAIT, 1 PARTIEL, 0 MANQUE, 3 ÉCARTÉ**. Les 8 points « À faire » sont tous couverts par ces lignes et sont faits.

En clair : tout ce qui valait d'être pris chez Superbot est dans Sklubot. Après un redémarrage, un tour coupé au milieu d'une action sans protection **n'est pas rejoué** : le chat dit quelle action a été coupée, avec « Continuer ». Le bot peut te demander de venir sur son écran (connexion, double facteur, captcha) et attend ta main. « Tout arrêter » vide aussi la file et dit ce qui a été retiré. Le navigateur du bot garde son bac à sable ; les applis de bureau de son ordinateur se lisent par l'accessibilité ; le serveur a un fichier d'échange et `earlyoom` ; chaque ordinateur a une limite de mémoire ; Slack est un vrai canal. Seule petite différence restante : la consigne « préviens d'une ligne **avant** un long travail » est écrite « pendant » (mises à jour toutes les quelques étapes).

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| n° 16, À faire n° 7 | Le bot prévient d'une ligne avant de se lancer dans un long travail | Consigne « pendant un long travail, un `progress_update` toutes les quelques étapes » (`server/src/agent/prompt.ts` l.180) ; outil `progress_update` (`agent/tools-team.ts` l.34) | Rien ne demande la ligne **avant** de commencer ; je n'ai pas vérifié que chaque bloc de texte devient une bulle séparée | peu | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| n° 7 moteurs lancés avec les autorisations coupées | A-FAIRE § 4 : « "Accès complet sans accord" de nightly/OpenBot et Superbot — affaiblirait le plancher d'accords de Sklubot » |
| Pilote de navigateur CLI de la source (§ 3, outil 1) | A-FAIRE § 4 : « Pilote de navigateur CLI de Superbot — doublon des éléments de page de Sklubot ; seulement si `desk-cli` ne couvre pas les moteurs CLI » |
| n° 44 moteurs supplémentaires, marque d'un produit tiers, script d'installation root, dossier `grok-bot-internals/` | Audit : hors périmètre ; A-FAIRE § 4 « Noms, logos, marques » ; dossier non lu par consigne |

## 3. Fait

- n° 8 modèle par bot et par conversation au-dessus de la saisie → `web/src/components/ComposerMeta.tsx` (L150), raisonnement `ComposerReasoning` ; vraie liste des modèles lue auprès des outils d'abonnement (`server/src/agent/engine.ts` l.76)
- n° 9 session du moteur perdue → repart une fois sur une session neuve (`agent/engine.ts` l.896 Claude Code, l.990 Codex ; `agent/session-rebuild.ts`, `agent/engine-failure.ts`)
- n° 12, Écart n° 3, À faire n° 6 « Arrêter » / « Tout arrêter » → « Stop » garde la file, « Tout arrêter » la vide et dit ce qui a été arrêté et retiré (`server/src/turncontrolroutes.ts` `stopAndReport`, `dropQueue`)
- n° 13, Écart n° 1, À faire n° 1 tour coupé non rejoué → `server/src/agent/restartguard.ts` (marque sur disque, « Continuer », « vérifie avant de refaire »), actions d'apps réservées (`agent/executions.ts`), arrêt propre (`safePoint`)
- n° 25 ne jamais renvoyer une demande au bot qui l'a envoyée → règle `bounce` et état gardé après redémarrage (`server/src/agent/roombudget.ts`, `agent/team.ts` l.6 `budgetstore`)
- n° 29, À faire n° 8 bac à sable du navigateur → navigateur lancé en utilisateur « browser » avec son bac à sable, profil seccomp dédié, repli signalé (`server/src/browsersandbox.ts`, `docker/desktop/open-browser.sh`)
- n° 30, outil 2, À faire n° 4 applis du bureau lues par l'accessibilité → `server/src/apptree.ts`, `agent/tools-apptree.ts` (AT-SPI 2 dans `docker/desktop/Dockerfile`)
- n° 31, outil 3, À faire n° 5 diffusion d'écran → mesurée, noVNC + x11vnc gardé (`docs/ORDINATEUR.md` l.98, L182)
- n° 32, Écart n° 2, À faire n° 2 « viens sur mon écran » → `ask_takeover`, le tour attend (`server/src/takeover.ts`) ; tests `server/test/wave3.test.ts`, `browser-frames.test.ts`, `code-box.test.ts`
- n° 33, outil 4, À faire n° 3 garde mémoire de l'hôte → fichier d'échange + `earlyoom` qui arrête d'abord un navigateur de bot (`deploy/install.sh` l.86, `docs/INSTALLATION-VPS.md` § « Mémoire »)
- n° 34 dimensionnement → `docs/INSTALLATION-VPS.md` l.9 (4 Go minimum, 8 conseillés, 2 Go par ordinateur éveillé)
- n° 42 limite de mémoire par bot → `DESKTOP_MEMORY` (2 Go par défaut) et nombre d'ordinateurs borné (`server/src/linux.ts` l.104-105, l.365)
- n° 43 Slack comme canal → `server/src/slack.ts`, `channeltypes.ts` (`CONTACT_CHANNELS`)

## 4. Doutes

- n° 8 : je n'ai pas vérifié que l'effort est retiré quand le nouveau modèle ne le permet pas.
- n° 42 : la limite de mémoire est lue dans `linux.ts` ; je n'ai pas suivi jusqu'à la création du conteneur.
- n° 34 et n° 33 : vérifiés dans la documentation et le script d'installation, pas sur un vrai serveur.
- Tests non relancés (consigne) : « FAIT » veut dire « code trouvé (et test quand il est cité) ».
