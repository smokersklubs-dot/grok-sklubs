#!/usr/bin/env bash
set -euo pipefail
# NeDO: installation locale Linux x86_64, test GPU réduit, sans entraînement.
# Usage: bash install-nedo.sh [--render]
render=0
if [[ $# -gt 1 || ( $# -eq 1 && "$1" != --render ) ]]; then echo 'Usage: bash install-nedo.sh [--render]' >&2; exit 2; fi
if [[ $# -eq 1 ]]; then render=1; fi
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || { echo 'Linux x86_64 requis par les dépendances officielles.' >&2; exit 1; }
for cmd in git conda nvidia-smi; do command -v "$cmd" >/dev/null || { echo "Prérequis manquant : $cmd" >&2; exit 1; }; done
nvidia-smi
ROOT="${NEDO_WORKSPACE:-$HOME/sklubot-engines/nedo-workspace}"
COMMIT=5f9e94f583e08d7ce4c195ea3aca3c5883dafaa4
mkdir -p "$ROOT"
ROOT=$(cd "$ROOT" && pwd)
REPO="$ROOT/nedo"
ENV="$ROOT/conda-env"
if [[ ! -e "$REPO" ]]; then
  git clone --no-checkout https://github.com/zhojyu/nedo.git "$REPO"
  git -C "$REPO" checkout --detach "$COMMIT"
else
  [[ $(git -C "$REPO" rev-parse HEAD) == "$COMMIT" ]] || { echo 'Dépôt existant à une autre révision ; aucun changement effectué.' >&2; exit 1; }
  [[ -z $(git -C "$REPO" status --porcelain --untracked-files=no) ]] || { echo 'Dépôt modifié ; aucune écriture effectuée.' >&2; exit 1; }
fi
cd "$REPO"
if [[ ! -e "$ENV" ]]; then
  conda env create --prefix "$ENV" -f environment.yml
elif [[ ! -d "$ENV/conda-meta" ]]; then
  echo 'Environnement incomplet ; choisir un nouveau NEDO_WORKSPACE.' >&2; exit 1
fi
conda run --no-capture-output -p "$ENV" python -c 'import torch, warp as wp; assert torch.cuda.is_available(), "CUDA indisponible"; print(torch.__version__, torch.version.cuda, torch.cuda.get_device_name(0)); print("VRAM GiB:", round(torch.cuda.get_device_properties(0).total_memory/2**30,2)); print(torch.ones(1,device="cuda")); wp.init(); print(wp.get_device("cuda:0"))'
# Scène officielle générée procéduralement, réduite pour le premier essai 8 Go.
CFG=$(mktemp "$REPO/examples/configs/sklubot-smoke-XXXXXX.yaml")
trap 'rm -f -- "$CFG"' EXIT
conda run --no-capture-output -p "$ENV" python -c 'import sys,yaml; from pathlib import Path; p=yaml.safe_load(Path("examples/configs/sphere.yaml").read_text()); p["scene"].update(resolution=21,layers=1,sphere_subdivisions=2); p.update(steps=60,save_stride=10,check_stride=20); Path(sys.argv[1]).write_text(yaml.safe_dump(p))' "$CFG"
mkdir -p "$ROOT/outputs"
OUT="$ROOT/outputs/smoke-$(date -u +%Y%m%dT%H%M%SZ)-$$"
conda run --no-capture-output -p "$ENV" python infer.py --config "$CFG" --weights checkpoints/2026-12-05.pt --output "$OUT"
conda run --no-capture-output -p "$ENV" python -c 'import sys,json,numpy as np; from pathlib import Path; p=Path(sys.argv[1]); r=json.loads((p/"result.json").read_text()); assert r["status"]=="complete" and r["steps"]==r["total_steps"]==60,r; d=np.load(p/"rollout.npz",allow_pickle=False); assert np.isfinite(d["positions"]).all(); print(r)' "$OUT"
if [[ "$render" -eq 1 ]]; then
  conda run --no-capture-output -p "$ENV" python -m pip install pyvista imageio-ffmpeg
  conda run --no-capture-output -p "$ENV" python render.py "$OUT"
fi
printf '\nSimulation vérifiée : %s\n' "$OUT"
