#!/usr/bin/env bash
# Installe Sklubot sur un VPS Linux (Ubuntu ou Debian), en une fois.
#
#   curl -fsSL https://raw.githubusercontent.com/smokersklubs-dot/grok-sklubs/main/deploy/install.sh | sudo bash
#
# Ce que fait ce script : installe Docker s'il manque, récupère Sklubot dans /opt/sklubot, te pose trois
# questions (nom de domaine, clé de modèle, rien d'autre d'obligatoire), écrit la configuration, construit
# et démarre le tout avec le HTTPS automatique. Il peut être relancé sans risque : il garde ta configuration
# et tes données.
#
# Sans questions (pour automatiser), fournis les réponses en variables :
#   SKLUBOT_DOMAIN=bots.exemple.fr ANTHROPIC_API_KEY=... bash install.sh
# Facultatif : SKLUBOT_FIRST_BOT_NAME / SKLUBOT_FIRST_BOT_LABEL (nom et rôle du premier bot de chaque compte ;
# écrits dans .env seulement s'ils sont fournis, sinon « Juno » / « Bras droit »), SKLUBOT_MAX_BOTS (nombre de bots
# au plus sur toute l'installation ; 0 = sans limite).
set -euo pipefail

REPO="${SKLUBOT_REPO:-https://github.com/smokersklubs-dot/grok-sklubs.git}"
BRANCH="${SKLUBOT_BRANCH:-main}"
DIR="${SKLUBOT_DIR:-/opt/sklubot}"
COMPOSE="docker compose -f docker-compose.vps.yml"

say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
info() { printf '  %s\n' "$*"; }
die()  { printf '\n\033[31mErreur : %s\033[0m\n' "$*" >&2; exit 1; }

# Les questions se lisent sur le terminal, même quand le script arrive par "curl | bash".
# Code à usage unique pour créer le premier compte : sans lui, quelqu'un qui tomberait sur le serveur juste
# installé (avant toi) ne pourrait pas en prendre possession. Il ne sert plus une fois le premier compte créé.
new_setup_code() { openssl rand -hex 6 | sed 's/\(....\)\(....\)\(....\)/\1-\2-\3/'; }

