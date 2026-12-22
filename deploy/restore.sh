#!/usr/bin/env bash
# Remet Sklubot dans l'état d'une sauvegarde faite avec deploy/backup.sh.
# Ce qui est remplacé : le volume de données de CETTE installation (SKLUBOT_DATA_VOLUME) et les ordinateurs des bots
# présents dans l'archive (volumes SKLUBOT_HOME_PREFIX…). Rien d'autre : les autres volumes de la machine (autre
# Sklubot, autres logiciels) ne sont ni lus ni effacés. Avant de remplacer quoi que ce soit, le script montre la liste
# et demande « OUI » (ou SKLUBOT_RESTORE_YES=OUI). L'ancien contenu n'est PAS effacé : il est copié dans des volumes
# « avant-restauration-<date>-<nom> », à effacer soi-même quand tout marche (voir docs/SAUVEGARDE.md).
# Le fichier .env doit être celui de la sauvegarde (même SKLUBOT_SESSION_SECRET), sinon le coffre et les connexions ne s'ouvrent plus.
# Les secrets sont dans l'archive (secrets.env.age ou secrets.env.enc) ou à part (secrets/…) : voir docs/SAUVEGARDE.md.
# Archives chiffrées en entier (….tar.age, ….tar.enc) : il faut la clé privée age (SKLUBOT_BACKUP_AGE_IDENTITY=<fichier>)
# ou la phrase de passe (SKLUBOT_BACKUP_PASSPHRASE_FILE=<fichier>, sinon demandée au clavier). Une mauvaise clé arrête
# tout avant de toucher aux données. Archives en clair (….tar) des deux formats : l'ancien (base dans data.tar.gz) et le
# nouveau (copie en ligne de la base : db.sqlite) ; elles restent acceptées.
# Et celles de la sauvegarde automatique de l'application (sklubot-auto-….tar.gz.age, chiffrées avec age) : il faut
# alors la clé privée (SKLUBOT_BACKUP_AGE_IDENTITY=<fichier>) ; l'image de Sklubot (SKLUBOT_APP_IMAGE, sinon celle du
# conteneur Sklubot) déchiffre, vérifie TOUT avant de toucher aux données, puis restaure (server/dist/backupcheck.js).
# Ces archives ne contiennent pas les ordinateurs des bots : leurs volumes actuels sont laissés tels quels.
#
# Utilisation : deploy/restore.sh <archive>
# Réglages (variables d'environnement, ou lignes du fichier .env à la racine), les mêmes que deploy/backup.sh :
#   SKLUBOT_DATA_VOLUME (sklubot_data) · SKLUBOT_HOME_PREFIX (sklubot-home-) · SKLUBOT_ENV_FILE (.env à la racine)
#   SKLUBOT_APP_IMAGE (image de Sklubot, sinon celle du conteneur Sklubot, sinon sklubot-server)
#   SKLUBOT_TOOL_IMAGE (image qui copie les fichiers : par défaut celle de Sklubot) · SKLUBOT_RESTORE_YES=OUI (sans question)
set -euo pipefail
# Les archives et fichiers temporaires contiennent toutes les données : lisibles par l'administrateur seulement.
umask 077
cd "$(dirname "$0")/.."
ROOT="$PWD"
ENVFILE="${SKLUBOT_ENV_FILE:-$ROOT/.env}"
envfile_get() { [ -f "$ENVFILE" ] || return 0; sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$ENVFILE" | tail -n1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }
setting() { local v="${!1:-}"; [ -n "$v" ] && { printf '%s' "$v"; return; }; envfile_get "$1"; }

ARCHIVE="${1:-}"
[ -f "$ARCHIVE" ] || { echo "Utilisation : deploy/restore.sh <sklubot-sauvegarde-….tar[.age|.enc] | sklubot-auto-….tar.gz.age>" >&2; exit 1; }
ARCHIVE="$(cd "$(dirname "$ARCHIVE")" && pwd)/$(basename "$ARCHIVE")"
VOL="$(setting SKLUBOT_DATA_VOLUME)"; VOL="${VOL:-sklubot_data}"
HOME_PREFIX="$(setting SKLUBOT_HOME_PREFIX)"; HOME_PREFIX="${HOME_PREFIX:-sklubot-home-}" # server/src/linux.ts volumeOf
STAMP="$(date +%Y%m%d-%H%M%S)"
ASIDE_PREFIX="avant-restauration-$STAMP-"
APP_ANY="$(docker ps -aq --filter "volume=$VOL" --filter label=com.docker.compose.service=sklubot | head -n1)"
APP_IMG="$(setting SKLUBOT_APP_IMAGE)"
[ -z "$APP_IMG" ] && [ -n "$APP_ANY" ] && APP_IMG="$(docker inspect -f '{{.Config.Image}}' "$APP_ANY")"
APP_IMG="${APP_IMG:-sklubot-server}"
IMG="$(setting SKLUBOT_TOOL_IMAGE)"; IMG="${IMG:-$APP_IMG}"
docker image inspect "$IMG" >/dev/null 2>&1 || { echo "Image introuvable ($IMG). Indique l'image de Sklubot avec SKLUBOT_APP_IMAGE=…" >&2; exit 1; }
WORK="$(mktemp -d)"
ASIDE=""   # volumes où l'ancien contenu a été copié
PHASE=check
finish() {
  local code=$?
  rm -rf "$WORK"
  [ "$code" = 0 ] && return
  if [ "$PHASE" = aside ] && [ -n "$ASIDE" ]; then # rien n'a encore été remplacé : les copies partielles ne servent à rien
    for v in $ASIDE; do docker volume rm -f "$v" >/dev/null 2>&1 || true; done
    echo "La copie de côté a échoué (place disque ?). Rien n'a été remplacé." >&2
  elif [ "$PHASE" = replace ]; then
    echo "La restauration s'est arrêtée en cours. L'ancien contenu est intact dans :$ASIDE" >&2
  fi
}
trap finish EXIT

# AUTO : une archive de l'application (sklubot-auto-….tar.gz.age). CRYPT : une archive de deploy/backup.sh chiffrée en entier.
AUTO=0; CRYPT=""
case "$ARCHIVE" in *.tar.age) CRYPT=age ;; *.tar.enc) CRYPT=openssl ;; *.age) AUTO=1 ;; esac
if [ "$AUTO" = 1 ] || [ "$CRYPT" = age ]; then
  ID="$(setting SKLUBOT_BACKUP_AGE_IDENTITY)"
  [ -n "$ID" ] && [ -r "$ID" ] || { echo "Archive chiffrée : indique ta clé privée age avec SKLUBOT_BACKUP_AGE_IDENTITY=<fichier>." >&2; exit 1; }
  ID="$(cd "$(dirname "$ID")" && pwd)/$(basename "$ID")"
