#!/bin/sh
# Installation locale de sklubot-cli : copie dans ~/.local/share/sklubot-cli
# et crée la commande ~/.local/bin/sklubot. Aucun droit administrateur, aucun réseau.
set -eu
SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/.local/share/sklubot-cli"
BIN="$HOME/.local/bin"
mkdir -p "$DEST" "$BIN"
cp -R "$SRC/src" "$SRC/package.json" "$DEST/"
chmod +x "$DEST/src/sklubot.mjs"
printf '#!/bin/sh\nexec node "%s/src/sklubot.mjs" "$@"\n' "$DEST" > "$BIN/sklubot"
chmod +x "$BIN/sklubot"
echo "Installé : $BIN/sklubot"
echo "Si la commande n'est pas trouvée, ajoute ~/.local/bin à ton PATH."
echo "Ensuite : sklubot connexion"
