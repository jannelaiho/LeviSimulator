#!/bin/sh
set -eu

# --no-game skips the game's type-checks, build and unit tests; tools/pr.sh passes it when no file under game/ changed.
game=true
# --build-only stops after the build: tools/pr.sh then runs the unit tests (tools/check.sh --tests-only) beside the
# browser tests, which leave about 40% of the CPU idle.
only=all
case "${1:-}" in
  '') ;;
  --no-game) game=false ;;
  --build-only) only=build ;;
  --tests-only) only=tests ;;
  *)
    printf 'usage: tools/check.sh [--no-game|--build-only|--tests-only]\n' >&2
    exit 2
    ;;
esac

root=$(git rev-parse --show-toplevel)
sh "$root/tools/ensure-game-deps.sh"
cd "$root/game"

if [ "$only" != tests ]; then
  npm run format
  npm run check
  if [ "$game" = true ]; then
    npx tsc --noEmit -p .
    npx tsc -p worker --noEmit
    npm run build
  fi
fi
[ "$only" != build ] || exit 0
if [ "$game" = true ]; then
  npm run test:unit
fi
bash "$root/tools/tests/run.sh"