# >>> sslip
# HTTPS sans nom de domaine : sslip.io répond, pour un nom comme « 51-15-7-9.sslip.io », l'adresse 51.15.7.9
# (https://sslip.io : « 1-2-3-4.sslip.io » donne 1.2.3.4 ; un certificat Let's Encrypt s'obtient par le défi HTTP-01,
# que Caddy fait seul). Seulement pour une adresse IPv4 publique : rien pour une adresse privée ou locale.
sslip_host() {
  local ip="$1" a b c d
  [[ "$ip" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || return 0
  a=${BASH_REMATCH[1]}; b=${BASH_REMATCH[2]}; c=${BASH_REMATCH[3]}; d=${BASH_REMATCH[4]}
  for x in "$a" "$b" "$c" "$d"; do [ "$x" -le 255 ] || return 0; done
  if [ "$a" -eq 0 ] || [ "$a" -eq 10 ] || [ "$a" -eq 127 ] || [ "$a" -ge 224 ] || { [ "$a" -eq 169 ] && [ "$b" -eq 254 ]; } \
    || { [ "$a" -eq 172 ] && [ "$b" -ge 16 ] && [ "$b" -le 31 ]; } || { [ "$a" -eq 192 ] && [ "$b" -eq 168 ]; } \
    || { [ "$a" -eq 100 ] && [ "$b" -ge 64 ] && [ "$b" -le 127 ]; }; then return 0; fi
  printf '%s-%s-%s-%s.sslip.io\n' "$a" "$b" "$c" "$d"
}
# <<< sslip

ask() { # ask VARIABLE "question" [secret]
  local var="$1" prompt="$2" secret="${3:-}" answer=""
  if [ -n "${!var:-}" ]; then return; fi
  # No terminal to ask on (automation): keep the answer empty.
  if ! { : </dev/tty; } 2>/dev/null; then printf -v "$var" '%s' ""; return; fi
  if [ -n "$secret" ]; then read -r -s -p "  $prompt " answer </dev/tty; echo; else read -r -p "  $prompt " answer </dev/tty; fi
  printf -v "$var" '%s' "$answer"
}

[ "$(id -u)" -eq 0 ] || die "lance ce script en administrateur (ajoute sudo devant)."
command -v apt-get >/dev/null 2>&1 || command -v docker >/dev/null 2>&1 || die "ce script est prévu pour Ubuntu ou Debian."

say "1/5  Préparation du serveur"
if ! command -v git >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1 || ! command -v openssl >/dev/null 2>&1; then
  apt-get update -qq && apt-get install -y -qq git curl openssl ca-certificates >/dev/null
fi
if ! command -v docker >/dev/null 2>&1; then
  info "Installation de Docker…"
  curl -fsSL https://get.docker.com | sh >/dev/null
fi
docker compose version >/dev/null 2>&1 || die "Docker est là mais sans « docker compose ». Mets Docker à jour, puis relance."
docker info >/dev/null 2>&1 || { systemctl enable --now docker >/dev/null 2>&1 || true; sleep 3; docker info >/dev/null 2>&1 || die "Docker ne démarre pas."; }
info "Docker $(docker version --format '{{.Server.Version}}') prêt."

MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
[ "$MEM_MB" -ge 3500 ] || info "Attention : ce serveur a ${MEM_MB} Mo de mémoire. Compte 2 Go par ordinateur de bot éveillé ; avec moins de 4 Go, un seul bot à la fois sera confortable."

say "2/5  Récupération de Sklubot dans $DIR"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" fetch --quiet origin "$BRANCH" && git -C "$DIR" checkout --quiet "$BRANCH" && git -C "$DIR" pull --quiet --ff-only origin "$BRANCH"
  info "Mis à jour."
elif [ -f "$DIR/docker-compose.vps.yml" ]; then
  info "Dossier déjà présent (copié à la main) : je l'utilise tel quel."
else
  git clone --quiet --depth 1 --branch "$BRANCH" "$REPO" "$DIR"
  info "Téléchargé."
fi
cd "$DIR"
# Petit serveur : un fichier d'échange s'il n'y en a pas, et earlyoom qui arrête d'abord un navigateur de bot plutôt
# que de laisser la machine geler (règles dans deploy/memory-guard.sh ; sans risque à relancer, jamais bloquant).
if [ "${SKLUBOT_SKIP_MEMORY_GUARD:-0}" != "1" ] && [ -f deploy/memory-guard.sh ]; then
  bash deploy/memory-guard.sh || info "Protection mémoire : non appliquée (sans gravité)."
fi

say "3/5  Configuration"
if [ -f .env ] && grep -q '^SKLUBOT_SESSION_SECRET=.\{32,\}' .env; then
  info "Configuration existante conservée ($DIR/.env)."
else
  info "Nom de domaine : il doit déjà pointer vers l'adresse IP de ce serveur (enregistrement A)."
  info "Laisse vide pour essayer tout de suite sans domaine : HTTPS quand même, avec un nom gratuit en sslip.io."
  ask SKLUBOT_DOMAIN "Nom de domaine (ex. bots.exemple.fr) :"
  SKLUBOT_DOMAIN="${SKLUBOT_DOMAIN#http://}"; SKLUBOT_DOMAIN="${SKLUBOT_DOMAIN#https://}"; SKLUBOT_DOMAIN="${SKLUBOT_DOMAIN%%/*}"
  info "Clé de modèle Claude (console.anthropic.com). Laisse vide pour démarrer en mode démo, sans clé ni coût."
  ask ANTHROPIC_API_KEY "Clé ANTHROPIC_API_KEY :" secret

  if [ -n "$SKLUBOT_DOMAIN" ]; then
    PUBLIC_URL="https://$SKLUBOT_DOMAIN"; SITE="$SKLUBOT_DOMAIN"
  else
    IP="${SKLUBOT_PUBLIC_IP:-$(curl -fsS -m 8 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')}"
    SSLIP="$(sslip_host "$IP")"
    if [ -n "$SSLIP" ] && [ "${SKLUBOT_NO_SSLIP:-0}" != "1" ]; then
      # Le port 80 et le port 443 doivent être ouverts : Let's Encrypt vérifie le nom en passant par le port 80.
      PUBLIC_URL="https://$SSLIP"; SITE="$SSLIP"
      info "Adresse avec HTTPS : $PUBLIC_URL (nom fourni par sslip.io, qui renvoie vers l'IP $IP)."
    else
      # Repli : http simple sur l'adresse IP (adresse privée, IPv6, ou SKLUBOT_NO_SSLIP=1). Tout marche, mais sans
      # chiffrement : le mot de passe passe en clair sur le réseau, les clés d'accès et l'installation sur le téléphone
      # ne sont pas proposées par les navigateurs. À réserver à un essai ou à un réseau local.
      PUBLIC_URL="http://$IP"; SITE=":80"
      info "Sans domaine ni sslip.io : http simple sur $IP, non chiffré (essai ou réseau local seulement)."
    fi
  fi
  umask 077
  cat > .env <<ENV
# Écrit par deploy/install.sh. Modifie ce fichier puis relance : $COMPOSE up -d
SKLUBOT_PUBLIC_URL=$PUBLIC_URL
SKLUBOT_SITE_ADDRESS=$SITE
SKLUBOT_SESSION_SECRET=$(openssl rand -hex 32)
SKLUBOT_SETUP_CODE=$(new_setup_code)
ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY:-}
XAI_API_KEY=${XAI_API_KEY:-}
OPENAI_API_KEY=${OPENAI_API_KEY:-}
SKLUBOT_DEMO_MODE=$([ -n "${ANTHROPIC_API_KEY:-}${XAI_API_KEY:-}${OPENAI_API_KEY:-}" ] && echo 0 || echo 1)
SKLUBOT_OPEN_SIGNUP=0
SKLUBOT_MAX_DESKTOPS=$([ "$MEM_MB" -ge 7500 ] && echo 4 || { [ "$MEM_MB" -ge 3500 ] && echo 2 || echo 1; })
SKLUBOT_DESKTOP_MEMORY=2g
# Voix du serveur (whisper.cpp + Piper, ~0,5 à 1,4 Go selon les voix utilisées, + Kokoro ci-dessous) : coupée d'office sous 2 Go de mémoire ; 1 pour la remettre.
SKLUBOT_VOICE_LOCAL=$([ "$MEM_MB" -ge 1900 ] && echo 1 || echo 0)
# Kokoro (voix gratuites de meilleure qualité, ~1 à 1,5 Go de plus) : en veille sous 3,5 Go de mémoire (Piper suffit) ; 1 pour l'activer.
SKLUBOT_KOKORO=$([ "$MEM_MB" -ge 3500 ] && echo 1 || echo 0)
# Reconnaissance vocale : modèle « small » (bien meilleur en français, ~1 Go) ; « base » (~0,4 Go) sous 3,5 Go de mémoire.
WHISPER_MODEL=$([ "$MEM_MB" -ge 3500 ] && echo small || echo base)
WHISPER_MEM_LIMIT=$([ "$MEM_MB" -ge 3500 ] && echo 2g || echo 1g)
${SKLUBOT_HTTP_PORT:+SKLUBOT_HTTP_PORT=$SKLUBOT_HTTP_PORT}
${SKLUBOT_HTTPS_PORT:+SKLUBOT_HTTPS_PORT=$SKLUBOT_HTTPS_PORT}
${CADDY_IMAGE:+CADDY_IMAGE=$CADDY_IMAGE}
ENV
  chmod 600 .env
  info "Configuration écrite dans $DIR/.env (lisible par l'administrateur seulement)."
fi
# Une configuration écrite par une version précédente n'a pas encore de code d'installation : on l'ajoute.
if ! grep -q '^SKLUBOT_SETUP_CODE=.' .env; then
  umask 077
  printf 'SKLUBOT_SETUP_CODE=%s\n' "$(new_setup_code)" >> .env
fi
# Réglages facultatifs : écrits (ou remplacés) seulement quand ils sont fournis à cette exécution.
set_env() { # set_env CLÉ valeur
  local key="$1" value="$2"
  umask 077
  if grep -q "^$key=" .env; then grep -v "^$key=" .env > .env.tmp && cat .env.tmp > .env && rm -f .env.tmp; fi
  printf '%s=%s\n' "$key" "$value" >> .env
}
[ -n "${SKLUBOT_FIRST_BOT_NAME:-}" ] && set_env SKLUBOT_FIRST_BOT_NAME "$SKLUBOT_FIRST_BOT_NAME" && info "Premier bot de chaque compte : $SKLUBOT_FIRST_BOT_NAME."
[ -n "${SKLUBOT_FIRST_BOT_LABEL:-}" ] && set_env SKLUBOT_FIRST_BOT_LABEL "$SKLUBOT_FIRST_BOT_LABEL"
[ -n "${SKLUBOT_MAX_BOTS:-}" ] && set_env SKLUBOT_MAX_BOTS "$SKLUBOT_MAX_BOTS"
PUBLIC_URL=$(grep '^SKLUBOT_PUBLIC_URL=' .env | cut -d= -f2-)
SETUP_CODE=$(grep '^SKLUBOT_SETUP_CODE=' .env | cut -d= -f2-)

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  info "Pare-feu : ports 80 et 443 ouverts."
fi

# Recommandé, obligatoire si les inscriptions sont ouvertes (revue de sécurité H2) : les ordinateurs des bots ne joignent ni l'hôte, ni le service de métadonnées du
# fournisseur (169.254.169.254), ni les réseaux privés ; Internet et le DNS restent ouverts. Détails : deploy/bots-firewall.sh.
# Non interactif : seulement avec SKLUBOT_BOTS_FIREWALL=1. Désactivable plus tard : sudo bash deploy/bots-firewall.sh off
if command -v iptables >/dev/null 2>&1; then
  if [ -z "${SKLUBOT_BOTS_FIREWALL:-}" ]; then
    ask SKLUBOT_BOTS_FIREWALL "Isoler les ordinateurs des bots du reste du serveur et du réseau privé (recommandé) ? [O/n]"
    case "${SKLUBOT_BOTS_FIREWALL:-}" in n|N|non|Non|no|No) SKLUBOT_BOTS_FIREWALL=0 ;; "") { : </dev/tty; } 2>/dev/null && SKLUBOT_BOTS_FIREWALL=1 || SKLUBOT_BOTS_FIREWALL=0 ;; *) SKLUBOT_BOTS_FIREWALL=1 ;; esac
  fi
  if [ "$SKLUBOT_BOTS_FIREWALL" = 1 ]; then
    if bash deploy/bots-firewall.sh on >/dev/null && bash deploy/bots-firewall.sh persist >/dev/null 2>&1; then
      info "Pare-feu des ordinateurs des bots : en place (et remis à chaque démarrage)."
    else
      info "Pare-feu des ordinateurs des bots : non installé (voir sudo bash deploy/bots-firewall.sh)."
    fi
  fi
