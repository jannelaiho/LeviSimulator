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

finish() {
  status=$?
  stage=
  [ "$only" = all ] || stage=" ($only stage only)"
  [ "$game" = true ] || stage="$stage (no game)"
  if [ "$status" -eq 0 ]; then
    printf 'check.sh: PASS%s\n' "$stage"
  else
    printf 'check.sh: failed: %s\n' "$step" >&2
    printf 'check.sh: FAIL (exit %s)\n' "$status" >&2
  fi
}
step=setup
trap finish EXIT

root=$(git rev-parse --show-toplevel)
step=tools/check-place-ids.mjs
node "$root/tools/check-place-ids.mjs"
step=tools/ensure-game-deps.sh
sh "$root/tools/ensure-game-deps.sh"
cd "$root/game"

if [ "$only" != tests ]; then
  # Formatting is checked, never fixed here: a fix made during the run leaves a dirty tree after the passing run, and
  # test:pr then posts no record.
  step='biome format'
  npx biome format . ../places/*/content >/dev/null 2>&1 || {
    printf 'check.sh: some files are not formatted. Run `npm run format` from game/, commit the result, then run this again.\n' >&2
    exit 1
  }
  if [ "$game" = true ]; then
    # The checks only read the files, so they run side by side. The build is `vite build` alone: the client type-check
    # is its own job here, and `npm run build` would run it a second time.
    npm run check & check=$!
    npx tsc --noEmit -p . & client=$!
    npx tsc -p worker --noEmit & worker=$!
    npx vite build & build=$!
    step=
    for job in "$check:npm run check" "$client:client type-check" "$worker:worker type-check" "$build:vite build"; do
      wait "${job%%:*}" || step="${step:+$step, }${job#*:}"
    done
    [ -z "$step" ] || { printf 'check.sh: a check or the build failed (see above)\n' >&2; exit 1; }
    # report only: lists new unused code, never fails the run
    npm run --silent unused || true
  else
    step='npm run check'
    npm run check
  fi
fi
[ "$only" != build ] || exit 0
if [ "$game" = true ]; then
  step='unit tests (the UNIT FAILED lines above)'
  npm run test:unit
fi
step='tools tests'
bash "$root/tools/tests/run.sh"
