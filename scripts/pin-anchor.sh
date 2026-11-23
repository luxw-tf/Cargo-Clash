#!/bin/bash
# anchor-lang 1.0.2 does not pin its macro crates; cargo resolves them to 1.2.x, which breaks `init`.
# Pin every anchor-* crate to 1.0.2 in Cargo.lock.
set -e
source "$(dirname "$0")/wsl-env.sh"
cd "$(dirname "$0")/.."
for c in anchor-attribute-access-control anchor-attribute-account anchor-attribute-constant anchor-attribute-error anchor-attribute-event anchor-attribute-program anchor-derive-accounts anchor-derive-serde anchor-derive-space anchor-syn; do
  cargo update -q -p "$c" --precise 1.0.2
done
grep -A1 -E '^name = "anchor-(syn|derive-accounts|lang)"' Cargo.lock | grep version
