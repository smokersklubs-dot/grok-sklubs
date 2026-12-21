#!/usr/bin/env bash
# Essai de MIGRATION et de RETOUR ARRIÈRE sur des données représentatives, sans toucher à aucune vraie installation.
#  A. Version précédente versionnée (par défaut df8c5e0 : main du 27/11/2026, 28 migrations) :
#     1. ce code démarre sur un DATA_DIR vide, reçoit des données synthétiques (scripts/release/drill-data.mjs), s'arrête ;
#     2. le code actuel démarre sur ces données : migrations appliquées, copie de la base « .pre-v… .bak » faite avant,
#        lignes, fichiers, connexions et coffre identiques ;
#     3. retour arrière NAÏF : l'ancien code redémarre sur la base migrée → il doit REFUSER, sans rien changer ;
#     4. retour arrière DOCUMENTÉ : l'ancien code sur la copie d'avant migration → il démarre ; ce qui a été écrit
#        après la migration est perdu (mesuré avec un message envoyé entre-temps).
#  B. Version d'avant les migrations versionnées (image Docker sklubot-server locale, si présente : user_version 0) →
#     code actuel : la migration « baseline » et toutes les suivantes, données gardées.
# Utilisation : scripts/release/migration-drill.sh [ancien commit] [commit actuel]
# Réglages : RELQ_WORK, RELQ_PORT (18797), RELQ_OLD_IMAGE (sklubot-server ; « - » pour sauter la partie B).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OLD_REF="${1:-df8c5e0}"; NEW_REF="${2:-HEAD}"
W="${RELQ_WORK:-$(mktemp -d "${TMPDIR:-/tmp}/relq-migr-XXXXXX")}"; mkdir -p "$W"; W="$(cd "$W" && pwd)"
PORT="${RELQ_PORT:-18797}"; URL="http://127.0.0.1:$PORT"
OLD_IMAGE="${RELQ_OLD_IMAGE:-sklubot-server}"
export RELQ_TMP="$W" TMPDIR="$W"
DD="$ROOT/scripts/release/drill-data.mjs"
REPORT="$W/rapport-migration.txt"; : > "$REPORT"
SRV_PID=""; CID=""
say() { printf '%s\n' "$*" | tee -a "$REPORT"; }
source "$ROOT/scripts/release/drill-result.sh"
cleanup() {
  [ -n "$SRV_PID" ] && kill "$SRV_PID" 2>/dev/null || true
  [ -n "$CID" ] && docker rm -f "$CID" >/dev/null 2>&1 || true
  [ -d "$W/b" ] && docker run --rm -v "$W":/w "${OLD_IMAGE/#-/sklubot-server}" rm -rf /w/b >/dev/null 2>&1 || true
  find "$W" -mindepth 1 -maxdepth 1 ! -name 'rapport-migration.txt' ! -name '*.json' -exec rm -rf {} + 2>/dev/null || true
  rm -f "$W"/seed*.json
}
trap cleanup EXIT
SECRET="relq-$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
COMMON=(PORT="$PORT" PUBLIC_URL="$URL" SESSION_SECRET="$SECRET" DEMO_MODE=1 DEMO_STEP_MS=0 OPEN_SIGNUP=1 EMAIL_VERIFICATION=0
  NO_SCHEDULER=1 COMPUTER=browser SHELL_ENABLED=0 MAIL_SMTP_PORT=0 FILE_SNAPSHOTS=0 VOICE_LOCAL=0 NODE_ENV=production)
