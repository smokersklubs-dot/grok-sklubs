#!/usr/bin/env bash
# Exercice de restauration COMPLET, sur une installation locale isolée, avec les outils du projet :
#   1. code du serveur au commit voulu (scripts/release/prepare-code.sh), lancé sur la machine avec un DATA_DIR jetable
#      (modèle de démonstration, ni planificateur, ni courrier, ni ordinateurs Docker) ;
#   2. données synthétiques (scripts/release/drill-data.mjs) : 3 comptes, 9 bots, messages, souvenirs, compétences,
#      fichiers envoyés, coffre, 2 pages publiques ; plus 2 « ordinateurs de bot » (volumes relq-home-*) remplis ;
#   3. sauvegarde avec deploy/backup.sh tel quel, serveur EN MARCHE (archive chiffrée en entier pour une clé age jetable) ;
#   4. perte simulée (serveur arrêté), puis restauration dans une installation VIDE avec deploy/restore.sh TEL QUEL,
#      réglé sur les noms de l'essai (SKLUBOT_DATA_VOLUME, SKLUBOT_HOME_PREFIX, comme backup.sh) ;
#   5. démarrage du code actuel sur les données restaurées avec le SESSION_SECRET relu dans l'archive, et contrôles :
#      nombre de lignes de chaque table, empreinte de chaque fichier, connexion de chaque compte (et refus d'un mauvais
#      mot de passe), pages publiques, valeurs du coffre déchiffrées, ordinateurs des bots identiques ;
#   6. essais négatifs : archive abîmée (un octet changé) et mauvaise clé age, refusées sans rien toucher ;
#   7. restauration PAR-DESSUS une installation en place : l'ancien contenu est gardé de côté (volumes
#      « avant-restauration-… »), identique à ce qu'il était ; les volumes sklubot-home-* de la machine ne bougent pas.
# Tout est créé sous RELQ_WORK (dossier jetable) et effacé à la fin (sauf le rapport). Ne touche à AUCUN volume
# « sklubot_data » ni « sklubot-home-* » : seulement relq_* et relq-home-*.
#
# Utilisation : scripts/release/restore-drill-local.sh [commit]    (HEAD par défaut)
# Réglages : RELQ_WORK (dossier de travail), RELQ_PORT (18787), RELQ_TOOL_IMAGE (image avec Node, par défaut
# sklubot-server : sert seulement d'outil pour la copie en ligne de la base et les archives des volumes).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
REF="${1:-HEAD}"
W="${RELQ_WORK:-$(mktemp -d "${TMPDIR:-/tmp}/relq-drill-XXXXXX")}"; mkdir -p "$W"; W="$(cd "$W" && pwd)"
PORT="${RELQ_PORT:-18787}"; URL="http://127.0.0.1:$PORT"
TOOL="${RELQ_TOOL_IMAGE:-sklubot-server}"
REPORT="$W/rapport.txt"
export RELQ_TMP="$W" TMPDIR="$W"
DD="$ROOT/scripts/release/drill-data.mjs"
SRV_PID=""
say() { printf '%s\n' "$*" | tee -a "$REPORT"; }
source "$ROOT/scripts/release/drill-result.sh"
ms() { date +%s%3N; }

cleanup() {
  [ -n "$SRV_PID" ] && kill "$SRV_PID" 2>/dev/null || true
  for v in relq_src_data relq_dst_data relq_neg_data $(docker volume ls -q --filter name=^relq-home-) $(docker volume ls -q --filter 'name=^avant-restauration-.*-relq'); do docker volume rm -f "$v" >/dev/null 2>&1 || true; done
  # Les fichiers écrits par les conteneurs (root) : effacés par un conteneur, puis le dossier.
  docker run --rm -v "$W":/w "$TOOL" sh -c 'rm -rf /w/src /w/dst /w/neg /w/backups /w/code /w/deploy /w/tmp*' >/dev/null 2>&1 || true
  find "$W" -mindepth 1 -maxdepth 1 ! -name 'rapport.txt' ! -name '*.json' -exec rm -rf {} + 2>/dev/null || true
  rm -f "$W/seed.json" "$W/secrets.env" # mots de passe et secrets d'essai : jamais gardés
}
trap cleanup EXIT

