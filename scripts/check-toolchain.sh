#!/usr/bin/env bash
set -euo pipefail

node_version="$(node --version)"
npm_version="$(npm --version)"

if [[ ! "$node_version" =~ ^v20\.19\. ]]; then
  echo "::error title=Unsupported Node.js version::Expected Node.js 20.19.x, got ${node_version}."
  echo "Run nvm use, asdf install, mise install, or use Volta from the repo root."
  exit 1
fi

if [[ ! "$npm_version" =~ ^10\.8\. ]]; then
  echo "::error title=Unsupported npm version::Expected npm 10.8.x, got ${npm_version}."
  echo "Run npm install -g npm@10.8.2 after switching to Node.js 20.19.x, or use Volta from the repo root."
  exit 1
fi

echo "Toolchain OK: Node.js ${node_version}, npm ${npm_version}."
