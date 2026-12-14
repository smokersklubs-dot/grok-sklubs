#!/usr/bin/env bash
# Isolated upstream editor baseline, not a production deployment.
set -euo pipefail
umask 077
revision=d0c249ab82e15f202b70db525a7e14bac2bd8b07
root="${CANVIX_BASELINE_DIR:-$HOME/.cache/sklubot/canvix-baseline}"
project=sklubot-canvix-baseline
port="${CANVIX_BASELINE_PORT:-4317}"
[[ "$port" =~ ^[0-9]+$ ]] && (( 10#$port >= 1024 && 10#$port <= 65535 )) || { echo "Invalid port" >&2; exit 1; }
for cmd in git docker openssl curl; do command -v "$cmd" >/dev/null || { echo "Missing $cmd" >&2; exit 1; }; done
docker compose version >/dev/null
mkdir -p "$root"
if [[ ! -d "$root/source/.git" ]]; then
  git clone --no-checkout https://github.com/mir-ashiq/canvix.git "$root/source"
fi
cd "$root/source"
[[ "$(git remote get-url origin)" == https://github.com/mir-ashiq/canvix.git ]] || { echo "Unexpected upstream" >&2; exit 1; }
# A fresh --no-checkout clone has an empty index; only check for edits once files were checked out.
if [[ -n "$(git ls-files | head -n 1)" ]]; then
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] || { echo "Refusing to overwrite source edits" >&2; exit 1; }
fi
git fetch origin "$revision"
git checkout --detach "$revision"
[[ "$(git rev-parse HEAD)" == "$revision" ]]
if [[ ! -f "$root/baseline.env" ]]; then
  printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)" > "$root/baseline.env"
fi
# Override upstream public bind. Requires Compose 2.24.4+ for !override.
cat > "$root/loopback.yml" <<EOF
services:
  app:
    ports: !override
      - "127.0.0.1:$port:3000"
EOF
# Prevent inherited provider credentials/database URLs from being passed through.
unset DATABASE_URL ZAI_BASE_URL ZAI_API_KEY PEXELS_API_KEY PIXABAY_API_KEY FREESOUND_API_KEY CANVIX_MCP_TOKEN CANVIX_PLUGINS CANVIX_ERROR_WEBHOOK_URL CANVIX_ADMIN_USERS POSTGRES_PASSWORD
compose=(docker compose --env-file "$root/baseline.env" -p "$project" -f docker-compose.yml -f "$root/loopback.yml")
"${compose[@]}" config --quiet
"${compose[@]}" up -d --build
"${compose[@]}" ps
for i in {1..60}; do
  if curl --fail --silent --max-time 3 "http://127.0.0.1:$port/" >/dev/null; then
    printf 'HTTP baseline reachable: http://127.0.0.1:%s/ (editor interactions not yet tested)\n' "$port"
    exit 0
  fi
  sleep 2
done
echo "Baseline did not become reachable; inspect compose logs locally." >&2
exit 1