start_server() { # $1 data dir, $2 session secret, $3 log
  ( cd "$W/code" && exec env DATA_DIR="$1" PORT="$PORT" PUBLIC_URL="$URL" SESSION_SECRET="$2" DEMO_MODE=1 DEMO_STEP_MS=0 \
      OPEN_SIGNUP=1 EMAIL_VERIFICATION=0 NO_SCHEDULER=1 COMPUTER=browser SHELL_ENABLED=0 MAIL_SMTP_PORT=0 \
      FILE_SNAPSHOTS=0 VOICE_LOCAL=0 NODE_ENV=production node server/dist/index.js >"$3" 2>&1 ) &
  SRV_PID=$!
  for _ in $(seq 1 120); do
    curl -s -m 2 "$URL/api/health" 2>/dev/null | grep -q '"ok":true' && return 0
    kill -0 "$SRV_PID" 2>/dev/null || { tail -20 "$3" >&2; return 1; }
    sleep 0.25
  done
  return 1
}
stop_server() { [ -n "$SRV_PID" ] && { pkill -TERM -P "$SRV_PID" 2>/dev/null || true; kill "$SRV_PID" 2>/dev/null || true; wait "$SRV_PID" 2>/dev/null || true; }; SRV_PID=""; sleep 1; }
bind_volume() { mkdir -p "$2"; docker volume create --driver local --opt type=none --opt o=bind --opt device="$2" "$1" >/dev/null; }
home_hash() { docker run --rm -v "$1":/h:ro "$TOOL" sh -c 'cd /h && find . -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-16; find . -type f | wc -l' | paste -sd' '; }

: > "$REPORT"
say "Exercice de restauration local — $(date '+%Y-%m-%d %H:%M:%S %Z')"
say "Dossier : $W ; disque libre au départ : $(df -h "$W" | awk 'NR==2{print $4}')"
SHA="$("$ROOT/scripts/release/prepare-code.sh" "$REF" "$W/code" | tail -n1)"
say "Code : $SHA (server/dist construit par tsc)"

# ── 1-2. Installation source et données ──────────────────────────────────────────────────────────────────────────
SECRET="relq-$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
printf 'SESSION_SECRET=%s\nSKLUBOT_SESSION_SECRET=%s\n' "$SECRET" "$SECRET" > "$W/secrets.env"; chmod 600 "$W/secrets.env"
bind_volume relq_src_data "$W/src"
start_server "$W/src" "$SECRET" "$W/src.log"
if SEED_SUMMARY="$(node "$DD" seed "$URL" "$W/seed.json" 2>/dev/null | tail -n1)"; then
  say "Données d'essai : $SEED_SUMMARY"
else drill_fail "Création des données synthétiques impossible"; exit 1; fi
stop_server
if PAGES_SUMMARY="$( (cd "$W/code" && DATA_DIR="$W/src" PUBLIC_URL="$URL" SESSION_SECRET="$SECRET" NO_SCHEDULER=1 COMPUTER=browser node "$DD" pages "$W/code" "$W/seed.json" 2>/dev/null) | tail -n1)"; then
  say "Pages : $PAGES_SUMMARY"
else drill_fail "Publication des pages synthétiques impossible"; exit 1; fi
BOT1="$(node -e 'const s=require(process.argv[1]);console.log(s.accounts[0].bots[0].id, s.accounts[1].bots[0].id)' "$W/seed.json")"
for b in $BOT1; do
  docker volume create "relq-home-$b" >/dev/null
  docker run --rm -v "relq-home-$b":/h "$TOOL" sh -c 'mkdir -p /h/.config/sklubot /h/files /h/.local/bin && head -c 3000000 /dev/urandom > /h/files/gros.bin && echo "connexion=essai" > /h/.config/sklubot/session && printf "#!/bin/sh\necho outil\n" > /h/.local/bin/outil && chmod 755 /h/.local/bin/outil'
