# Audit de sortie — SKLUBOT V1.0 — 25 décembre 2026

Relevé fait le 25/12/2026 vers 13 h UTC, en lecture seule. Aucune fusion, aucun déploiement, aucune dépense.
Référence : `main` à `49309ac4` (24/12, PR #384). Grille utilisée : [PLAN-100.md](PLAN-100.md) et
[REGISTRE-PREUVES.md](REGISTRE-PREUVES.md).

## Verdict

**Non livrable.** Le service n'est pas en ligne, et les preuves réelles exigées par le plan n'ont pas avancé depuis
le 17/12. Sur l'échelle de PLAN-100, l'avancement reste autour de 55 % : le code progresse, les preuves non.

## Constats bloquants

| N° | Constat | Preuve |
|---|---|---|
| S-1 | **La production est en panne depuis le 22/12 à 17 h 04 UTC.** `https://sklubot.sklubs.fr/api/health` renvoie 530 (Cloudflare 1033 : le tunnel vers le serveur n'est plus connecté). | Issue #382, 11 relances ; 12 échecs consécutifs de `health-monitor`, dernier le 25/12 à 09 h 19 (exécution 51761852907) ; relevé direct le 25/12 : 530 |
| S-2 | **La préproduction et Coolify sont en panne aussi** : préproduction 530, `coolify.sklubs.fr` 502. La panne touche donc le serveur ou son tunnel, pas une seule application. | Relevé direct le 25/12 |
| S-3 | **La version en ligne est inconnue.** Dernier commit lu : `b8594f3d` (17/12). `main` a 272 commits de plus. Rien ne peut être déclaré « passé en production ». | `git rev-list --count b8594f3d..origin/main` |
| S-4 | **`security-audit` est rouge sur `main`** : 3 failles « high » dans l'appli mobile (`react-native-svg`, `css-select`, `domutils`). Le correctif proposé par npm est un retour à une version majeure antérieure. | Job 159082465067 du 24/12 |
| S-5 | **`main` n'est pas protégée** : aucune règle de branche. 114 commits y sont entrés depuis le 18/12, alors que PLAN-100 0.4 demande le gel. | `gh api .../branches/main/protection` : 404 « Branch not protected » |
| S-6 | **10 PR ouvertes sans décision**, dont 4 brouillons (#365, #374, #377, #383) et 6 prêtes (#370, #371, #380, #381, #385, #386). | Liste des PR le 25/12 |

Le moniteur externe a fait son travail : l'alerte #382 a été ouverte dès la panne. Personne ne l'a traitée en trois jours.

## Ce qui est vert

| Élément | État | Preuve |
|---|---|---|
| CI de `main` sur `49309ac4` | `server`, `web-browser`, `qualification`, `mobile` réussis | Contrôles du commit, 24/12 |
| Moniteur externe | Fonctionne et alerte | Issue #382 |
| Builds Android, iOS, Windows, macOS, Linux | Réussis le 17/12, **non signés** | REGISTRE-PREUVES, G06 |
| Restauration sur poste local | PASS le 17/12, RTO 578 s, RPO non mesuré | REGISTRE-PREUVES, G05 |

Ces résultats viennent de tests avec des services simulés. Ils ne valent pas qualification avec des services réels.

## Portes G01 à G07

Aucune porte n'a changé d'état depuis le registre du 17/12, sauf G01.

| Porte | État le 25/12 | Ce qui manque |
|---|---|---|
| G01 Dépendances | **ÉCHEC** (était PARTIEL) | Corriger ou justifier les 3 failles « high » du mobile |
| G02 Migrations | PARTIEL | Montée de version sur une copie de la production actuelle |
| G03 Crédits et abonnements | NON EXÉCUTÉ | Compte Paddle sandbox |
| G04 Coûts et payeurs | PARTIEL | Fournisseurs réels |
| G05 Restauration, sécurité, alerte | PARTIEL | Copie hors serveur, RPO, audit indépendant |
| G06 Tests, distribution, rollback | PARTIEL | Signature des applications, rollback réel |
| G07 Pilote et décision | NON EXÉCUTÉ | Pilote, décision signée |

## Non vérifié dans cet audit

- La cause exacte de la panne : je n'ai aucun accès au serveur. Le connecteur Hostinger ne liste aucun VPS.
- L'état de la sauvegarde de production et sa date.
- Les suites de tests n'ont pas été relancées ici ; je cite la CI de `main`.
- Aucun service réel, aucun téléphone, aucun paiement n'a été essayé.

## Travail de cette session resté hors de `main`

Le nouveau logo (mascotte) est sur la branche `claude/sweet-noether-iz3qqh`, commit `d7c66ff3`, CI verte, sans PR.
Cette branche a 270 commits de retard sur `main`.

## Ordre de reprise proposé

1. **Remettre le serveur en ligne** (propriétaire ou session qui a l'accès) : vérifier la machine, puis le tunnel
   Cloudflare. Preuve : `/api/health` répond 200 et l'issue #382 se ferme.
2. **Lire la version en ligne** et vérifier la dernière sauvegarde avant tout déploiement.
3. **Geler `main`** et poser la protection de branche (PLAN-100 0.4, blocage B-09 de ETAT.md).
4. **Décider des 10 PR ouvertes**, puis figer un commit candidat avec une CI entièrement verte, `security-audit` compris.
5. **Déployer ce candidat** en préproduction, puis en production, et reprendre PLAN-100 à la phase 1 (décisions du
   propriétaire : tarifs, comptes Paddle, Play, Apple, certificats).

## Suite du 25/12 : G01 corrigé sur la branche, pas encore dans `main`

`mobile/package.json` force `domutils` en `4.1.2` (première série sans les six avis GHSA). `npm audit` du mobile :
0 vulnérabilité. `npm run qa` du mobile : 36 suites Jest, 222 tests réussis, puis 15, 7 et 3 tests Node réussis.

Limite connue : `css-select` 5.2.2 ne fonctionne plus avec son adaptateur par défaut sous `domutils` 4. Seul
`react-native-svg` l'utilise, toujours avec son propre adaptateur (`src/css/css.tsx`), et ce cas a été essayé à la main.
L'application n'appelle ni `SvgCss` ni `SvgXml`. Aucun essai sur un vrai téléphone.

La porte G01 ne repasse à PARTIEL qu'une fois ce correctif fusionné et `security-audit` vert sur `main`.
