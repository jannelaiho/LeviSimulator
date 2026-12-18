#!/bin/sh
set -eu
# The whole script is one block, so sh reads all of it before running any: editing it during a run cannot make the
# running copy continue from the wrong byte.
{

usage() {
  cat <<'EOF'
Run browser tests against a fresh local Worker through the shared browser gate.

Usage:
  tools/run-e2e.sh --tests REGEX [--workers N] [--port PORT] [--out DIR]
  tools/run-e2e.sh --affected [--base REF] [--full-selection REGEX] [--no-smoke] [--workers N] [--port PORT] [--out DIR]

--tests runs the feature tests selected by the contributor.
  The regex is matched against test names; a leading ^ or trailing $ is accepted ('^legend$').
--affected runs test:affected and its smoke-set selection. When it returns FULL,
  --full-selection must name the tests for changed files; the smoke set is added. When no game code
  changed (NONE), it runs nothing.
--no-smoke omits the smoke set; it works only with --affected. Use it for a focused follow-up after review.
--workers defaults to $E2E_WORKERS, or 2; 1 where Chromium draws WebGL in software (off macOS unless
  E2E_RENDER=gpu). E2E_SLOW is passed through to the tests.
EOF
}

fail() {
  printf 'e2e: %s\n' "$*" >&2
  exit 2
}

flag_list=
flag_tests=
mode=
selection=
base=
full_selection=
smoke=true
workers=${E2E_WORKERS:-}
port=8798
output=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --tests)
      [ "$#" -ge 2 ] || fail "--tests requires a regular expression"
      [ -z "$mode" ] || fail "choose either --tests or --affected"
      mode=tests
      selection=$2
      shift 2
      ;;
    --affected)
      [ -z "$mode" ] || fail "choose either --tests or --affected"
      mode=affected
      shift
      ;;
    --base)
      [ "$#" -ge 2 ] || fail "--base requires a ref"
      base=$2
      shift 2
      ;;
    --full-selection)
      [ "$#" -ge 2 ] || fail "--full-selection requires a regular expression"
      full_selection=$2
      shift 2
      ;;
    --no-smoke)
      smoke=false
      shift
      ;;
    --workers)
      [ "$#" -ge 2 ] || fail "--workers requires a number"
      workers=$2
      shift 2
      ;;
    --port)
      [ "$#" -ge 2 ] || fail "--port requires a number"
      port=$2
      shift 2
      ;;
    --out)
      [ "$#" -ge 2 ] || fail "--out requires a directory"
      output=$2
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      fail "unknown option: $1"
      ;;
  esac
done

[ -n "$mode" ] || fail "choose --tests or --affected"
[ -n "$selection" ] || [ "$mode" = affected ] || fail "--tests requires a regular expression"
[ -z "$base" ] || [ "$mode" = affected ] || fail "--base requires --affected"
[ -z "$full_selection" ] || [ "$mode" = affected ] || fail "--full-selection requires --affected"
[ "$smoke" = true ] || [ "$mode" = affected ] || fail "--no-smoke requires --affected"
if [ -z "$workers" ]; then
  # Software WebGL (the default off macOS, see tests/e2e/lib.mjs) needs every core for one test: two at once on a
  # 4-core machine starve each other into timeouts.
  render=${E2E_RENDER:-}
  [ -n "$render" ] || { [ "$(uname -s)" = Darwin ] && render=gpu || render=software; }
  if [ "$render" = software ]; then workers=1; else workers=2; fi
fi
case "$workers" in
  ''|*[!0-9]*) fail "--workers must be a positive integer" ;;
esac
[ "$workers" -gt 0 ] || fail "--workers must be a positive integer"
case "$port" in
  ''|*[!0-9]*) fail "--port must be a port number" ;;
esac
[ "$port" -gt 0 ] && [ "$port" -le 65535 ] || fail "--port must be between 1 and 65535"

start_dir=$PWD
if [ -n "$output" ] && [ "${output#/}" = "$output" ]; then
  output="$start_dir/$output"
fi

root=$(git rev-parse --show-toplevel)
cd "$root/game"
if [ "$mode" = affected ]; then
  if [ -n "$base" ]; then
    if [ "$smoke" = true ]; then
      affected_output=$(npm run test:affected -- "$base")
    else
      affected_output=$(npm run test:affected -- "$base" --no-smoke)
    fi
  else
    if [ "$smoke" = true ]; then
      affected_output=$(npm run test:affected)
    else
      affected_output=$(npm run test:affected -- --no-smoke)
    fi
  fi
  printf '%s\n' "$affected_output"
  flag_list=$(printf '%s\n' "$affected_output" | sed -n 's/^FLAGS=//p' | tail -n 1)
  flag_tests=$(printf '%s\n' "$affected_output" | sed -n 's/^FLAG_TESTS=//p' | tail -n 1)
  last_line=$(printf '%s\n' "$affected_output" | tail -n 1)
  case "$last_line" in
    ONLY=\"*\")
      selection=${last_line#ONLY=\"}
      selection=${selection%\"}
      ;;
    FULL)
      [ -n "$full_selection" ] || fail "test:affected returned FULL; pass --full-selection for changed files"
      if [ "$smoke" = true ]; then
        # FULL (harness, sim step, world pipeline) is wide enough to warrant the two-player tests too
        selection="$full_selection|sanity|ios|touch|social|reconnect"
      else
        selection=$full_selection
      fi
      ;;
    NONE)
      # With the smoke set on, test:affected answers NONE only when no game code changed (any code change adds smoke).
      if [ "$smoke" = true ]; then
        printf '%s\n' "e2e: no game code changed, so no browser test is needed"
      else
        printf '%s\n' "e2e: no browser tests selected for the review delta"
      fi
      exit 0
      ;;
    *)
      fail "could not parse test:affected result: $last_line"
      ;;
  esac
