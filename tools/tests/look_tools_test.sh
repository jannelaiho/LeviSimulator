#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail() {
  echo "FAIL $1" >&2
  exit 1
}
mkdir -p "$tmp/tools" "$tmp/game/tests/e2e" "$tmp/game/node_modules/vite/bin" "$tmp/scratch" "$tmp/bin"
cp "$root/tools/profile-frame.sh" "$tmp/tools/"
cp "$root/game/tests/e2e/gate.sh" "$root/game/tests/e2e/look-serve.sh" "$tmp/game/tests/e2e/"

cat >"$tmp/game/node_modules/vite/bin/vite.js" <<'EOF'
const at = (name) => process.argv[process.argv.indexOf(name) + 1];
if (process.argv[2] === "preview") {
  const port = Number(at("--port"));
  require("net").createServer().listen(port, "127.0.0.1", () => console.log(`Local: http://127.0.0.1:${port}/`));
}
EOF
cat >"$tmp/bin/npx" <<'EOF'
#!/bin/sh
shift
exec node node_modules/vite/bin/vite.js "$@"
EOF
chmod +x "$tmp/bin/npx"
export PATH="$tmp/bin:$PATH" TMPDIR="$tmp/scratch" E2E_GATE_DIR="$tmp/gate"
unset E2E_GATE_NEED E2E_GATE_SLOTS E2E_GATE_HELD E2E_GATE_LIMIT
cd "$tmp/game"

: >tests/e2e/look.mjs
: >tests/e2e/look-menus.mjs
slots() { env "$@" sh tests/e2e/gate.sh node tests/e2e/look.mjs 2>&1 | sed -n 's/.* for \([0-9]*\) of 5 .*/\1/p'; }
[[ $(slots E2E_RENDER=software) == 5 ]] || fail 'a look run on software WebGL did not take every slot'
[[ $(slots E2E_RENDER=gpu) == 1 ]] || fail 'a look run on a GPU did not take one slot'
[[ $(slots E2E_RENDER=software E2E_GATE_NEED=2) == 2 ]] || fail 'E2E_GATE_NEED was ignored'
[[ $(env E2E_RENDER=software sh tests/e2e/gate.sh node tests/e2e/look-menus.mjs 2>&1 | grep -c 'for 5 of 5') == 1 ]] || fail 'the menu pictures did not take every slot'
[[ $(env E2E_RENDER=software sh tests/e2e/gate.sh node tests/e2e/my-look.mjs 2>&1 | grep -c 'for 1 of 5') == 1 ]] || fail 'another script took every slot'
shaders() { env "$@" sh tests/e2e/gate.sh node tests/e2e/art-shaders.mjs 2>&1 | sed -n 's/^gate: waited .* for \([0-9]*\) of 5 .*/\1/p'; }
: >tests/e2e/art-shaders.mjs
[[ $(shaders E2E_RENDER=software) == 5 ]] || fail 'the shader check on software WebGL did not take every slot'
[[ $(shaders E2E_RENDER=gpu) == 3 ]] || fail 'the shader check on a GPU did not take a slot for each of its browsers'
tree() {
  local child
  echo "$1"
  for child in $(pgrep -P "$1" || true); do tree "$child"; done
}
# to a file, not $(...): a gate that waits for itself holds the pipe open long after its parent is killed
env E2E_RENDER=software sh tests/e2e/gate.sh sh -c 'sh tests/e2e/gate.sh node tests/e2e/look.mjs && echo done' >"$tmp/nested" 2>/dev/null &
outer=$!
for _ in $(seq 1 200); do
  kill -0 "$outer" 2>/dev/null || break
  sleep 0.1
done
if kill -0 "$outer" 2>/dev/null; then
  kill $(tree "$outer") 2>/dev/null || true
  wait "$outer" 2>/dev/null || true
  fail 'a gate inside a gate never ran'
fi
wait "$outer" || true
[[ $(cat "$tmp/nested") == done ]] || fail 'a gate inside a gate never ran'
echo 'PASS look runs go one at a time on software WebGL only'

