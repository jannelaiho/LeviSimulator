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
  tools/run-e2e.sh --script PATH [--gfx low|full] [--workers N] [--port PORT] [--out DIR]
  tools/run-e2e.sh --players N [--phone] [--webkit | --firefox] [--as LOOKS] [--query QUERY] [--clock ISO] [--steps DIR] [--gfx low|full] [--port PORT] [--out DIR]
  tools/run-e2e.sh --versions V1,V2[,V3,V4] [--server VERSION[,VERSION]] [--phone] [--as LOOKS] [--query QUERY] [--clock ISO] [--steps DIR] [--port PORT] [--out DIR]
  tools/run-e2e.sh --affected [--base REF] [--full-selection REGEX] [--no-smoke] [--workers N] [--port PORT] [--out DIR]

--tests runs the feature tests selected by the contributor.
  The regex is matched against test names; a leading ^ or trailing $ is accepted ('^legend$').
--script runs one uncommitted script (it imports lib.mjs as '../lib.mjs', like the scripts in tests/) through the same
  build, Worker, lock and gate, without a header or a change to the job list. --gfx defaults to low.
--players keeps N (1 to 4) online players open in one room and runs each step file (NAME.mjs) saved into --steps
  (default: a new folder, printed at the start), writing its result to NAME.out; a file named "stop" there ends it. See
  game/tests/e2e/helpers/players.mjs and docs/agent-testing-run.md. A file named "rebuild" there builds the code again and
  reloads the players.
--versions is --players with one player on each named build in one room: a release tag, "main", a commit, or "here" for this
  checkout with its uncommitted changes. --server names the build whose server runs (default: the last one), then any other builds
  the steps will need. In a step, "await server(VERSION)" restarts the server as another build on the same data and
  "page.version = VERSION" replaces the files a player is served.
--phone opens every --players player as a phone (844x390, touch).
--webkit opens the --players players in WebKit, Safari's engine; with --phone, as an iPhone.
--firefox opens them in Firefox. Once per machine, from game/: npx playwright install firefox
--as gives each --players or --versions player a screen (phone 844x390, phone-small 667x375, desktop) and an art style: one entry a player, words joined
  by "+", such as "phone+kunta,painted,desktop".
--query adds to every --players page address, such as "&date=2026-12-24".
--clock starts the --players Worker and pages at that time, such as 2026-12-31T21:59:00Z, and lets a step move them on with
  clock(iso). The time counts from the moment this command starts, through the wait for the slot and the build: the pages
  come online one to three minutes past it. Linux with a C compiler only. --query "&date=" moves only the season in the page, not the server's day.
--turn starts a local TURN relay (game/tests/e2e/turn.mjs) and gives the Worker VOICE_DEV_TURN, so calls and shared screens
  work. It works with --tests, --script and --players. A selected test with a "// needs: relay" line (voice) starts the
  relay by itself, also under --affected; when that relay cannot start, the test skips its media part and the run says so.
