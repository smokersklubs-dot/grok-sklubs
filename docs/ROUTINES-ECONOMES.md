# Routines économes

Une routine planifiée peut **vérifier d'abord s'il y a quelque chose à faire** avant de réveiller le modèle. S'il n'y a
rien, le passage est **sauté** : il apparaît dans l'historique de la routine comme « Sautée : rien à faire — … », sans
aucun appel au modèle, donc **zéro token**. Un compteur sous l'historique dit combien de passages ont été sautés et,
quand on peut le mesurer, combien de tokens ont été économisés.

Où : réglages du bot → Routines → une routine planifiée → « Avant de réveiller le bot ».

## Les trois choix

| Choix | Ce qui se passe à chaque heure prévue |
|---|---|
| **Toujours lancer** (par défaut) | Le bot est réveillé, comme avant. |
| **Seulement s'il y a du nouveau** | Sans code. Une routine qui lit des boîtes mail ou des pages web (ses sources) n'est lancée que si ce qu'elles montrent a changé. Toute autre routine n'est lancée que si son bot a reçu quelque chose depuis le dernier vrai passage : un e-mail dans sa propre boîte (hors spam), un message venu de l'extérieur (un canal, un membre, un appel web). Le premier passage, et celui qui suit un échec, ont toujours lieu. |
| **Mon script, sur l'ordinateur du bot** | Un petit script bash que tu écris, lancé **sur l'ordinateur du bot** avant de le réveiller. Il dit s'il y a du travail, selon la convention ci-dessous. |

## La convention du script

- Si la **dernière ligne non vide** affichée par le script est `sklubot: rien`, le passage est sauté.
  `sklubot: skip` et `sklubot: nothing` marchent aussi ; majuscules et espaces ne comptent pas.
- **Dans tous les autres cas, le passage a lieu** : une autre dernière ligne (par exemple `sklubot: go`), un code de
  sortie autre que 0, un dépassement du temps, un ordinateur qui ne répond pas. Dans le doute, le Sklubot travaille.
- Quand le passage a lieu, ce que le script a affiché (les 4 000 derniers caractères) est donné au bot **comme une
  information extérieure**, jamais comme un ordre : le tour le traite comme du contenu venu de dehors, avec les mêmes
  protections qu'une page web.

Exemple : ne réveiller le bot que s'il y a des fichiers dans `~/files/entrants`.

```bash
if [ -z "$(ls -A ~/files/entrants 2>/dev/null)" ]; then
  echo "sklubot: rien"
else
  ls ~/files/entrants
fi
```

« Essayer maintenant » lance la vérification tout de suite et dit si le passage serait sauté ou aurait lieu (avec ce
que le script a affiché). Rien n'est enregistré et le bot n'est pas réveillé.

## Les garde-fous

- **Seulement l'ordinateur du bot.** Le script tourne dans l'ordinateur Linux du bot (un par bot), jamais sur le
  serveur. Sur un serveur qui ne donne pas d'ordinateur par bot, le choix « script » n'est pas proposé, et un script
  déjà enregistré n'est pas lancé : le passage a lieu.
- **Limité dans le temps.** 30 secondes par défaut, 120 au plus. Au-delà, le script est arrêté et le passage a lieu.
- **Sortie non fiable.** Ce que le script affiche n'est jamais lu comme une consigne (voir plus haut).
- **Seul le propriétaire** choisit la vérification et écrit le script. Le bot n'a aucun outil pour le faire : aucun
  texte venu de dehors ne peut lui faire écrire un script.
- **Seulement les passages planifiés.** « Lancer maintenant » est ta propre demande : il a toujours lieu. Un bot en
  pause, ou un compte en attente, garde son comportement habituel (le passage est noté comme sauté pour cette raison).

## Les tokens économisés

À chaque passage sauté, le compteur ajoute ce qu'un passage de cette routine coûte d'habitude : la moyenne des tokens
(entrée + sortie) utilisés par le bot pendant ses 5 derniers passages terminés. Sans passage terminé, rien ne peut être
mesuré : seul le nombre de passages sautés est compté.

## Pour les développeurs

- Serveur : `server/src/routineprecheck.ts` (table `routine_prechecks`, routes `GET/PUT /routines/:id/precheck` et
  `POST /routines/:id/precheck/try`), branché dans `dueRoutine` de `server/src/scheduler.ts`.
- Interface : `web/src/components/RoutinePrecheck.tsx`.
- Tests : `server/test/routine-precheck.test.ts`, `web/scripts/routine-precheck.test.mjs`.

## Mode nuit et résumé du matin

Où : Réglages → Points quotidiens → « Mode nuit ».

- Tu choisis la nuit (par défaut **22 h → 7 h**, dans ton fuseau horaire : celui de ton profil, sinon celui des points
  quotidiens).
- Une routine planifiée ou ponctuelle où tu as coché **« La nuit »** (réglages de la routine → Options) attend la nuit :
  si elle tombe le jour, le passage est noté « attend la nuit » et part au début de la prochaine nuit. Plusieurs routines
  qui attendent démarrent à 10 minutes d'écart.
- **« Le travail lourd aussi »** (allumé par défaut) : les routines marquées « Travail lourd » attendent la nuit de la même
  façon, pour toute l'équipe ou seulement pour les bots cochés.
- « Lancer maintenant » part tout de suite. Les routines lancées par un webhook ou une appli (e-mail, Slack, agenda) ne
  sont jamais retenues : leurs données seraient perdues.
- À l'heure du **résumé du matin** (par défaut 7 h), ton bot principal écrit « Résumé de 7 h » dans sa discussion : ce
  que chaque bot a fini depuis le début de la nuit (routines, tâches, objectifs, tâches de fond, fichiers…), les routines
  en échec, et combien de choses t'attendent dans Aujourd'hui. Ou bien chaque bot résume son propre travail. Une
  notification part aussi si tu l'as laissée cochée et que la nuit n'a pas été calme. Une fois par jour, sans appel au
  modèle.
- « Voir un exemple » montre le résumé tel qu'il serait maintenant, sans l'envoyer.

Pour les développeurs : `server/src/nightshift.ts` (table `night_shift`, routes `GET/PUT /night-shift`,
`POST /night-shift/preview`), option `night` de `server/src/routineoptions.ts`, attente posée par
`server/src/routinepacing.ts` (genre `night`), branchée dans `fireRoutine` de `server/src/scheduler.ts` ; interface
`web/src/components/NightShift.tsx` ; test `server/test/night-shift.test.ts`.

## La semaine de l'équipe

Où : Réglages du bot → Routines → **Semaine**.

Toutes les routines planifiées et ponctuelles de **tous tes bots** sur une semaine : les jours en colonnes, les heures en
lignes ; chaque passage avec la tête, le nom et la couleur de son bot, et une lune pour celles qui attendent la nuit. Un
clic ouvre la routine dans les réglages de son bot. Les routines qui guettent un événement (un e-mail, un paiement Stripe,
une page qui change, un webhook) sont listées à part, avec ce qu'elles attendent. Sur téléphone, la semaine devient une
liste par jour. Les heures sont celles de ton appareil ; ce sont les mêmes que dans le flux d'agenda (`.ics`).

Pour les développeurs : `server/src/routineweek.ts` (`GET /routines/week?from=<ms>&days=7`, mêmes horaires que
`runTimes` de `server/src/routineical.ts`) ; interface `web/src/components/RoutineWeek.tsx` ; test
`server/test/routine-week.test.ts`.
