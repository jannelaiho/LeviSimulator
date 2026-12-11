#!/bin/sh
set -eu

# --no-game skips the game's type-checks, build and unit tests; tools/pr.sh passes it when no file under game/ changed.
game=true
case "${1:-}" in
  '') ;;
  --no-game) game=false ;;
  *)
    printf 'usage: tools/check.sh [--no-game]\n' >&2
    exit 2
    ;;
esac

root=$(git rev-parse --show-toplevel)
sh "$root/tools/ensure-game-deps.sh"
cd "$root/game"

npm run format
npm run check
if [ "$game" = true ]; then
  npx tsc --noEmit -p .
  npx tsc -p worker --noEmit
  npm run build
  npm run test:unit
fi
bash "$root/tools/tests/run.sh"