--affected runs test:affected and its smoke-set selection. When it returns FULL,
  --full-selection overrides the default of the smoke set plus the tests mapped to the other changed files. When no game code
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
start_dir=$PWD
mode=
selection=
base=
full_selection=
smoke=true
workers=${E2E_WORKERS:-}
port=8798
output=
script=
script_gfx=low
players=
phone=
engine=
as=
query=
clock=
steps=
versions=
server=
turn=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --tests)
      [ "$#" -ge 2 ] || fail "--tests requires a regular expression"
      [ -z "$mode" ] || fail "choose either --tests or --affected"
      mode=tests
      selection=$2
      shift 2
      ;;
    --script)
      [ "$#" -ge 2 ] || fail "--script requires a file"
      [ -z "$mode" ] || fail "choose one of --tests, --script or --affected"
      mode=script
      script=$2
      shift 2
      ;;
    --players)
      [ "$#" -ge 2 ] || fail "--players requires a number from 1 to 4"
      [ -z "$mode" ] || fail "choose one of --tests, --script, --players or --affected"
      case "$2" in [1-4]) ;; *) fail "--players must be a number from 1 to 4" ;; esac
      mode=script
      players=$2
      shift 2
      ;;
    --versions)
      [ "$#" -ge 2 ] || fail "--versions requires builds separated by commas"
      [ -z "$mode" ] || fail "choose one of --tests, --script, --players, --versions or --affected"
      mode=script
      versions=$2
      players=$(printf '%s' "$versions" | awk -F, '{ for (i = 1; i <= NF; i++) if ($i == "") exit 1; print NF }') || fail "--versions: a name is missing"
      case "$players" in [1-4]) ;; *) fail "--versions takes 1 to 4 builds" ;; esac
      shift 2
      ;;
    --server)
      [ "$#" -ge 2 ] || fail "--server requires a build"
      server=$2
      shift 2
      ;;
    --webkit | --firefox)
      [ -z "$engine" ] || fail "choose either --webkit or --firefox"
      engine=${1#--}
      shift ;;
    --phone)
      phone=1
      shift
      ;;
    --as)
      [ "$#" -ge 2 ] || fail "--as requires a look for each player, such as phone+kunta,painted"
      as=$2
      shift 2 ;;
    --query)
      [ "$#" -ge 2 ] || fail "--query requires a query string"
      query=$2
      shift 2 ;;
    --clock)
      [ "$#" -ge 2 ] || fail "--clock requires a time such as 2026-12-31T21:59:00Z"
      clock=$2
      shift 2 ;;
    --steps)
      [ "$#" -ge 2 ] || fail "--steps requires a directory"
      steps=$2
      shift 2
      ;;
    --turn)
      turn=true
      shift
      ;;
    --gfx)
      [ "$#" -ge 2 ] || fail "--gfx requires low or full"
      script_gfx=$2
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

[ -n "$mode" ] || fail "choose --tests, --script, --players or --affected"
[ -z "$steps" ] || [ -n "$players" ] || fail "--steps requires --players"
[ -z "$server" ] || [ -n "$versions" ] || fail "--server requires --versions"
[ -z "$phone" ] || [ -n "$players" ] || fail "--phone requires --players"
[ -z "$engine" ] || [ -n "$players" ] || fail "--$engine requires --players"
[ -z "$as" ] || [ -n "$players" ] || fail "--as requires --players or --versions"
[ -z "$as" ] || [ "$(printf '%s' "$as" | awk -F, '{ print NF }')" = "$players" ] || fail "--as must name $players players"
[ -z "$query" ] || [ -n "$players" ] || fail "--query requires --players"
[ -z "$clock" ] || [ -n "$players" ] || fail "--clock requires --players"
if [ -n "$clock" ]; then
  [ "$(uname -s)" = Linux ] && command -v cc >/dev/null || fail "--clock needs Linux and a C compiler"
  clock_at=$(date -u -d "$clock" +%s) || fail "--clock: not a time: $clock"
  # exported: the run starts again under the lock without these options
  export LEVI_CLOCK_OFFSET=$((clock_at - $(date -u +%s)))