fi
# Le .tar en clair, sur la sortie. Sans « age » sur la machine, l'image de Sklubot sait lire ce format.
open_archive() {
  case "$CRYPT" in
    age) if command -v age >/dev/null; then age -d -i "$ID" "$ARCHIVE"
         else docker run --rm --network none -v "$ARCHIVE":/b/archive.age:ro -v "$ID":/b/key:ro "$APP_IMG" node --no-warnings server/dist/backupcheck.js decrypt --identity /b/key /b/archive.age; fi ;;
    openssl) openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 ${PF:+-pass "file:$PF"} -in "$ARCHIVE" ;;
    *) cat "$ARCHIVE" ;;
  esac
}
if [ "$AUTO" = 1 ]; then
  docker image inspect "$APP_IMG" >/dev/null 2>&1 || { echo "Image de Sklubot introuvable ($APP_IMG). Indique-la avec SKLUBOT_APP_IMAGE=…" >&2; exit 1; }
  BC=(docker run --rm --network none -v "$ARCHIVE":/b/archive.age:ro -v "$ID":/b/key:ro)
  echo "Vérification complète de l'archive (déchiffrement et empreintes)…"
  "${BC[@]}" "$APP_IMG" node --no-warnings server/dist/backupcheck.js verify --identity /b/key /b/archive.age \
    || { echo "L'archive ne se vérifie pas (mauvaise clé, fichier abîmé, ou image trop ancienne). Rien n'a été changé." >&2; exit 1; }
else
  PF=""
  if [ "$CRYPT" = openssl ]; then
    PF="$(setting SKLUBOT_BACKUP_PASSPHRASE_FILE)"
    if [ -n "$PF" ]; then [ -r "$PF" ] || { echo "Fichier de phrase de passe illisible : $PF. Rien n'a été changé." >&2; exit 1; }
    else [ -t 0 ] || { echo "Archive chiffrée : indique le fichier de la phrase de passe avec SKLUBOT_BACKUP_PASSPHRASE_FILE=<fichier>." >&2; exit 1; }; fi
  fi
  if [ -n "$CRYPT" ]; then
    echo "Déchiffrement et vérification de l'archive…"
    open_archive 2>"$WORK/.erreur" | tar xf - -C "$WORK" 2>/dev/null || {
      case "$CRYPT" in
        age) echo "L'archive ne s'ouvre pas : ce n'est pas la clé privée age de cette sauvegarde, ou le fichier est abîmé (ou incomplet)." >&2 ;;
        openssl) echo "L'archive ne s'ouvre pas : ce n'est pas la phrase de passe de cette sauvegarde, ou le fichier est abîmé (ou incomplet)." >&2 ;;
      esac
      echo "Rien n'a été changé. (Détail : $(tail -n1 "$WORK/.erreur" 2>/dev/null | cut -c1-200))" >&2; exit 1; }
    rm -f "$WORK/.erreur"
    [ -f "$WORK/SHA256SUMS" ] || { echo "Cette archive chiffrée n'a pas ses empreintes : elle est incomplète. Rien n'a été changé." >&2; exit 1; }
  else
    tar xf "$ARCHIVE" -C "$WORK"
  fi
  [ -f "$WORK/data.tar.gz" ] || { echo "Cette archive n'est pas une sauvegarde Sklubot." >&2; exit 1; }
  if [ -f "$WORK/SHA256SUMS" ]; then
    (cd "$WORK" && sha256sum --quiet -c SHA256SUMS) || { echo "Les empreintes de l'archive ne correspondent pas (fichier abîmé ?). Rien n'a été changé." >&2; exit 1; }
  fi
