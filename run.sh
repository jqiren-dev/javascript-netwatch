#!/usr/bin/env bash
# Live capture needs root; sudo may reset PATH, so pass the absolute interpreter path.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
PY="$(command -v python3 || true)"
if [ -z "$PY" ]; then
  echo "python3 not found. Enter the dev shell first:  nix-shell   (or: nix develop)" >&2
  exit 1
fi
for a in "$@"; do
  if [ "$a" = "--demo" ] || [ "$a" = "--read" ]; then exec "$PY" netwatch.py "$@"; fi
done
exec sudo "$PY" netwatch.py "$@"