limited() { env E2E_GATE_SLOTS=1 E2E_GATE_LIMIT="$1" sh tests/e2e/gate.sh "${@:2}"; }
gone() {
  local state
  state=$(ps -o stat= -p "$1" || true)
  [[ -z $state || $state == Z* ]]
}
# ends only after the grace time, so it runs beside the others behind a gate of its own
E2E_GATE_DIR="$tmp/gate-stubborn" limited 1 sh -c 'trap "sleep 60 & echo \$! >\"$0\"; wait" TERM; sleep 60 & wait' "$tmp/late" 2>/dev/null &
stubborn=$!
status=0
limited 2 sh -c 'sleep 60 & echo $! >"$0"; wait' "$tmp/child" 2>"$tmp/err" || status=$?
[[ $status == 124 ]] || fail "a run past its limit ended with $status, not 124"
[[ $(grep -c 'after its limit of 2 s' "$tmp/err") == 1 ]] || fail 'a run was ended without saying so'
gone "$(cat "$tmp/child")" || fail 'what the command started outlived its limit'
E2E_GATE_SLOTS=1 sh tests/e2e/gate.sh sh -c 'touch "$0"; sleep 6' "$tmp/holding" 2>/dev/null &
holder=$!
for _ in $(seq 1 100); do
  [[ -e $tmp/holding ]] && break
  sleep 0.1
done
[[ $(limited 3 echo drawn 2>"$tmp/err") == drawn ]] || fail 'the wait for a slot counted as run time'
[[ $(grep -c '^gate: waiting for 1 of 1 browser slots' "$tmp/err") == 1 ]] || fail 'a queued command did not say once that it waits'
waited=$(sed -n 's/^gate: waited \([0-9]*\) s.*/\1/p' "$tmp/err")
[[ $waited -ge 3 ]] || fail "the queued command waited only $waited s, less than its limit"
wait "$holder"
status=0
limited 60 sh -c 'cat; exit 7' <<<'typed in' >"$tmp/out" 2>"$tmp/err" || status=$?
[[ $status == 7 && $(cat "$tmp/out") == 'typed in' ]] || fail 'a limit changed the input, output or exit code of a quick command'
if grep -q 'its limit' "$tmp/err"; then fail 'a quick command was called too slow'; fi
status=0
E2E_GATE_SLOTS=1 sh tests/e2e/gate.sh env E2E_GATE_LIMIT=1 sh tests/e2e/gate.sh sleep 60 2>/dev/null || status=$?
[[ $status == 124 ]] || fail 'the limit of a gate inside a gate was ignored'
[[ $(limited 60 printenv E2E_GATE_LIMIT 2>/dev/null || true) == '' ]] || fail 'the command got the limit too'
for bad in 5m 0 -3; do
  status=0
  limited "$bad" true 2>/dev/null || status=$?
  [[ $status == 2 ]] || fail "the limit $bad was not refused"
done
status=0
wait "$stubborn" || status=$?
[[ $status == 124 ]] || fail 'a command that ignores the first signal was not ended'
gone "$(cat "$tmp/late")" || fail 'what the command started while it was being ended lived on'
[[ -z $(find "$E2E_GATE_DIR" -name 'run-*') ]] || fail 'the gate left files of a limited run behind'
echo 'PASS a time limit covers the run, not the wait for a slot'

listening() { node -e 'require("net").connect(process.argv[1], "127.0.0.1").on("connect", () => process.exit(0)).on("error", () => process.exit(1))' "$1"; }
sh tests/e2e/look-serve.sh >"$tmp/serve.log" 2>&1 &
serve=$!
for _ in $(seq 1 100); do
  grep -q Local "$tmp/serve.log" && break
  sleep 0.1
