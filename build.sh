#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
BLOOD_23="${BLOOD_23:-blood}"
mkdir -p out
export BLOOD_23="$(command -v "$BLOOD_23")"
bash tools/microvm/build.sh
install -m 755 tools/microvm/microvm out/microvm
ln -sf microvm out/blood-microvm
echo "Ready in $PWD/out"