fi

say "4/5  Construction et démarrage (5 à 10 minutes la première fois)"
# Le détail de la construction va dans un journal ; en cas d'échec, ses 20 dernières lignes s'affichent.
LOG="$DIR/install.log"
info "Journal détaillé : $LOG"
if [ "${SKLUBOT_SKIP_BUILD:-0}" = "1" ]; then UP=(up -d --no-build); else UP=(up -d --build); fi
if ! $COMPOSE "${UP[@]}" >"$LOG" 2>&1; then
  tail -n 20 "$LOG" | sed 's/^/  | /'
  die "la construction ou le démarrage a échoué (journal complet : $LOG). Corrige la cause, puis relance ce script."
fi

say "5/5  Vérification"
ok=0
for _ in $(seq 1 60); do
  if $COMPOSE exec -T sklubot curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done
[ "$ok" = 1 ] || { $COMPOSE logs --tail 30 sklubot || true; die "Sklubot ne répond pas. Les dernières lignes du journal sont ci-dessus."; }
$COMPOSE logs sklubot 2>/dev/null | grep -E "Computers:|Model providers:|No model provider" | sed 's/^[^|]*| /  /' | tail -2

cat <<DONE

$(printf '\033[1;32m')Sklubot est en ligne : $PUBLIC_URL$(printf '\033[0m')

  • Ouvre cette adresse et crée ton compte avec ce code d'installation (demandé une seule fois) :

        $(printf '\033[1m')$SETUP_CODE$(printf '\033[0m')

    Le premier compte est le tien, les inscriptions se ferment ensuite. Le code est aussi dans $DIR/.env
    (SKLUBOT_SETUP_CODE) ; il ne sert plus à rien une fois ton compte créé.
  • Avec un nom de domaine (ou sslip.io), le certificat HTTPS peut mettre une minute à arriver au premier accès.
    Si l'adresse commence par http:// , la connexion n'est pas chiffrée : ajoute un domaine dès que possible.
  • Téléphone : iPhone → Safari → Partager → Sur l'écran d'accueil.  Android → $PUBLIC_URL/telecharger

  Commandes utiles (dans $DIR) :
    Mettre à jour      bash deploy/update.sh
    Voir le journal    $COMPOSE logs -f sklubot
    Arrêter            $COMPOSE down
    Sauvegarder        bash deploy/backup.sh
    Changer un réglage nano .env   puis   $COMPOSE up -d
    Lien de connexion  $COMPOSE exec sklubot node server/dist/sign-in-link.js ton@adresse.fr
                       (si tu as perdu ton mot de passe : un lien valable 15 minutes, une seule fois)
    Tester un ordinateur de bot  $COMPOSE exec sklubot node server/dist/desk-cli.js
    Tout désinstaller  bash deploy/uninstall.sh   (propose une sauvegarde, demande « OUI »)
DONE