start() { # $1 code dir, $2 data dir, $3 log ; 0 = health ok, 1 = process stopped (refused), 2 = timeout
  ( cd "$1" && exec env DATA_DIR="$2" "${COMMON[@]}" node server/dist/index.js >"$3" 2>&1 ) &
  SRV_PID=$!
  for _ in $(seq 1 120); do
    curl -s -m 2 "$URL/api/health" 2>/dev/null | grep -q '"ok":true' && return 0
    kill -0 "$SRV_PID" 2>/dev/null || { wait "$SRV_PID" 2>/dev/null || true; SRV_PID=""; return 1; }
    sleep 0.25
  done
  return 2
}
stop() { [ -n "$SRV_PID" ] && { kill "$SRV_PID" 2>/dev/null || true; wait "$SRV_PID" 2>/dev/null || true; }; SRV_PID=""; sleep 1; }
uv() { node -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1],{readOnly:true});console.log(d.prepare("PRAGMA user_version").get().user_version)' "$1" 2>/dev/null; }
dbsha() { sha256sum "$1" | cut -c1-16; }

say "Essai de migration — $(date '+%Y-%m-%d %H:%M:%S %Z')"
OLD_SHA="$("$ROOT/scripts/release/prepare-code.sh" "$OLD_REF" "$W/old" | tail -n1)"
NEW_SHA="$("$ROOT/scripts/release/prepare-code.sh" "$NEW_REF" "$W/new" | tail -n1)"
say "Ancien code : $OLD_SHA ($(ls "$W/old/server/src/migrations" | grep -c '^[0-9]') migrations) ; code actuel : $NEW_SHA ($(ls "$W/new/server/src/migrations" | grep -c '^[0-9]') migrations)"

# ── A1. Données faites par l'ancien code ─────────────────────────────────────────────────────────────────────────
mkdir -p "$W/a"
start "$W/old" "$W/a" "$W/a-old.log" || { tail -20 "$W/a-old.log"; exit 1; }
if SEED_SUMMARY="$(node "$DD" seed "$URL" "$W/seed-a.json" 2>/dev/null | tail -n1)"; then
  say "A. Données (ancien code) : $SEED_SUMMARY"
else drill_fail "A1. Création des données synthétiques impossible"; exit 1; fi
stop
if PAGES_SUMMARY="$( (cd "$W/old" && DATA_DIR="$W/a" PUBLIC_URL="$URL" SESSION_SECRET="$SECRET" NO_SCHEDULER=1 COMPUTER=browser node "$DD" pages "$W/old" "$W/seed-a.json" 2>&1) | tail -n1)"; then
  say "   Pages (ancien code) : $PAGES_SUMMARY"
else drill_fail "A1. Publication des pages synthétiques impossible : $PAGES_SUMMARY"; exit 1; fi
SESSION_SECRET="$SECRET" DATA_DIR="$W/a" node "$DD" snapshot "$W/old" "$W/seed-a.json" "$W/a-avant.json" 2>/dev/null | tail -n1 | sed 's/^/   Avant migration : /' | tee -a "$REPORT"
OLD_DB_VERSION="$(uv "$W/a/sklubot.db")"

# ── A2. Code actuel sur ces données ──────────────────────────────────────────────────────────────────────────────
t0=$(date +%s%3N)
if start "$W/new" "$W/a" "$W/a-new.log"; then say "   Code actuel : démarre en $(( $(date +%s%3N) - t0 )) ms (migrations comprises)"; else say "   ÉCHEC : le code actuel ne démarre pas"; tail -20 "$W/a-new.log" | tee -a "$REPORT"; exit 1; fi
grep -E "copied before migration|migration [0-9]+ .*applied" "$W/a-new.log" | sed 's/^/   journal : /' | tee -a "$REPORT" || true
BAK="$(ls -1 "$W"/a/sklubot.db.pre-v*.bak 2>/dev/null | tail -n1)" || BAK=""
if [ -z "$BAK" ]; then drill_fail "A2. Copie d'avant migration absente"; exit 1; fi
BACKUP_VERSION="$(uv "$BAK")"
say "   Copie d'avant migration : $(basename "$BAK") (user_version $BACKUP_VERSION)"
if [ "$BACKUP_VERSION" != "$OLD_DB_VERSION" ]; then drill_fail "A2. La copie d'avant migration n'a pas la version source $OLD_DB_VERSION"; exit 1; fi
SESSION_SECRET="$SECRET" DATA_DIR="$W/a" node "$DD" snapshot "$W/new" "$W/seed-a.json" "$W/a-apres.json" --url "$URL" 2>/dev/null | tail -n1 | sed 's/^/   Après migration : /' | tee -a "$REPORT"
# Le démarrage vérifié par /api/health actualise monitor.probe.at ; toutes les autres cellules restent strictes.
if ! node "$DD" compare "$W/a-avant.json" "$W/a-apres.json" --allow-health-probe-time 2>&1 | grep -v Experimental | sed 's/^/   /' | tee -a "$REPORT"; then
  drill_fail "A2. Les données après migration ne correspondent pas à la source"
