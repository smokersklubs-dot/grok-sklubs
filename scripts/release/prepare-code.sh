#!/usr/bin/env bash
# Prépare une copie construite du SERVEUR de Sklubot à un commit donné, sans toucher à l'arbre de travail :
#   « git archive <commit> server … » dans <dossier>, lien vers le node_modules du dépôt, puis « tsc » (server/dist).
# Sert à l'exercice de restauration et à l'essai de migration (scripts/release/restore-drill-local.sh).
# Utilisation : scripts/release/prepare-code.sh <commit> <dossier vide ou absent>
# Limite : le node_modules est celui de la version actuelle du dépôt. Pour un commit ancien, les erreurs de types sont
# tolérées (tsc écrit quand même dist/) ; c'est le démarrage du serveur qui décide si cette copie est utilisable.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
REF="${1:?commit}"; OUT="${2:?dossier}"
SHA="$(git -C "$ROOT" rev-parse "$REF")"
mkdir -p "$OUT"
git -C "$ROOT" archive "$SHA" server package.json tsconfig.base.json | tar x -C "$OUT"
rm -rf "$OUT/server/test" "$OUT/server/skills-library"/*/examples 2>/dev/null || true
ln -sfn "$ROOT/node_modules" "$OUT/node_modules"
( cd "$OUT/server" && "$ROOT/node_modules/.bin/tsc" -p tsconfig.json >"$OUT/tsc.log" 2>&1 ) || echo "(tsc a signalé des erreurs de types : voir $OUT/tsc.log ; dist/ écrit quand même)"
[ -f "$OUT/server/dist/index.js" ] || { echo "server/dist/index.js absent : construction ratée" >&2; tail -20 "$OUT/tsc.log" >&2; exit 1; }
printf '{"commit":"%s","builtAt":"%s"}\n' "$SHA" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$OUT/build-info.json"
echo "$SHA"
