#!/usr/bin/env bash
# Boule 01 : master Tripo (bras baissés, face +X) -> GLB optimisés. Usage : run.sh <master.glb> <dossier de travail> <sortie>
# Préparer les outils HORS du dépôt : cp -r tools/character-lab/tripo/boule-glb /tmp/bg && npm --prefix /tmp/bg install
# puis lancer /tmp/bg/run.sh. Python 3 + numpy + Pillow requis. ~2 Go de disque temporaire, ~7 Go de RAM.
set -euo pipefail
M=$1 W=$2 O=$3; H=$(cd "$(dirname "$0")" && pwd); mkdir -p "$W" "$O"
node "$H/extract.mjs" "$M" "$W"                                                   # textures 8K d'origine
node --max-old-space-size=7000 "$H/reduce.mjs" "$M" /dev/null 99000000 "$W/full"  # maillage réorienté complet (dump)
node --max-old-space-size=4000 "$H/posmap.mjs" "$W/full" 4096 "$W/posfull4096.f32" # position 3D de chaque texel
python3 "$H/inpaint.py" "$W" 4096                                                 # efface yeux/bouche peints, adoucit le bras
python3 "$H/encode.py" "$W" mobile,desktop,ultra                                  # JPEG 2K/1K, 4K/2K, 8K/4K
node --max-old-space-size=7000 "$H/build.mjs" "$M" "$O/boule-01-mobile.glb" 90000 "$W" mobile
node --max-old-space-size=7000 "$H/build.mjs" "$M" "$O/boule-01-desktop.glb" 250000 "$W" desktop
node --max-old-space-size=7000 "$H/build.mjs" "$M" "$O/boule-01-ultra.glb" 600000 "$W" ultra
rm -f "$W/posfull4096.f32" "$W"/full.*                                            # 500 Mo d'intermédiaires
