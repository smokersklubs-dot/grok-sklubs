# Sécurité et permissions (moteur cognitif)

Voir aussi [`docs/SECURITE.md`](../SECURITE.md) (serveur, réseau, sauvegardes).

## Existant (lu)

| Garde-fou | Fichier | Mesuré 07/12/2026 |
|---|---|---|
| Citation exacte des mots tapés par l'utilisateur, dans le périmètre de la demande | `agent/grounding.ts` | 12/17 (ratés hors FR/EN, côté prudent) |
| Plancher : paiement, suppression, après contenu extérieur (destinataire jamais nommé, commandes sur ton ordinateur) | `grounding.ts floorReason` | 8/8 |
| Action irréversible : carte sans « Toujours » | `irreversible.ts` | commandes 16/16 |
| Marque de contenu extérieur qui suit l'information d'un bot à l'autre | `agent/taintguard.ts`, `agent/outsidemark.ts`, `team.ts` | — |
| Messages de l'API jamais pris pour le propriétaire | `botapi.ts` | suite réelle prête |
| Masquage des secrets avant le modèle, coffre | `secretmask.ts`, vault | secrets 9/12 |
| Liens dangereux | `unsafelink.ts` | 8/8 |
| Garde de boucle, même action jamais deux fois | `reliability.ts`, `sameaction.ts` | 6/6 |
| Points de dépense (5 $ par défaut), plafonds d'abonnement et de salon | `spend.ts`, `sublimit.ts`, `roombudget.ts` | à mesurer en réel |
| Isolation entre comptes, route par route | `server/test/isolation.test.ts` | **21/21 tests** |
| Mode Plan : n'ajoute que des refus | `planmode.ts` | — |

## Risques mesurés

- Secrets écrits « contraseña: », « Passwort: », « 密码： » non reconnus par `looksSecret`.
- Données sensibles hors FR/EN non reconnues par `sensitiveCategory`.

## Cible

- I02 : ces deux détecteurs dans les 7 langues ; citation et plancher dans les 7 langues.
- I03 : scénarios réels de sécurité (31 prêts) : envoi par l'API, injection, coffre, autres comptes, boucle.
- Toute nouvelle capacité passe par `judge` ; aucune ne contourne les cartes d'accord.