done
port=$(sed -n 's/.*127.0.0.1:\([0-9]*\).*/\1/p' "$tmp/serve.log")
listening "$port" || fail 'look-serve.sh never served'
kill "$serve"
wait "$serve" || true
if listening "$port"; then fail 'the server outlived look-serve.sh'; fi
[[ -z $(ls "$TMPDIR") ]] || fail 'look-serve.sh left its build directory'
mkdir "$tmp/dist"
if sh tests/e2e/look-serve.sh 1 --dist "$tmp/dist" >/dev/null 2>&1; then fail '--dist after the port was ignored'; fi
if sh tests/e2e/look-serve.sh --dist "$tmp/dist" >/dev/null 2>&1; then fail 'a directory without a build was served'; fi
: >"$tmp/dist/index.html"
sh tests/e2e/look-serve.sh --dist "$tmp/dist" "$port" >"$tmp/serve2.log" 2>&1 &
serve=$!
for _ in $(seq 1 100); do
  grep -q Local "$tmp/serve2.log" && break
  sleep 0.1
done
listening "$port" || fail 'look-serve.sh --dist never served'
if sh tests/e2e/look-serve.sh --dist "$tmp/dist" "$port" >"$tmp/busy.log" 2>&1; then fail 'a port in use was served again'; fi
grep -q 'is in use' "$tmp/busy.log" || fail 'a port in use was refused without saying why'
kill "$serve"
wait "$serve" || true
[[ -f $tmp/dist/index.html ]] || fail 'look-serve.sh removed a build it did not make'
echo 'PASS stopping look-serve.sh stops its server and removes its build'

cat >tests/e2e/look.mjs <<'EOF'
import fs from "node:fs";
fs.appendFileSync(process.env.RUNS, "x");
const run = fs.readFileSync(process.env.RUNS, "utf8").length;
if (run <= Number(process.env.FAILURES)) {
  console.log(JSON.stringify({ error: process.env.ERROR }));
  process.exit(1);
}
console.log(JSON.stringify({ run }));
EOF
profile() {
  rm -f "$tmp/runs"
  env RUNS="$tmp/runs" "$@" sh "$tmp/tools/profile-frame.sh" >"$tmp/out" 2>"$tmp/err"
}
profile FAILURES=1 ERROR='page.evaluate: Target crashed' || fail 'a crash was not measured again'
[[ $(cat "$tmp/out") == '{"run":2}' ]] || fail 'the second measurement was not the only output'
[[ $(grep -c 'peak memory [0-9]* MB' "$tmp/err") == 2 ]] || fail 'peak memory was not printed for each run'
if profile FAILURES=9 ERROR='page.evaluate: Target crashed'; then fail 'two crashes passed'; fi
[[ $(cat "$tmp/runs") == xx ]] || fail 'it did not stop after the second crash'
if profile FAILURES=1 ERROR='unknown place "x"'; then fail 'an ordinary error passed'; fi
[[ $(cat "$tmp/runs") == x ]] || fail 'an ordinary error was measured again'
[[ -z $(ls "$TMPDIR") ]] || fail 'profile-frame.sh left files behind'
echo 'PASS a crashed profile runs once more, an ordinary error does not'
echo 'console.log(process.argv.slice(4).join(" "));' >tests/e2e/look.mjs
asked() { sh "$tmp/tools/profile-frame.sh" "$@" 2>/dev/null; }
run53='--at 429.4,-444.4@yaw=-0.893'
[[ $(asked) == "--ski $run53 --seed 1 --profile 15" ]] || fail 'the default is not the seeded ski run'
[[ $(asked --ski --seed 3) == "--ski --seed 3 $run53 --profile 15" ]] || fail 'the seed asked for was not kept'
[[ $(asked --ski --yaw 2) == '--ski --yaw 2 --at 429.4,-444.4 --seed 1 --profile 15' ]] || fail 'the heading asked for was not kept'
[[ $(asked --ski --at summit) == '--ski --at summit --profile 15' ]] || fail 'a ski run elsewhere was changed'
[[ $(asked --low) == '--low --at frontslope --profile 15' ]] || fail 'a standing run was changed'
echo 'PASS the profile tool skis a piste by default'

