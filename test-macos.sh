#!/usr/bin/env bash
# Run the signed release outside macOS-managed folders. vmnet can refuse a
# binary under Documents even when the same signed file works in /private/tmp.
set -euo pipefail
cd "$(dirname "$0")"
if [[ "$(uname -s):$(uname -m)" != Darwin:arm64 ]]; then
  echo "The Mac guest tests require Apple Silicon." >&2
  exit 1
fi
binary="${MICROVM_BIN:-$PWD/out/microvm}"
if [[ ! -x "$binary" ]]; then
  echo "Run bash build.sh or set MICROVM_BIN to the signed binary." >&2
  exit 1
fi
stage=$(mktemp -d /private/tmp/microvm-tests.XXXXXX)
trap 'rm -f "$stage/microvm" && rmdir "$stage"' EXIT
cp -X "$binary" "$stage/microvm"
cmp "$binary" "$stage/microvm"
codesign --verify --strict "$stage/microvm"
export MICROVM_BIN="$stage/microvm"
cd tools/microvm
if [[ $# == 0 ]]; then set -- *.test.mjs; fi
node --test --test-concurrency=1 "$@"
