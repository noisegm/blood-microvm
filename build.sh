#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
BLOOD_30="${BLOOD_30:-blood}"
mkdir -p out
BLOOD_30="$(command -v "$BLOOD_30")" || { echo "Blood 0.0.30 required. Set BLOOD_30 to its absolute path." >&2; exit 1; }
export BLOOD_30
bash tools/microvm/build.sh
install -m 755 tools/microvm/microvm out/microvm
ln -sf microvm out/blood-microvm
echo "Ready in $PWD/out"
