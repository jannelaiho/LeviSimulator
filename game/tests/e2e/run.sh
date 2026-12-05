#!/bin/sh
# End-to-end suite: Playwright tests against a running server, in a pool of parallel workers; every test gets
# its own multiplayer room.
#   sh run.sh [BASE] [WORKERS]        BASE default $E2E_BASE or http://127.0.0.1:8787, WORKERS default 3 (or $E2E_WORKERS);
#                                     an idle 12-core M2 Pro takes 5-6 (no job runs much over a minute, so the wall
#                                     time is about the total divided by the workers)
#   E2E_OUT=<dir>                     logs (<name>.log), times.txt, summary.md and shots/ go here (default: ./out next to this file)
#   ONLY="feed|pvp" sh run.sh ...     run a subset; a split test's parts are <test>-<part>: ONLY=ride runs every ride-* part
#   E2E_RETRY=1                       a test that fails is run once more; passing then = "flaky" (CI)
#   E2E_LOWGFX=1                      every test in low graphics, also the visual ones (CI: no GPU)
#   E2E_RENDER=software, E2E_SLOW=<n> software WebGL / all time limits times n: see lib.mjs and the README
# Ends with "SUITE OK" (exit 0) or "SUITE FAILED: ..." (exit 1).
HERE=$(cd "$(dirname "$0")" && pwd)
V='^(\[[0-9.]+s\] )?' # log lines carry an elapsed-time prefix

if [ "$1" = "--one" ]; then # worker: --one name gfx script
  n=$2; g=$3; f=$4
  [ "${E2E_LOWGFX:-0}" = "1" ] && g=low
  log=$E2E_OUT/$n.log
  rm -f "${E2E_OUT:?}/${n:?}.log" "${E2E_OUT:?}/${n:?}.try1.log" "${E2E_OUT:?}/shots/${n:?}"_*.png # this test's files of the last run
  start=$(date +%s)
  echo "[$(date +%H:%M:%S)] start: $n" # (fix3)
  once() { (cd "$HERE" && E2E_NAME=$n E2E_ROOM="e2e-$n-$$-$1" E2E_GFX=$g sh /private/tmp/claude-501/s/444457841775/scratchpad/brun.sh node --import ./preload.mjs "tests/$f" > "$log" 2>&1); rc=$?; }
  good() { [ "$rc" = "0" ] && ! grep -q -E "${V}(FAIL|SOME FAILED)" "$log" && grep -q -E "${V}(ALL OK|SKIP )" "$log"; }
  once 1; tries=1
  if ! good && [ "${E2E_RETRY:-0}" -ge 1 ]; then mv "$log" "$E2E_OUT/$n.try1.log"; once 2; tries=2; fi
  echo "$n rc=$rc $(( $(date +%s) - start ))s tries=$tries" >> "$E2E_OUT/times.txt"
  # (fix3) progress in the console as each test ends (CI: the job log shows how far the suite got even if the job dies)
  echo "[$(date +%H:%M:%S)] done: $n rc=$rc $(( $(date +%s) - start ))s tries=$tries $(grep -c -E "${V}PASS " "$log") passed, $(grep -c -E "${V}FAIL " "$log") failed$(grep -m1 -E "${V}SKIP " "$log" | sed -E "s/${V}/, /" | cut -c1-160)"
  grep -E "${V}FAIL " "$log" | head -n 5 | cut -c1-240 | sed "s/^/    $n: /"
  exit 0
fi