done
declare -A HOMES=()
for v in $(docker volume ls -q --filter name=^relq-home-); do HOMES[$v]="$(home_hash "$v")"; done
say "Ordinateurs de bot (volumes) : ${#HOMES[@]}"

start_server "$W/src" "$SECRET" "$W/src2.log"   # la sauvegarde se fait serveur en marche, comme en vrai
# Connexions d'abord (elles écrivent : sessions, journal, alerte « nouvel appareil »), puis l'état de référence, puis
# tout de suite la sauvegarde : sans planificateur ni visite, rien n'écrit entre les deux.
DATA_DIR="$W/src" SESSION_SECRET="$SECRET" node "$DD" snapshot "$W/code" "$W/seed.json" "$W/avant-connexions.json" --url "$URL" | tail -n1 | sed 's/^/Source (connexions) : /' | tee -a "$REPORT"
sleep 2
DATA_DIR="$W/src" SESSION_SECRET="$SECRET" node "$DD" snapshot "$W/code" "$W/seed.json" "$W/avant.json" | tail -n1 | sed 's/^/Avant (référence) : /' | tee -a "$REPORT"

# ── 3. Sauvegarde (deploy/backup.sh, tel quel) ───────────────────────────────────────────────────────────────────
age-keygen -o "$W/cle-age.txt" 2>/dev/null; RCPT="$(age-keygen -y "$W/cle-age.txt")"
printf 'SESSION_SECRET=%s\n' "$SECRET" > "$W/app.env"
t0=$(ms)
SKLUBOT_ENV_FILE="$W/app.env" SKLUBOT_DATA_VOLUME=relq_src_data SKLUBOT_HOME_PREFIX=relq-home- SKLUBOT_APP_IMAGE="$TOOL" \
  SKLUBOT_BACKUP_AGE_RECIPIENT="$RCPT" bash "$ROOT/deploy/backup.sh" "$W/backups" >"$W/backup.log" 2>&1 || { drill_fail "Le script de sauvegarde a échoué"; cat "$W/backup.log" >&2; exit 1; }
t1=$(ms)
ARCH="$(ls -1 "$W"/backups/sklubot-sauvegarde-*.tar.age | tail -n1)"
if tar tf "$ARCH" >/dev/null 2>&1; then drill_fail "L'archive s'ouvre sans la clé"; fi
CLEAR="$W/archive-en-clair.tar"; age -d -i "$W/cle-age.txt" -o "$CLEAR" "$ARCH"   # pour les contrôles ci-dessous seulement
say "Sauvegarde : $(basename "$ARCH"), $(du -h "$ARCH" | cut -f1), en $(( (t1 - t0) )) ms — $(tail -n2 "$W/backup.log" | head -n1)"
if grep -q '"ok":true' "$W/src/backup-status.json"; then say "  backup-status.json : ok (lu par /api/health)"
else drill_fail "backup-status.json ne confirme pas une sauvegarde réussie"; fi
stop_server