fi
DBREL="sklubot.db"
if [ -f "$WORK/manifest.json" ]; then
  p="$(sed -n 's/.*"dbPath":"\([^"]*\)".*/\1/p' "$WORK/manifest.json")"
  [ -n "$p" ] && DBREL="$p"
fi

# ── Ce qui sera remplacé : seulement les volumes de cette installation ─────────────────────────────────────────────
HOMES=""
for f in "$WORK"/homes/*.tar.gz; do
  [ -e "$f" ] || continue
  v="$(basename "$f" .tar.gz)"
  if ! printf '%s' "$v" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9_.-]*$' || [ "${v#"$HOME_PREFIX"}" = "$v" ]; then
    echo "L'archive contient l'ordinateur « $v », qui ne commence pas par « $HOME_PREFIX » (SKLUBOT_HOME_PREFIX de cette installation)." >&2
    echo "Règle SKLUBOT_HOME_PREFIX comme pour la sauvegarde. Rien n'a été changé." >&2
    exit 1
  fi
  HOMES="$HOMES $v"
done
has_data() { docker volume inspect "$1" >/dev/null 2>&1 && docker run --rm --network none -v "$1":/v:ro "$IMG" sh -c '[ -n "$(ls -A /v)" ]' >/dev/null 2>&1; }
KEEP=""   # volumes dont le contenu actuel sera gardé de côté
describe() { if has_data "$1"; then KEEP="$KEEP $1"; echo "  - $1 : remplacé ; l'ancien contenu est gardé dans $ASIDE_PREFIX$1"; else echo "  - $1 : vide ou absent, rempli depuis l'archive"; fi; }
# Les ordinateurs (conteneurs) de cette installation qui utilisent ces volumes : retirés, le serveur les refait.
COMPUTERS="$(for v in "$VOL" $HOMES; do docker ps -aq --filter label=sklubot=desktop --filter "volume=$v"; done | sort -u | tr '\n' ' ')"

COMPOSE=(docker compose -f docker-compose.vps.yml)
# Installation VPS (ce dossier fait tourner Sklubot) : on l'arrête puis la relance. Ailleurs (Coolify, ou une simple copie
# des scripts), on ne lance RIEN avec ce fichier compose : Sklubot doit déjà être arrêté (depuis Coolify).
VPS=0
[ -n "$("${COMPOSE[@]}" ps -aq sklubot 2>/dev/null)" ] && VPS=1
if [ "$VPS" = 0 ] && [ -n "$(docker ps -q --filter "volume=$VOL" --filter label=com.docker.compose.service=sklubot)" ]; then
  echo "Sklubot tourne encore (hors de ce dossier, par exemple sous Coolify) : arrête-le d'abord, puis relance ce script." >&2; exit 1
fi

echo "Restauration depuis : $ARCHIVE"
echo "Volumes remplacés (et seulement eux) :"
describe "$VOL"
for v in $HOMES; do describe "$v"; done
if [ "$AUTO" = 1 ]; then echo "  (sauvegarde de l'application : les ordinateurs des bots sont laissés tels quels)"; fi
OTHERS="$(docker volume ls -q --filter "name=^$HOME_PREFIX" | while read -r v; do case " $HOMES " in *" $v "*) ;; *) printf ' %s' "$v" ;; esac; done)"
[ -z "$OTHERS" ] || echo "Laissés tels quels (ordinateurs de cette installation absents de l'archive) :$OTHERS"
[ -z "$COMPUTERS" ] || echo "Ordinateurs arrêtés et retirés (le serveur les refait) : $(docker inspect -f '{{.Name}}' $COMPUTERS | sed 's#^/##' | tr '\n' ' ')"
[ "$VPS" = 1 ] && echo "Sklubot (docker-compose.vps.yml) est arrêté pendant la restauration, puis relancé."

if [ "${SKLUBOT_RESTORE_YES:-}" != "OUI" ]; then
  printf 'Tape OUI pour continuer : ' >&2
  answer=""; read -r answer || true
  [ "$answer" = "OUI" ] || { echo "Rien n'a été changé."; exit 1; }
fi

# ── 1. L'ancien contenu, copié de côté (rien n'est encore remplacé) ────────────────────────────────────────────────
PHASE=aside
for v in $KEEP; do
  docker volume create "$ASIDE_PREFIX$v" >/dev/null
  ASIDE="$ASIDE $ASIDE_PREFIX$v"
  docker run --rm --network none -v "$v":/from:ro -v "$ASIDE_PREFIX$v":/to "$IMG" cp -a /from/. /to/
done

# ── 2. Remplacement ────────────────────────────────────────────────────────────────────────────────────────────────
PHASE=replace
if [ "$VPS" = 1 ]; then "${COMPOSE[@]}" stop sklubot >/dev/null 2>&1 || true; fi
[ -z "$COMPUTERS" ] || docker rm -f $COMPUTERS >/dev/null
docker volume create "$VOL" >/dev/null
# server.lock (dans les archives d'avant) : le verrou du serveur sauvegardé, qui ferait refuser le démarrage de celui-ci.
if [ "$AUTO" = 1 ]; then
  mkdir -p "$WORK/meta"
  "${BC[@]}" -v "$VOL":/data -v "$WORK/meta":/meta "$APP_IMG" sh -c 'find /data -mindepth 1 -delete && node --no-warnings server/dist/backupcheck.js extract --identity /b/key /b/archive.age /data --meta /meta && rm -f /data/server.lock*' >/dev/null
else
  docker run --rm --network none -v "$VOL":/data -v "$WORK":/b "$IMG" sh -c 'find /data -mindepth 1 -delete && tar xzf /b/data.tar.gz -C /data && if [ -f /b/db.sqlite ]; then cp /b/db.sqlite "/data/$1"; fi && rm -f /data/server.lock*' sh "$DBREL"
  for v in $HOMES; do
    docker volume create "$v" >/dev/null
    docker run --rm --network none -v "$v":/h -v "$WORK/homes":/b "$IMG" sh -c 'find /h -mindepth 1 -delete && tar xzf "/b/$1.tar.gz" -C /h' sh "$v"
  done
fi
PHASE=done
if [ "$VPS" = 1 ]; then "${COMPOSE[@]}" up -d >/dev/null 2>&1 || true
else echo "Redémarre maintenant Sklubot (par exemple depuis Coolify), avec le même SKLUBOT_SESSION_SECRET que la sauvegarde."; fi
if [ "$AUTO" = 1 ]; then
  echo "Restauration terminée depuis $ARCHIVE (sans les ordinateurs des bots : leurs installations et connexions sont à refaire si besoin)."
  echo "Le SESSION_SECRET de la sauvegarde (à remettre dans .env ou dans Coolify s'il a changé) :"
  echo "  age -d -i <ta-clé-privée> \"$ARCHIVE\" | tar xzO secrets.env | grep SESSION_SECRET"
  echo "  (sans age : docker run --rm -i -v <ta-clé>:/k:ro $APP_IMG node server/dist/backupcheck.js decrypt --identity /k < \"$ARCHIVE\" | tar xzO secrets.env | grep SESSION_SECRET)"
else
  echo "Restauration terminée depuis $ARCHIVE."
  if [ -f "$WORK/secrets.env.age" ] || [ -f "$WORK/secrets.env.enc" ]; then
    echo "Les secrets de cette sauvegarde sont chiffrés dans l'archive. Pour les relire (et remettre SKLUBOT_SESSION_SECRET dans .env) :"
    DEC_AGE="age -d -i <ta-clé-privée-age>"; DEC_ENC="openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass file:<fichier-phrase>"
    case "$CRYPT" in
      age) FIRST="$DEC_AGE \"$ARCHIVE\" | tar xOf -" ;;
      openssl) FIRST="$DEC_ENC -in \"$ARCHIVE\" | tar xOf -" ;;
      *) FIRST="tar xOf \"$ARCHIVE\"" ;;
    esac
    if [ -f "$WORK/secrets.env.age" ]; then echo "  $FIRST ./secrets.env.age | $DEC_AGE"; fi
    if [ -f "$WORK/secrets.env.enc" ]; then echo "  $FIRST ./secrets.env.enc | $DEC_ENC"; fi
  fi
fi
if [ -n "$ASIDE" ]; then
  echo "L'ancien contenu est gardé de côté dans :$ASIDE"
  echo "Quand tout marche, efface-le avec : docker volume rm$ASIDE"
fi
exit 0