E2E_BASE=${1:-${E2E_BASE:-http://127.0.0.1:8787}}
E2E_OUT=${E2E_OUT:-$HERE/out}
WORKERS=${2:-${E2E_WORKERS:-3}}
export E2E_BASE E2E_OUT
mkdir -p "$E2E_OUT/shots"
rm -f "${E2E_OUT:?}/times.txt" "${E2E_OUT:?}/summary.md"
JOBS=$E2E_OUT/jobs.txt
# name | gfx (low = logic test: lowgfx + 20 fps redraw; full = visual test) | script in tests/      longest first
# (split tests: <test>-<part>; ONLY="<test>" selects all its parts, ONLY="<test>-<part>" one of them)
grep -E "^(${ONLY:-.*})(-[a-z0-9]+)* " > "$JOBS" <<'JOBS'
police   low  police.mjs
flow     full flow.mjs
shotski  full shotski.mjs
music    low  conga-music.mjs
clock    low  clock.mjs
sanity   low  sanity.mjs
conga    low  conga.mjs
hunt     low  hunt.mjs
ride-basic  low  ride-basic.mjs
ride-smart  low  ride-smart.mjs
ride-ends   low  ride-ends.mjs
ride-herds  low  ride-herds.mjs
ridetch  low  ride-touch.mjs
ios      full ios.mjs
touch    full touch.mjs
feed     low  feed.mjs
clock2   low  clock-happenings.mjs
pvp      low  pvp.mjs
sit      low  sit.mjs
sledhill low  sledhill.mjs
climb    low  climb.mjs
climb2-hop  low  climb2-hop.mjs
climb2-car  low  climb2-car.mjs
climb2-top  low  climb2-top.mjs
bus-line    low  bus-line.mjs
bus-torch   low  bus-torch.mjs
things   low  things.mjs
sweepfix low  sweepfix.mjs
knock    low  knock.mjs
snowball full snowball.mjs
daily    low  daily.mjs
radio    low  radio.mjs
wxseason low  weather-season.mjs
social   low  social.mjs
voice    low  voice.mjs
skirob   low  skirob.mjs
JOBS
if ! curl -s -o /dev/null --max-time 10 "$E2E_BASE/"; then echo "SUITE FAILED: no server at $E2E_BASE"; exit 1; fi
echo "e2e: $(wc -l < "$JOBS" | tr -d ' ') tests against $E2E_BASE, $WORKERS workers, output in $E2E_OUT"
T0=$(date +%s)
xargs -P "$WORKERS" -L 1 sh "$HERE/run.sh" --one < "$JOBS"
TOTAL=$(( $(date +%s) - T0 ))
echo "total ${TOTAL}s" >> "$E2E_OUT/times.txt"
cat "$E2E_OUT/times.txt"
# ---- verdict. A test is good only if it exited 0, printed no FAIL line and ended with its "ALL OK" summary
#      (or said "SKIP <reason>": it cannot run here). Only lines that START with FAIL count: the 429 "Failed to
#      load resource" that the feed test provokes on purpose shows up inside its PASS lines, never as a FAIL line.
bad=""; crashed=""; mute=""; skipped=""; flaky=""
SUM=$E2E_OUT/summary.md
{ echo "| Test | Result | Time | Runs |"; echo "| --- | --- | --- | --- |"; } > "$SUM"
while read -r n rest; do
  [ -z "$n" ] && continue
  log=$E2E_OUT/$n.log
  line=$(grep -E "^$n rc=" "$E2E_OUT/times.txt")
  rc=$(echo "$line" | sed -E 's/.* rc=([0-9]+) .*/\1/')
  secs=$(echo "$line" | sed -E 's/.* ([0-9]+s) .*/\1/')
  tries=$(echo "$line" | sed -E 's/.*tries=([0-9]+).*/\1/')
  if grep -q -E "${V}(FAIL|SOME FAILED)" "$log" 2>/dev/null; then bad="$bad $n"; res="FAILED"
  elif [ "$rc" != "0" ]; then crashed="$crashed $n(rc=${rc:-none})"; res="CRASHED (exit ${rc:-none})"
  elif grep -q -E "${V}SKIP " "$log" 2>/dev/null; then skipped="$skipped $n"; res="skipped: $(grep -m1 -E "${V}SKIP " "$log" | sed -E "s/${V}SKIP //" | cut -c1-200)"
  elif ! grep -q -E "${V}ALL OK" "$log" 2>/dev/null || ! grep -q -E "${V}PASS " "$log" 2>/dev/null; then mute="$mute $n"; res="NO VERDICT"
  elif [ "$tries" = "2" ]; then flaky="$flaky $n"; res="flaky (failed once, passed on the second run)"
  else res="ok"; fi
  echo "| $n | $res | ${secs:-?} | ${tries:-?} |" >> "$SUM"
done < "$JOBS"
logs=$(while read -r n rest; do [ -n "$n" ] && printf '%s.log ' "$n"; done < "$JOBS")
counts="checks: $(cd "$E2E_OUT" && cat $logs 2>/dev/null | grep -c -E "${V}PASS ") passed, $(cd "$E2E_OUT" && cat $logs 2>/dev/null | grep -c -E "${V}FAIL ") failed"
echo "$counts"
[ -n "$skipped" ] && (cd "$E2E_OUT" && grep -H -E "${V}SKIP " $logs 2>/dev/null | cut -c1-320)
[ -n "$flaky" ] && echo "flaky (failed once, passed on the second run):$flaky"
{ echo; echo "$counts, total ${TOTAL} s, $WORKERS workers."; } >> "$SUM"
if [ -n "$flaky" ]; then
  { echo; echo "First (failed) run of the flaky tests:"; echo '```'; for n in $flaky; do grep -H -E "${V}FAIL " "$E2E_OUT/$n.try1.log" 2>/dev/null | sed "s|^$E2E_OUT/||" | cut -c1-320; done; echo '```'; } >> "$SUM"
fi
if [ -n "$bad$crashed$mute" ]; then
  fails=$(cd "$E2E_OUT" && grep -H -E "${V}FAIL " $logs 2>/dev/null | cut -c1-320)
  echo "$fails"
  { echo; echo "Failed checks:"; echo '```'; echo "$fails"; echo '```'; } >> "$SUM"
  for c in $crashed $mute; do n=${c%%\(*}; echo "--- $n.log (last lines)"; tail -n 12 "$E2E_OUT/$n.log" | cut -c1-300; done
  echo "SUITE FAILED: failed checks:${bad:- none}  crashed:${crashed:- none}  no verdict:${mute:- none}"
  { echo; echo "**SUITE FAILED**: failed checks:${bad:- none}; crashed:${crashed:- none}; no verdict:${mute:- none}"; } >> "$SUM"
  exit 1
fi
echo "SUITE OK"
{ echo; echo "**SUITE OK**"; } >> "$SUM"
