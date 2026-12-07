#!/bin/sh
set -eu

root=$(git rev-parse --show-toplevel)
sh "$root/tools/ensure-game-deps.sh"
cd "$root/game"

npm run format
npm run check
npx tsc --noEmit -p .
npx tsc -p worker --noEmit
npm run build
npm run test:unit
bash "$root/tools/tests/run.sh"
