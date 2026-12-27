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

# CHECK_PART splits the whole run over several machines: 1/3, 2/3 and 3/3 are thirds of the unit tests, rest is everything else.
# It is a variable, not an option, because the workflows of main also run a branch's older check.sh, which then runs everything.
part=${CHECK_PART:-}
# the tools tests run this script too
unset CHECK_PART
if [ -n "$part" ]; then
  [ "$#" -eq 0 ] || { printf 'check.sh: CHECK_PART goes with no option\n' >&2; exit 2; }
  case "$part" in
    rest) ;;
    [1-9]/[1-9]) only=tests ;;
    *) printf 'check.sh: CHECK_PART must be rest or like 2/3, not %s\n' "$part" >&2; exit 2 ;;
  esac
fi

began=$(date +%s)
stage_name=
stage() {
  now=$(date +%s)
  [ -z "$stage_name" ] || printf 'check.sh: %s took %s s\n' "$stage_name" "$((now - stage_at))"
  stage_name=${1:-}
  stage_at=$now
  [ -z "$stage_name" ] || printf 'check.sh: %s starts\n' "$stage_name"
}
timed() {
  name=$1
  shift
  (
    at=$(date +%s)
    rc=0
    "$@" || rc=$?
    took=$(($(date +%s) - at))
    if [ "$rc" -eq 0 ]; then printf 'check.sh: %s took %s s\n' "$name" "$took"; else printf 'check.sh: %s failed after %s s\n' "$name" "$took"; fi
    exit "$rc"
  )
}

place_out=
finish() {
  status=$?
  [ -z "$place_out" ] || rm -rf "$place_out"
  stage=
  [ "$only" = all ] || stage=" ($only stage only)"
  [ "$game" = true ] || stage="$stage (no game)"
  [ -z "$part" ] || stage=" (part $part)"
  if [ "$status" -eq 0 ]; then
    printf 'check.sh: all of it took %s s\n' "$(($(date +%s) - began))"
    printf 'check.sh: PASS%s\n' "$stage"
  else
    printf 'check.sh: failed: %s\n' "$step" >&2
    printf 'check.sh: FAIL (exit %s)\n' "$status" >&2
  fi
}
step=setup
trap finish EXIT
# without this, dash skips the EXIT trap when a signal ends it
trap 'exit 143' HUP INT TERM

root=$(git rev-parse --show-toplevel)
step=tools/check-place-ids.mjs
stage 'place ids'
node "$root/tools/check-place-ids.mjs"
step=tools/ensure-game-deps.sh
stage packages
sh "$root/tools/ensure-game-deps.sh"
cd "$root/game"