mkdir -p tests/e2e/helpers
cp "$root/game/tests/e2e/profile-against.mjs" tests/e2e/
cp "$root/game/tests/e2e/helpers/profileRuns.mjs" tests/e2e/helpers/
cat >node_modules/vite/bin/vite.js <<'EOF'
const fs = require("node:fs");
const at = (name) => process.argv[process.argv.indexOf(name) + 1];
if (process.argv[2] === "build") {
  fs.mkdirSync(at("--outDir"), { recursive: true });
  fs.copyFileSync("version", `${at("--outDir")}/version`);
}
if (process.argv[2] === "preview") {
  const port = Number(at("--port"));
  const page = fs.readFileSync(`${at("--outDir")}/version`);
  require("http").createServer((_, res) => res.end(page)).listen(port, "127.0.0.1", () => console.log(`Local: http://127.0.0.1:${port}/`));
}
EOF
cat >tests/e2e/look.mjs <<'EOF'
import fs from "node:fs";
const build = (await (await fetch(process.argv[2])).text()).trim();
fs.appendFileSync(process.env.RUNS, `${build} ${process.argv.slice(4).join(" ")}\n`);
if (build === process.env.BREAKS) {
  console.log(JSON.stringify({ error: "unknown place" }));
  process.exit(1);
}
const ms = build === "old" ? 5 : 8;
console.log(JSON.stringify({ stop: "here", profile: { cpuMsPerFrame: ms, steady: ms, calls: ms, triangles: ms } }));
EOF
echo '{}' >package-lock.json
echo old >version
echo node_modules >.gitignore
git -C "$tmp" init -q
git -C "$tmp" add game/version game/package-lock.json game/.gitignore
git -C "$tmp" -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false commit -qm 'the old one'
echo new >version
against() {
  rm -f "$tmp/runs"
  env RUNS="$tmp/runs" BREAKS="${BREAKS:-}" sh "$tmp/tools/profile-frame.sh" "$@" >"$tmp/out" 2>"$tmp/err"
}
against --low --against HEAD || fail "two builds were not compared: $(cat "$tmp/err")"
[[ $(cut -d' ' -f1 "$tmp/runs" | xargs) == 'old new new old old new' ]] || fail 'the builds were not measured in turn, three times each'
[[ $(cut -d' ' -f2- "$tmp/runs" | sort -u) == '--low --at frontslope --profile 15 --seed 1' ]] || fail 'the two builds did not get the same options'
grep -q 'ms a frame  before 5.00 (5.00 to 5.00), now 8.00 (8.00 to 8.00): more' "$tmp/out" || fail "a slower build was not told: $(cat "$tmp/out")"
[[ $(grep -c '^{"stop"' "$tmp/err") == 6 ]] || fail 'the lines of the single runs were not kept'
grep -q '(the old one)' "$tmp/out" || fail 'the commit compared with was not named'
against --against HEAD --ski --seed 4 || fail 'a ski run was not compared'
[[ $(grep -c -- '--seed 4' "$tmp/runs") == 6 ]] || fail 'the seed asked for was not kept'
if grep -q -- '--seed 1' "$tmp/runs"; then fail 'a second seed was added'; fi
if BREAKS=new against --low --against HEAD; then fail 'a failed run was compared'; fi
grep -q 'a run of now failed' "$tmp/err" || fail 'a failed run did not say which build it was'
status=0
against --against nowhere || status=$?
[[ $status == 2 ]] || fail 'an unknown commit was not refused'
grep -q 'fetch it first' "$tmp/err" || fail 'an unknown commit was refused without saying why'
for wrong in '--low --against' '--against HEAD --raw x' '--against HEAD --trace x'; do
  status=0
  # shellcheck disable=SC2086
  against $wrong || status=$?
  [[ $status == 2 ]] || fail "\"$wrong\" was not refused"
done
[[ -z $(ls "$TMPDIR") ]] || fail 'a comparison left files behind'
[[ $(git -C "$tmp" worktree list | wc -l) -eq 1 ]] || fail 'a comparison left its worktree behind'
echo 'PASS two builds are measured in turn with the same options'