fi
# Un message écrit APRÈS la migration : il mesure ce que perd un retour arrière par la copie d'avant migration.
node -e '
const s=require(process.argv[1]);(async()=>{const a=s.accounts[0];const r=await fetch(process.argv[2]+"/api/auth/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:a.email,password:a.password})});
if(!r.ok)throw Error("Post-migration login failed: "+r.status);
const c=r.headers.getSetCookie()[0].split(";")[0];const m=await fetch(process.argv[2]+"/api/bots/"+a.bots[0].id+"/messages",{method:"POST",headers:{cookie:c,"content-type":"application/json"},body:JSON.stringify({text:"MESSAGE-APRES-MIGRATION"})});if(!m.ok)throw Error("Post-migration message failed: "+m.status)})().catch(e=>{console.error(e.message);process.exitCode=1})' "$W/seed-a.json" "$URL" >/dev/null
sleep 3
stop
AFTER_MESSAGE_COUNT="$(node -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1],{readOnly:true});console.log(d.prepare("SELECT COUNT(*) n FROM rows WHERE body LIKE ?").get("%MESSAGE-APRES-MIGRATION%").n)' "$W/a/sklubot.db" 2>/dev/null)"
if [ "$AFTER_MESSAGE_COUNT" -lt 1 ]; then drill_fail "A2. Le message témoin après migration n'a pas été enregistré"; fi
MIGRATED_SHA="$(dbsha "$W/a/sklubot.db")"

# ── A3. Retour arrière naïf : ancien code sur la base migrée ─────────────────────────────────────────────────────
set +e; start "$W/old" "$W/a" "$W/a-rollback.log"; rc=$?; set -e
stop
if [ "$rc" = 1 ] && grep -qE "newer than this (Sklubot|Ollobu) understands" "$W/a-rollback.log"; then
  say "A3. Ancien code sur la base migrée : REFUSÉ au démarrage (« $(grep -oE "The database is at version [0-9]*, newer than this (Sklubot|Ollobu) understands \([0-9]*\)" "$W/a-rollback.log" | head -n1) »)"
  if [ "$(dbsha "$W/a/sklubot.db")" = "$MIGRATED_SHA" ]; then say "    base inchangée (même empreinte)"
  else drill_fail "A3. La base a changé pendant le refus du retour arrière"; fi
else drill_fail "A3. Le refus attendu de l'ancien code sur la base migrée n'a pas été constaté (code $rc)"; fi

# ── A4. Retour arrière documenté : la copie d'avant migration ────────────────────────────────────────────────────
mkdir -p "$W/b"; cp -a "$W/a/." "$W/b/"; rm -f "$W/b/sklubot.db-wal" "$W/b/sklubot.db-shm"; cp "$BAK" "$W/b/sklubot.db"
if start "$W/old" "$W/b" "$W/b-old.log"; then
  LOST="$(node -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1],{readOnly:true});console.log(d.prepare("SELECT COUNT(*) n FROM rows WHERE body LIKE ?").get("%MESSAGE-APRES-MIGRATION%").n)' "$W/b/sklubot.db" 2>/dev/null || echo "?")"
  say "A4. Ancien code sur la copie d'avant migration : démarre (user_version $(uv "$W/b/sklubot.db")) ; message écrit après la migration présent : $LOST fois (0 = perdu, attendu)"
  if [ "$LOST" != "0" ]; then drill_fail "A4. La copie restaurée contient le message post-migration ou ne se vérifie pas"; fi
else drill_fail "A4. L'ancien code ne démarre pas sur la copie d'avant migration"; tail -5 "$W/b-old.log" | tee -a "$REPORT"; fi
stop

# ── B. Version d'avant les migrations versionnées (image Docker locale) ──────────────────────────────────────────
if [ "$OLD_IMAGE" != "-" ] && docker image inspect "$OLD_IMAGE" >/dev/null 2>&1; then
  mkdir -p "$W/c"
  say "B. Image $OLD_IMAGE (construite le $(docker image inspect -f '{{.Created}}' "$OLD_IMAGE" | cut -c1-10), id $(docker image inspect -f '{{.Id}}' "$OLD_IMAGE" | cut -c8-19))"
  CID="$(docker run -d -v "$W/c":/data -p "127.0.0.1:$PORT:3000" -e SESSION_SECRET="$SECRET" -e DEMO_MODE=1 -e OPEN_SIGNUP=1 -e EMAIL_VERIFICATION=0 \
    -e NO_SCHEDULER=1 -e COMPUTER=browser -e SHELL_ENABLED=0 -e MAIL_SMTP_PORT=0 -e PUBLIC_URL="$URL" "$OLD_IMAGE")"
  OLD_IMAGE_READY=0
  for _ in $(seq 1 120); do if curl -s -m 2 "$URL/api/health" 2>/dev/null | grep -q '"ok":true'; then OLD_IMAGE_READY=1; break; fi; sleep 0.5; done
  if [ "$OLD_IMAGE_READY" != "1" ]; then drill_fail "B. L'ancienne image ne devient pas saine"; exit 1; fi
  if SEED_SUMMARY="$(node "$DD" seed "$URL" "$W/seed-c.json" --light 2>/dev/null | tail -n1)"; then
    say "   Données (ancienne image) : $SEED_SUMMARY"
  else drill_fail "B. Création des données synthétiques impossible"; exit 1; fi
  docker stop "$CID" >/dev/null; docker rm "$CID" >/dev/null; CID=""
  docker run --rm -v "$W/c":/data "$OLD_IMAGE" chmod -R a+rwX /data
  SESSION_SECRET="$SECRET" DATA_DIR="$W/c" node "$DD" snapshot - "$W/seed-c.json" "$W/c-avant.json" 2>/dev/null | tail -n1 | sed 's/^/   Avant : /' | tee -a "$REPORT"
  t0=$(date +%s%3N)
  if start "$W/new" "$W/c" "$W/c-new.log"; then
    say "   Code actuel : démarre en $(( $(date +%s%3N) - t0 )) ms ; $(grep -c 'migration [0-9]* .*applied' "$W/c-new.log") migrations appliquées ; copie : $(ls "$W"/c/*.pre-v*.bak 2>/dev/null | xargs -r -n1 basename)"
    SESSION_SECRET="$SECRET" DATA_DIR="$W/c" node "$DD" snapshot "$W/new" "$W/seed-c.json" "$W/c-apres.json" --url "$URL" 2>/dev/null | tail -n1 | sed 's/^/   Après : /' | tee -a "$REPORT"
    if ! node "$DD" compare "$W/c-avant.json" "$W/c-apres.json" --allow-health-probe-time 2>&1 | grep -v Experimental | sed 's/^/   /' | tee -a "$REPORT"; then
      drill_fail "B. Les données après migration ne correspondent pas à l'ancienne image"
    fi
  else drill_fail "B. Le code actuel ne démarre pas sur ces données"; tail -10 "$W/c-new.log" | tee -a "$REPORT"; fi
  stop
elif [ "$OLD_IMAGE" = "-" ]; then drill_skip "B. Ancienne image désactivée explicitement (RELQ_OLD_IMAGE=-)"
else drill_skip "B. Ancienne image indisponible : $OLD_IMAGE"; fi
say "Fin : $(date '+%H:%M:%S')"
drill_finish