if [ "$only" != tests ]; then
  # Formatting is checked, never fixed here: a fix made during the run leaves a dirty tree after the passing run, and
  # test:pr then posts no record.
  step='biome format'
  stage format
  report=$(npx biome format --reporter=github --max-diagnostics=none . ../places/*/content 2>&1) || {
    unformatted=$(printf '%s\n' "$report" | sed -n 's/^::error title=format,file=\([^,]*\),.*/\1/p' | sort -u)
    if [ -z "$unformatted" ]; then
      printf '%s\n' "$report" >&2
      printf 'check.sh: the format check could not read every file (see above)\n' >&2
      exit 1
    fi
    printf '%s\n' "$report" | grep '^::error ' | grep -v '^::error title=format,' >&2 || true
    # A shallow checkout, as on GitHub, has no origin/main.
    main=$(git rev-parse -q --verify origin/main) ||
      { git fetch -q --depth=1 origin main 2>/dev/null && main=$(git rev-parse -q --verify FETCH_HEAD); } || main=
    printf '%s\n' "$unformatted" | while IFS= read -r file; do
      file=${file#"$root"/}
      note=
      [ -z "$main" ] || ! git cat-file -e "$main:$file" 2>/dev/null ||
        ! git diff --quiet "$main" -- "$root/$file" || note=' (the same on main, so this branch did not change it)'
      printf 'check.sh: not formatted: %s%s\n' "$file" "$note" >&2
    done
    printf 'check.sh: some files are not formatted. Run `npm run format` from game/, commit the result, then run this again.\n' >&2
    exit 1
  }
  if [ "$game" = true ]; then
    # The checks only read the files, so they run side by side. The build is `vite build` alone: the client type-check
    # is its own job here, and `npm run build` would run it a second time.
    stage 'lint, type checks and builds, side by side'
    timed lint npm run check & check=$!
    timed 'client type check' npx tsc --noEmit -p . & client=$!
    timed 'worker type check' npx tsc -p worker --noEmit & worker=$!
    timed build npx vite build & build=$!
    # The type-check always reads Levi's files, so only a build finds what another place's stand-ins lack.
    place_out=$(mktemp -d "${TMPDIR:-/tmp}/levi-place.XXXXXX")
    PLACE=test timed 'build of places/test' npx vite build --bypass-lock --outDir "$place_out" --emptyOutDir --logLevel warn & place=$!
    step=
    for job in "$check:npm run check" "$client:client type-check" "$worker:worker type-check" "$build:vite build" \
      "$place:vite build of places/test"; do
      wait "${job%%:*}" || step="${step:+$step, }${job#*:}"
    done
    [ -z "$step" ] || { printf 'check.sh: a check or the build failed (see above)\n' >&2; exit 1; }
    # The check of main would refuse such a page, and with it every release.
    step='the built page'
    stage 'the built page'
    node tests/helpers/builtPage.mjs
    # report only: lists new unused code, never fails the run
    stage 'unused code report'
    npm run --silent unused || true
  else
    step='npm run check'
    stage lint
    npm run check
  fi
fi
stage
[ "$only" != build ] || exit 0
if [ "$game" = true ] && [ "$part" != rest ]; then
  step='unit tests (the UNIT FAILED lines above)'
  stage 'unit tests'
  UNIT_PART=$part npm run test:unit
fi
stage
case "$part" in */*) exit 0 ;; esac
# What the tools tests read, measured by the access times of a full run. The merge=union lists of .gitattributes and the
# names of all files are read too, and are handled below. GitHub always runs these tests, so it catches a gap here.
tools_read='^(tools/|\.github/|\.gitattributes$|\.gitignore$|places/|game/package(-lock)?\.json$|game/tests/unit\.mjs$|game/tests/e2e/tests/|game/tests/e2e/(run\.sh|gate\.sh|look-serve\.sh|profile-against\.mjs|helpers/profileRuns\.mjs|jobs\.mjs|known\.mjs|known-failures\.txt|times-seed\.txt)$|game/tests/helpers/(artShaders|changesLooks|doneFor|ordinaryDay|shortStacks|unitPart)\.mjs$)'
tools_why() {
  [ -z "${GITHUB_ACTIONS:-}" ] || { printf 'this is GitHub'; return; }
  [ "${TOOLS_TESTS:-}" != always ] || { printf 'TOOLS_TESTS=always'; return; }
  base=$(git -C "$root" merge-base HEAD origin/main 2>/dev/null) || { printf 'origin/main is not known here'; return; }
  changed=$(git -C "$root" -c core.quotePath=false diff --name-only --no-renames "$base" &&
    git -C "$root" -c core.quotePath=false ls-files --others --exclude-standard) ||
    { printf 'the changed files could not be listed'; return; }
  union=$(awk '$1 !~ /^#/ && $2 == "merge=union" { print $1 }' "$root/.gitattributes") ||
    { printf '.gitattributes could not be read'; return; }
  first=$(printf '%s\n' "$changed" | grep -E "$tools_read" | head -n 1) || true
  [ -n "$first" ] || [ -z "$union" ] || first=$(printf '%s\n' "$changed" | grep -Fx -e "$union" | head -n 1) || true
  [ -z "$first" ] || printf '%s changed' "$first"
}
why=$(tools_why)
if [ -z "$why" ]; then
  step='file names'
  bash "$root/tools/tests/file_names_test.sh"
  printf 'check.sh: tools tests skipped: no file that they read differs from origin/main (TOOLS_TESTS=always runs them; GitHub always does)\n'
else
  step='tools tests'
  printf 'check.sh: tools tests run: %s\n' "$why"
  stage 'tools tests'
  bash "$root/tools/tests/run.sh"
  stage
fi