fi

[ -n "$selection" ] || fail "no e2e tests were selected"
# Two runs at once run a cloud container out of memory, so the build (when this script does it), the Worker and the
# suite wait for a machine-wide runner slot. test:pr and test:fix build before this, outside the slot. The selection is settled by now, so the run starts again under the lock with it as --tests.
if [ "${LEVI_E2E_RUNNER_HELD:-}" != 1 ]; then
  if [ -z "${LEVI_E2E_RUNNERS:-}" ]; then
    e2e_render=${E2E_RENDER:-}
    [ -n "$e2e_render" ] || { [ "$(uname -s)" = Darwin ] && e2e_render=gpu || e2e_render=software; }
    if [ "$e2e_render" = software ]; then LEVI_E2E_RUNNERS=1; else LEVI_E2E_RUNNERS=2; fi
    export LEVI_E2E_RUNNERS
  fi
  set -- --tests "$selection" --workers "$workers" --port "$port"
  [ -z "$output" ] || set -- "$@" --out "$output"
  export LEVI_E2E_RUNNER_HELD=1
  rc=0
  sh "$root/tools/e2e-runner-lock.sh" sh "$root/tools/run-e2e.sh" "$@" || rc=$?
  if [ "$rc" -lt 128 ] && [ -n "$flag_list" ] && [ -n "$flag_tests" ] && [ -z "${E2E_FLAGS:-}" ]; then
    printf 'e2e: second pass with %s switched on, for the tests of a flag this change edits (%s)\n' "$flag_list" "$flag_tests"
    rc2=0
    set -- --tests "$flag_tests" --workers "$workers" --port "$((port + 1))"
    [ -z "$output" ] || set -- "$@" --out "$output-flags"
    E2E_FLAGS=$flag_list sh "$root/tools/e2e-runner-lock.sh" sh "$root/tools/run-e2e.sh" "$@" || rc2=$?
    [ "$rc" != 0 ] || rc=$rc2
  fi
  exit "$rc"
fi
if ! node -e 'const net = require("node:net"); const server = net.createServer(); server.once("error", () => process.exit(1)); server.listen(Number(process.argv[1]), "127.0.0.1", () => server.close());' "$port"; then
  fail "port $port is already in use; choose another with --port"
fi

sh "$root/tools/ensure-game-deps.sh"
# tools/pr.sh has just type-checked and built this tree through tools/check.sh.
if [ "${LEVI_CHECKED_BUILD:-}" != 1 ] && [ -z "${E2E_FLAGS:-}" ]; then
  npx tsc --noEmit -p .
  npx tsc -p worker --noEmit
  npm run build
fi
tmp=$(mktemp -d "${TMPDIR:-/tmp}/levi-e2e.XXXXXX")
assets=
if [ -n "${E2E_FLAGS:-}" ]; then
  VITE_FLAGS=$E2E_FLAGS npx vite build --outDir "$tmp/dist" --emptyOutDir
  assets="$tmp/dist"
fi
pid=
# npx starts wrangler, which starts workerd: stopping only npx leaves the Worker listening on the port.
kill_tree() {
  for child in $(pgrep -P "$1" 2>/dev/null || true); do
    kill_tree "$child"
  done
  kill "$1" 2>/dev/null || true
}
cleanup() {
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    kill_tree "$pid"
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

if [ -n "$assets" ]; then
  npx wrangler dev --port "$port" --ip 127.0.0.1 --persist-to "$tmp/data" --var FEED_DEBUG:1 --assets "$assets" &
else
  npx wrangler dev --port "$port" --ip 127.0.0.1 --persist-to "$tmp/data" --var FEED_DEBUG:1 &
fi
pid=$!
ready=false
i=0
while [ "$i" -lt 30 ]; do
  if curl --fail --silent --max-time 2 "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then
    ready=true
    break
  fi
  if ! kill -0 "$pid" 2>/dev/null; then
    break
  fi
  i=$((i + 1))
  sleep 1
done
[ "$ready" = true ] || fail "local Worker did not become ready on port $port"

node tests/headers.mjs "http://127.0.0.1:$port"
if [ -n "$output" ]; then
  ONLY="$selection" E2E_OUT="$output" sh tests/e2e/gate.sh npm run test:e2e -- "http://127.0.0.1:$port" "$workers"
else
  ONLY="$selection" sh tests/e2e/gate.sh npm run test:e2e -- "http://127.0.0.1:$port" "$workers"
fi
exit
}
