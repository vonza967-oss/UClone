#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

"$ROOT_DIR/scripts/check-toolchain.sh"

if [[ ! -f package-lock.json ]]; then
  echo "::error title=Missing package-lock.json::This repo uses npm and requires package-lock.json."
  exit 1
fi

tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/uclone-dependency-integrity.XXXXXX")"

cleanup() {
  rm -rf "$tmp_dir"
}

trap cleanup EXIT

cp package.json package-lock.json "$tmp_dir"/

if [[ -f .npmrc ]]; then
  cp .npmrc "$tmp_dir"/
fi

echo "Checking package-lock.json can be regenerated without changes..."
(
  cd "$tmp_dir"
  npm install --package-lock-only --include=optional --ignore-scripts --no-audit --no-fund
)

if ! cmp -s package-lock.json "$tmp_dir/package-lock.json"; then
  echo "::error title=package-lock.json is stale::Run npm install --package-lock-only --include=optional and commit package-lock.json."
  diff -u package-lock.json "$tmp_dir/package-lock.json" | sed -n '1,200p' || true
  exit 1
fi

echo "Checking clean npm ci install path..."
(
  cd "$tmp_dir"
  npm ci --include=optional --no-audit --no-fund
)

echo "Checking dependency audit at moderate severity..."
npm audit --audit-level=moderate

echo "Dependency integrity checks passed."