# ── 4. Perte simulée, restauration dans une installation vide ────────────────────────────────────────────────────
# deploy/restore.sh tel quel, réglé comme backup.sh sur les noms de l'essai (aucune copie modifiée du script).
restore() { # $1 volume de données, $2 archive, $3 clé privée (celle de l'essai par défaut)
  SKLUBOT_ENV_FILE="$W/app.env" SKLUBOT_DATA_VOLUME="$1" SKLUBOT_HOME_PREFIX=relq-home- SKLUBOT_TOOL_IMAGE="$TOOL" \
    SKLUBOT_APP_IMAGE="$TOOL" SKLUBOT_RESTORE_YES=OUI SKLUBOT_BACKUP_AGE_IDENTITY="${3:-$W/cle-age.txt}" bash "$ROOT/deploy/restore.sh" "$2"
}
MACHINE_HOMES="$(docker volume ls -q --filter name=^sklubot-home- | sort | sha256sum | cut -c1-16) ($(docker volume ls -q --filter name=^sklubot-home- | wc -l) volumes)"
say "Script : deploy/restore.sh tel quel (SKLUBOT_DATA_VOLUME=relq_dst_data, SKLUBOT_HOME_PREFIX=relq-home-)"
for v in "${!HOMES[@]}"; do docker volume rm -f "$v" >/dev/null; done   # perte des ordinateurs aussi
bind_volume relq_dst_data "$W/dst"
t2=$(ms)
restore relq_dst_data "$ARCH" >"$W/restore.log" 2>&1 || { drill_fail "La restauration dans l'installation vide a échoué"; cat "$W/restore.log" >&2; exit 1; }
t3=$(ms)
RSECRET="$(tar xOf "$CLEAR" ./secrets.env.age | age -d -i "$W/cle-age.txt" | sed -n 's/^SESSION_SECRET=//p' | tail -n1)"
if [ "$RSECRET" = "$SECRET" ]; then say "Secrets : SESSION_SECRET relu dans l'archive (age) = celui d'origine"
else drill_fail "Le secret relu dans l'archive ne correspond pas à celui d'origine"; fi
DATA_DIR="$W/dst" node "$DD" snapshot - "$W/seed.json" "$W/restaure-froid.json" | tail -n1 | sed 's/^/Restauré (avant démarrage) : /' | tee -a "$REPORT"
start_server "$W/dst" "$RSECRET" "$W/dst.log"
t4=$(ms)
say "Restauration : script $(( t3 - t2 )) ms ; jusqu'à /api/health ok : $(( t4 - t2 )) ms"
DATA_DIR="$W/dst" SESSION_SECRET="$RSECRET" node "$DD" snapshot "$W/code" "$W/seed.json" "$W/apres.json" --url "$URL" | tail -n1 | sed 's/^/Après : /' | tee -a "$REPORT"
say "Comparaison avant / restauré (avant démarrage) :"
if ! node "$DD" compare "$W/avant.json" "$W/restaure-froid.json" 2>&1 | sed 's/^/  /' | tee -a "$REPORT"; then
  drill_fail "Les données restaurées à froid diffèrent de la sauvegarde"
fi
say "Comparaison avant / après démarrage et connexions :"
# /api/health n'autorise que monitor.probe.at à varier ici ; la comparaison à froid ci-dessus reste stricte.
if ! node "$DD" compare "$W/avant.json" "$W/apres.json" --allow sessions,audit,known_devices,notify_log,sign_in_alerts --allow-health-probe-time 2>&1 | sed 's/^/  /' | tee -a "$REPORT"; then
  drill_fail "Les données restaurées après reconnexion présentent un écart non autorisé"
fi
for v in "${!HOMES[@]}"; do
  now="$(docker volume inspect "$v" >/dev/null 2>&1 && home_hash "$v" || echo absent)"
  if [ "$now" = "${HOMES[$v]}" ]; then say "  ordinateur $v : identique (${HOMES[$v]})"
  else drill_fail "Ordinateur $v différent : ${HOMES[$v]} → $now"; fi
done
stop_server

# ── 6. Essais négatifs ───────────────────────────────────────────────────────────────────────────────────────────
CORRUPT_DIR="$W/corrupted-archive"
mkdir -p "$CORRUPT_DIR"
tar xf "$CLEAR" -C "$CORRUPT_DIR"
if [ ! -f "$CORRUPT_DIR/db.sqlite" ] || ! grep -Eq '^[[:xdigit:]]{64} [ *](\./)?db\.sqlite$' "$CORRUPT_DIR/SHA256SUMS"; then
  drill_fail "L'archive synthétique ne contient pas db.sqlite couvert par SHA256SUMS"; exit 1
fi
SIZE=$(stat -c %s "$CORRUPT_DIR/db.sqlite"); OFF=$(( SIZE / 2 ))
node -e 'const fs=require("node:fs"),f=fs.openSync(process.argv[1],"r+"),b=Buffer.alloc(1),off=Number(process.argv[2]);
if(fs.readSync(f,b,0,1,off)!==1)throw Error("No archive byte to corrupt");b[0]^=1;
if(fs.writeSync(f,b,0,1,off)!==1)throw Error("Archive byte was not changed");fs.closeSync(f)' "$CORRUPT_DIR/db.sqlite" "$OFF"
# Keep the original SHA256SUMS: only a checksummed database byte changes, never TAR padding.
tar cf "$W/abimee.tar" -C "$CORRUPT_DIR" .
bind_volume relq_neg_data "$W/neg"; echo témoin > "$W/neg/temoin.txt"
NEGATIVE_BEFORE="$(home_hash relq_neg_data)"
if restore relq_neg_data "$W/abimee.tar" >"$W/neg.log" 2>&1; then
  drill_fail "L'archive abîmée a été acceptée"
