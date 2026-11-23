#!/bin/bash
# Build the program inside WSL: bash scripts/build.sh
set -e
source "$(dirname "$0")/wsl-env.sh"
cd "$(dirname "$0")/.."
echo "cargo: $(cargo --version)"; echo "anchor: $(anchor --version)"
anchor build "$@"
