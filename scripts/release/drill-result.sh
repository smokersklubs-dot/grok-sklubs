#!/usr/bin/env bash
# Shared result accounting only; each drill supplies say() and its existing EXIT cleanup.
DRILL_FAILURES=0
DRILL_SKIPS=0
drill_fail() {
  DRILL_FAILURES=$((DRILL_FAILURES + 1))
  say "ÉCHEC : $*"
}
drill_skip() {
  DRILL_SKIPS=$((DRILL_SKIPS + 1))
  say "SKIP : $*"
}
drill_finish() {
  if [ "$DRILL_FAILURES" -gt 0 ]; then
    say "RÉSULTAT : ÉCHEC — $DRILL_FAILURES contrôle(s) obligatoire(s) en échec ; $DRILL_SKIPS partie(s) optionnelle(s) SKIP."
    return 1
  fi
  if [ "$DRILL_SKIPS" -gt 0 ]; then
    say "RÉSULTAT : PARTIEL — contrôles obligatoires réussis ; $DRILL_SKIPS partie(s) optionnelle(s) SKIP."
  else
    say "RÉSULTAT : contrôles obligatoires réussis ; aucune partie ignorée."
  fi
}