else
  if [ "$(cat "$W/neg/temoin.txt" 2>/dev/null)" = "témoin" ] && [ "$(home_hash relq_neg_data)" = "$NEGATIVE_BEFORE" ]; then say "Archive abîmée (1 octet) : refusée, données en place intactes — « $(tail -n1 "$W/neg.log") »"
  else drill_fail "Le refus de l'archive abîmée a altéré les données déjà présentes"; fi
fi
age-keygen -o "$W/autre-cle.txt" 2>/dev/null
if restore relq_neg_data "$ARCH" "$W/autre-cle.txt" >"$W/neg2.log" 2>&1; then drill_fail "Une autre clé age ouvre l'archive"
elif [ "$(home_hash relq_neg_data)" = "$NEGATIVE_BEFORE" ]; then say "Mauvaise clé age : refusée, données en place intactes — « $(tail -n1 "$W/neg2.log") »"
else drill_fail "Le refus de la mauvaise clé a altéré les données déjà présentes"; fi

# ── 7. Restauration par-dessus une installation en place : l'ancien contenu est gardé de côté ───────────────────────
before="$(home_hash relq_dst_data)"
declare -A HB=(); for v in "${!HOMES[@]}"; do HB[$v]="$(home_hash "$v")"; done
if restore relq_dst_data "$ARCH" >"$W/restore2.log" 2>&1; then
  ok7=1
  aside="$(docker volume ls -q --filter 'name=^avant-restauration-.*-relq_dst_data$' | head -n1)"
  [ -n "$aside" ] && [ "$(home_hash "$aside")" = "$before" ] && say "Par-dessus une installation en place : ancien contenu des données gardé dans $aside, identique ($before)" || { ok7=0; drill_fail "Ancien contenu des données non gardé ($aside)"; }
  for v in "${!HOMES[@]}"; do
    a="$(docker volume ls -q --filter "name=^avant-restauration-.*-$v\$" | head -n1)"
    [ -n "$a" ] && [ "$(home_hash "$a")" = "${HB[$v]}" ] || { ok7=0; drill_fail "Ancien contenu de $v non gardé"; }
  done
  if [ "$ok7" = 1 ]; then say "  ordinateurs : ${#HOMES[@]}/${#HOMES[@]} anciens contenus gardés de côté, identiques ; message : « $(tail -n1 "$W/restore2.log") »"; fi
else drill_fail "Restauration par-dessus une installation en place — $(tail -n3 "$W/restore2.log" | tr '\n' ' ')"; fi
NOW_HOMES="$(docker volume ls -q --filter name=^sklubot-home- | sort | sha256sum | cut -c1-16) ($(docker volume ls -q --filter name=^sklubot-home- | wc -l) volumes)"
if [ "$NOW_HOMES" = "$MACHINE_HOMES" ]; then say "Inventaire des volumes sklubot-home-* de la machine (autres travaux) : inchangé, $NOW_HOMES"
else drill_fail "Volumes sklubot-home-* de la machine changés : $MACHINE_HOMES → $NOW_HOMES"; fi

say "RPO (perte possible) : celle de l'intervalle entre deux sauvegardes — 24 h avec la tâche cron conseillée (docs/SAUVEGARDE.md) ;"
say "  /api/health ne signale « backup_old » qu'après 26 h."
say "Fin : $(date '+%H:%M:%S')"
DRILL_STATUS=0
drill_finish || DRILL_STATUS=$?
cp "$REPORT" "$W/../rapport-restauration-$(date +%Y%m%d-%H%M%S).txt" 2>/dev/null || true
exit "$DRILL_STATUS"