fi
if [ -n "$players" ]; then
  script=$(cd "$(dirname "$0")/.." && pwd)/game/tests/e2e/helpers/players.mjs
  steps=${steps:-$(mktemp -d "${TMPDIR:-/tmp}/levi-steps.XXXXXX")}
  case "$steps" in /*) ;; *) steps="$start_dir/$steps" ;; esac
  [ ! -e "$steps" ] || [ -d "$steps" ] || fail "--steps takes a folder, not a file: $steps"
  # another run may still be using that folder, or its old ready.out would be taken for this run's
  for used in "$steps/ready.out" "$steps/stop"; do
    [ ! -e "$used" ] || fail "--steps: $used is left from another run; choose a new folder"
  done
  printf 'e2e: save step files into %s\n' "$steps"
  export E2E_PHONE="$phone" E2E_ENGINE="$engine" E2E_AS="$as" E2E_QUERY="$query" E2E_PLAYERS=$players E2E_VERSIONS="$versions" E2E_SERVER="$server" E2E_STEPS=$steps E2E_TEST_TIMEOUT="${E2E_TEST_TIMEOUT:-7200}" E2E_RETRY=0
  export LEVI_E2E_RUNNER_NOTICE="$steps/ready.out"
fi
[ -n "$selection" ] || [ "$mode" != tests ] || fail "--tests requires a regular expression"
[ "$turn" = false ] || [ "$mode" != affected ] || fail "--turn works with --tests, --script or --players"
[ "$mode" = script ] || [ "$script_gfx" = low ] || fail "--gfx requires --script or --players"
case "$script_gfx" in low|full) ;; *) fail "--gfx is low or full" ;; esac
if [ "$mode" = script ]; then
  [ -f "$script" ] || fail "--script: no such file: $script"
  case "$script" in /*) ;; *) script="$start_dir/$script" ;; esac
  selection=oneoff
  export E2E_ONEOFF=$script E2E_ONEOFF_GFX=$script_gfx
fi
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
      if [ -z "$full_selection" ]; then
        full_selection=$(printf '%s\n' "$affected_output" | sed -n 's/^FALLBACK="\(.*\)"$/\1/p' | tail -n 1)
        [ -n "$full_selection" ] || fail "test:affected returned FULL with no fallback; pass --full-selection for changed files"
        printf '%s\n' "e2e: test:affected returned FULL; no --full-selection given, running the smoke set plus mapped tests: $full_selection"
      fi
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
  [ "$turn" = false ] || set -- "$@" --turn
  [ -z "$output" ] || set -- "$@" --out "$output"
  export LEVI_E2E_RUNNER_HELD=1
  lock_pid=
  # in the background: a shell that waits for a foreground command acts on a signal only when that command ends
  locked() {
    sh "$root/tools/e2e-runner-lock.sh" sh "$root/tools/run-e2e.sh" "$@" &
    lock_pid=$!
    wait "$lock_pid"
  }
  stop() {
    trap '' HUP INT TERM
    [ -z "$lock_pid" ] || kill "$lock_pid" 2>/dev/null || true
    [ -z "$lock_pid" ] || wait "$lock_pid" 2>/dev/null || true
    exit "$1"
  }
  trap 'stop 129' HUP
  trap 'stop 130' INT
  trap 'stop 143' TERM
  rc=0
  locked "$@" || rc=$?
  if [ "$rc" -lt 128 ] && [ -n "$flag_list" ] && [ -n "$flag_tests" ] && [ -z "${E2E_FLAGS:-}" ]; then
    printf 'e2e: second pass with %s switched on, for the tests of a flag this change edits (%s)\n' "$flag_list" "$flag_tests"
    rc2=0
    set -- --tests "$flag_tests" --workers "$workers" --port "$((port + 1))"
    [ -z "$output" ] || set -- "$@" --out "$output-flags"
    export E2E_FLAGS="$flag_list"
    locked "$@" || rc2=$?
    [ "$rc" != 0 ] || rc=$rc2
  fi
  exit "$rc"
fi
if ! node -e 'const net = require("node:net"); const server = net.createServer(); server.once("error", () => process.exit(1)); server.listen(Number(process.argv[1]), "127.0.0.1", () => server.close());' "$port"; then
  fail "port $port is already in use; choose another with --port"
fi

sh "$root/tools/ensure-game-deps.sh"
# tools/pr.sh has just type-checked and built this tree through tools/check.sh.
if [ "${LEVI_CHECKED_BUILD:-}" != 1 ] && [ -z "${E2E_VERSIONS:-}" ] && [ -z "${E2E_FLAGS:-}" ]; then
  npx tsc --noEmit -p .
  npx tsc -p worker --noEmit
  npm run build
fi
tmp=$(mktemp -d "${TMPDIR:-/tmp}/levi-e2e.XXXXXX")
assets=
if [ -n "${E2E_FLAGS:-}" ]; then
  VITE_FLAGS=$E2E_FLAGS npx vite build --bypass-lock --outDir "$tmp/dist" --emptyOutDir
  assets="$tmp/dist"
  export E2E_DIST="$assets"
fi
pid=
turn_pid=
# npx starts wrangler, which starts workerd: stopping only npx leaves the Worker listening on the port.
kill_tree() {
  for child in $(pgrep -P "$1" 2>/dev/null || true); do
    kill_tree "$child"
  done
  kill "$1" 2>/dev/null || true
}
cleanup() {
  if [ -n "$turn_pid" ] && kill -0 "$turn_pid" 2>/dev/null; then
    kill "$turn_pid" 2>/dev/null || true
    wait "$turn_pid" 2>/dev/null || true
  fi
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

if [ -n "${LEVI_CLOCK_OFFSET:-}" ]; then
  cc -O2 -shared -fPIC -o "$tmp/clockshim.so" tests/e2e/helpers/clockshim.c
  printf '%s\n' "$LEVI_CLOCK_OFFSET" > "$tmp/clock"
  workerd=$(node -p 'require("workerd").default')
  printf '#!/bin/sh\nLD_PRELOAD="%s" exec "%s" "$@"\n' "$tmp/clockshim.so" "$workerd" > "$tmp/workerd"
  chmod +x "$tmp/workerd"
  export LEVI_CLOCK_FILE="$tmp/clock" MINIFLARE_WORKERD_PATH="$tmp/workerd"
fi

hold_var=
[ "${E2E_REAL_HOLD:-}" = 1 ] && hold_var="REAL_RESUME_HOLD:1"

turn_var=
if [ "$turn" = false ] && [ -z "${E2E_ONEOFF:-}" ] && [ -n "$(ONLY="$selection" sh tests/e2e/run.sh --needs relay)" ]; then
  turn=auto
fi
if [ "$turn" != false ]; then
  turn_port=$((port + 1000))
  node tests/e2e/turn.mjs "$turn_port" > "$tmp/turn.log" 2>&1 &
  turn_pid=$!
  i=0
  while [ "$i" -lt 20 ] && kill -0 "$turn_pid" 2>/dev/null && ! grep -q '^turn:127' "$tmp/turn.log"; do
    i=$((i + 1))
    sleep 1
  done
  sleep 1
  if kill -0 "$turn_pid" 2>/dev/null && grep -q '^turn:127' "$tmp/turn.log"; then
    grep '^turn: ' "$tmp/turn.log" >&2 || true
    turn_var="turn:127.0.0.1:$turn_port|levi|levi"
    export E2E_TURN="$turn_var"
  elif [ "$turn" = true ]; then
    fail "the local TURN relay did not start: $(cat "$tmp/turn.log")"
  else
    printf 'e2e: the local TURN relay did not start, so sound and shared screens are not tested: %s\n' "$(cat "$tmp/turn.log")" >&2
  fi
fi
if [ -n "${E2E_VERSIONS:-}" ]; then
  export E2E_BASE="http://127.0.0.1:$port" E2E_OUT="${output:-$root/game/tests/e2e/out}" E2E_DATA="$tmp/data"
  export E2E_NAME=oneoff E2E_ROOM="e2e-versions-$$" E2E_GFX="${E2E_ONEOFF_GFX:-low}"
  # in the background, or the shell acts on a signal only when the players have ended
  sh tests/e2e/gate.sh node --import ./tests/e2e/preload.mjs tests/e2e/helpers/players.mjs &
  pid=$!
  wait "$pid"
  exit
fi
if [ -n "$assets" ]; then
  npx wrangler dev --local --port "$port" --ip 127.0.0.1 --persist-to "$tmp/data" --var FEED_DEBUG:1 ${hold_var:+--var "$hold_var"} --assets "$assets" ${turn_var:+--var "VOICE_DEV_TURN:$turn_var"} &
else
  npx wrangler dev --local --port "$port" --ip 127.0.0.1 --persist-to "$tmp/data" --var FEED_DEBUG:1 ${hold_var:+--var "$hold_var"} ${turn_var:+--var "VOICE_DEV_TURN:$turn_var"} &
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
