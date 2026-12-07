#!/bin/sh
set -eu

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root/game"

if [ ! -x node_modules/.bin/biome ] ||
   [ ! -x node_modules/.bin/tsc ] ||
   [ ! -x node_modules/.bin/vite ] ||
   [ ! -x node_modules/.bin/wrangler ] ||
   [ ! -f node_modules/three/package.json ] ||
   [ ! -f node_modules/@types/three/package.json ] ||
   [ ! -f node_modules/playwright/package.json ]; then
  echo "game dependencies are missing; installing from the lockfile with npm ci"
  npm ci
fi
