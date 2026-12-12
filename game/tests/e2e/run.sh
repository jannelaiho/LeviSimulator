#!/bin/sh
# End-to-end suite: Playwright tests against a running server, in a pool of parallel workers; every test gets
# its own multiplayer room.
#   sh run.sh [BASE] [WORKERS]        BASE default $E2E_BASE or http://127.0.0.1:8787, WORKERS default 3 (or $E2E_WORKERS);
#                                     an idle 12-core M2 Pro takes 5-6 (no job runs much over a minute, so the wall
#                                     time is about the total divided by the workers)
#   E2E_OUT=<dir>                     logs (<name>.log), times.txt, summary.md and shots/ go here (default: ./out next to this file)
#   ONLY="feed|pvp" sh run.sh ...     run a subset; a split test's parts are <test>-<part>: ONLY=ride runs every ride-* part
#   E2E_RETRY=0                       no second run (default 1: a test that failed in the pool runs once more, alone,
#                                     after the pool; passing then = "flaky", listed apart and not a failure)
#   E2E_KNOWN=<file>                  the known failures on main (default known-failures.txt next to this file): a test
#                                     that ended with a verdict (exit 1) or the watchdog (124) and whose every FAIL line is
#                                     listed there is a "known failure", not retried and not a failure of the run;
#                                     E2E_KNOWN=/dev/null counts every failure
#   E2E_LOWGFX=1                      every test in low graphics, also the visual ones (CI: no GPU)
#   E2E_RENDER=software, E2E_SLOW=<n> software WebGL / all time limits times n: see lib.mjs and the README
# Ends with "SUITE OK: tests: <n> passed, 0 failed, <n> skipped" (exit 0) or "SUITE FAILED: tests: ..." (exit 1), with
# "; flaky: <names>" after the counts when a test failed in the pool and passed alone (exit 0 unless something else failed)
# and "; known: <name>(#<issue>)" when a test failed only in checks listed in known-failures.txt (exit 0 likewise).
HERE=$(cd "$(dirname "$0")" && pwd)
V='^(\[[0-9.]+s\] )?' # log lines carry an elapsed-time prefix
# is_known <name> <log> <rc>: the test ended on its own (its verdict, or the watchdog) and failed only in checks that
# known-failures.txt lists for it; prints the issues. A kill or crash after a listed check is not known.
is_known() { { [ "$3" = "1" ] || [ "$3" = "124" ]; } && node "$HERE/known.mjs" match "$KNOWN" "$1" "$2"; }
# A run is good when it exited 0, printed no FAIL line, and either skipped or ended with ALL OK after a PASS line.
good() { [ "$2" = "0" ] && ! grep -q -E "${V}(FAIL|SOME FAILED)" "$1" && { grep -q -E "${V}SKIP " "$1" || { grep -q -E "${V}ALL OK" "$1" && grep -q -E "${V}PASS " "$1"; }; }; }

if [ "$1" = "--one" ]; then # worker: --one name gfx script [2 = the second run, alone after the pool]
  n=$2; g=$3; f=$4; try=${5:-1}
  [ "${E2E_LOWGFX:-0}" = "1" ] && g=low
  log=$E2E_OUT/$n.log
  if [ "$try" = "1" ]; then
    rm -f "${E2E_OUT:?}/${n:?}.log" "${E2E_OUT:?}/${n:?}.try1.log" "${E2E_OUT:?}/shots/${n:?}"_*.png # this test's files of the last run
  else
    mv "$log" "$E2E_OUT/$n.try1.log"
  fi
  start=$(date +%s)
  echo "[$(date +%H:%M:%S)] start: $n$([ "$try" = "1" ] || echo ", alone")" # (fix3)
  (cd "$HERE" && E2E_NAME=$n E2E_ROOM="e2e-$n-$$-$try" E2E_GFX=$g node --import ./preload.mjs "tests/$f" > "$log" 2>&1); rc=$?
  tries=$try
  echo "$n rc=$rc $(( $(date +%s) - start ))s tries=$tries" >> "$E2E_OUT/times.txt"
  # (fix3) progress in the console as each test ends (CI: the job log shows how far the suite got even if the job dies)
  echo "[$(date +%H:%M:%S)] done: $n rc=$rc $(( $(date +%s) - start ))s tries=$tries $(grep -c -E "${V}PASS " "$log") passed, $(grep -c -E "${V}FAIL " "$log") failed$(grep -m1 -E "${V}SKIP " "$log" | sed -E "s/${V}/, /" | cut -c1-160)"
  grep -E "${V}FAIL " "$log" | head -n 5 | cut -c1-240 | sed "s/^/    $n: /"
  exit 0
fi

E2E_BASE=${1:-${E2E_BASE:-http://127.0.0.1:8787}}
E2E_OUT=${E2E_OUT:-$HERE/out}
KNOWN=${E2E_KNOWN:-$HERE/known-failures.txt}
node "$HERE/known.mjs" check "$KNOWN" || { echo "SUITE FAILED: $KNOWN does not parse"; exit 1; }
WORKERS=${2:-${E2E_WORKERS:-3}}
export E2E_BASE E2E_OUT
mkdir -p "$E2E_OUT/shots"
rm -f "${E2E_OUT:?}/times.txt" "${E2E_OUT:?}/summary.md"
JOBS=$E2E_OUT/jobs.txt; ALL=$E2E_OUT/jobs-all.txt
# name | gfx (low = logic test: lowgfx + 20 fps redraw; full = visual test) | script in tests/      longest first
# (order: the measured times of the 2026-12-06 runs; longest first, so the pool ends evenly)
# (split tests: <test>-<part>; ONLY="<test>" selects all its parts, ONLY="<test>-<part>" one of them)
# the pattern is wrapped in anchors below, so an anchor the caller adds ('^legend$') is dropped rather than matching nothing
ONLY=$(printf '%s' "${ONLY:-.*}" | sed -e 's/^\^//' -e 's/\$$//' -e 's/|\^/|/g' -e 's/\$|/|/g' -e 's/(\^/(/g' -e 's/\$)/)/g')
grep -E "^(${ONLY})(-[a-z0-9]+)* " > "$JOBS" <<'JOBS'
sledhill-flow  low  sledhill-flow.mjs
sledhill-run   low  sledhill-run.mjs
sledhill-tube  low  sledhill-tube.mjs
sledhill-kids  low  sledhill-kids.mjs
feedtags       low  feedtags.mjs
feedcomments   low  feedcomments.mjs
sit            low  sit.mjs
ride-smart     low  ride-smart.mjs
sweepfix       low  sweepfix.mjs
choicewheel    low  choicewheel.mjs
today          low  today.mjs
cloudsave      low  cloudsave.mjs
game-menu      low  game-menu.mjs
arrival        low  arrival.mjs
ghost          low  ghost.mjs
ghost-rivals   low  ghost-rivals.mjs
race           low  race.mjs
recap          low  recap.mjs
tuikku         low  tuikku.mjs
bus-line       low  bus-line.mjs
social         low  social.mjs
meetup         low  meetup.mjs
vehicle-visibility low vehicle-visibility.mjs
radio          low  radio.mjs
climb2-top     low  climb2-top.mjs
roofstairs     low  roofstairs.mjs
ride-ends      low  ride-ends.mjs
knock          low  knock.mjs
ride-herds     low  ride-herds.mjs
ridetch        low  ride-touch.mjs
climb2-car     low  climb2-car.mjs
clock          low  clock.mjs
police         low  police.mjs
climb2-hop     low  climb2-hop.mjs
touch          low  touch.mjs
control-hints  low  control-hints.mjs
fight-guide    low  fight-guide.mjs
title-intro    full title-intro.mjs
title-intro-phone low  title-intro-phone.mjs
title-hotel    full title-hotel.mjs
webcams        low  webcams.mjs
hunt           low  hunt.mjs
molkky         full molkky.mjs
snowball       full snowball.mjs
ride-basic     low  ride-basic.mjs
feed           low  feed.mjs
yeti           low  yeti.mjs
daily          low  daily.mjs
sanity         low  sanity.mjs
settings       low  settings.mjs
pvp            low  pvp.mjs
climb          low  climb.mjs
jump           low  jump.mjs
sledhill-mp    low  sledhill-mp.mjs
reconnect      low  reconnect.mjs
shotski        low  shotski.mjs
shop           low  shop.mjs
cabins         low  cabins.mjs
cabinsphone    low  cabinsphone.mjs
jobs           low  jobs.mjs
cabinguests    low  cabinguests.mjs
flow           full flow.mjs
loading        full loading.mjs
wxseason       low  weather-season.mjs
conga          low  conga.mjs
music          low  conga-music.mjs
voice          low  voice.mjs
videocall      low  videocall.mjs
bus-torch      low  bus-torch.mjs
ios            full ios.mjs
clock2         low  clock-happenings.mjs
celeb          low  celeb-arrive.mjs
herd           low  herd-road.mjs
things         low  things.mjs
spots          low  spots.mjs
lift-board     low  lift-board.mjs
skirob         low  skirob.mjs
xc-collision   low  xc-collision.mjs
timescale      low  timescale.mjs
tabwheel       low  tabwheel.mjs
marks          low  marks.mjs
maps           low  maps.mjs
drops          low  drops.mjs
encounters     low  encounters.mjs
dream          low  dream.mjs
walkers        low  walkers.mjs
typing         low  typing.mjs
legend         low  legend.mjs
legend-arcs    low  legend-arcs.mjs
legend-scenes  low  legend-scenes.mjs
JOBS
[ -s "$JOBS" ] || { echo "SUITE FAILED: no tests match ONLY=${ONLY}" >&2; exit 1; }
cp "$JOBS" "$ALL"
if ! curl -s -o /dev/null --max-time 10 "$E2E_BASE/"; then echo "SUITE FAILED: no server at $E2E_BASE"; exit 1; fi
echo "e2e: $(wc -l < "$ALL" | tr -d ' ') tests against $E2E_BASE, $WORKERS workers, output in $E2E_OUT"
T0=$(date +%s)
xargs -P "$WORKERS" -L 1 sh "$HERE/run.sh" --one < "$JOBS"
# a test that failed in the pool runs once more, alone: passing then is load, not a bug in the change ("flaky")
AGAIN=$E2E_OUT/jobs-again.txt
: > "$AGAIN"
if [ "${E2E_RETRY:-1}" -ge 1 ]; then
  while read -r n g f; do
    [ -z "$n" ] && continue
    rc=$(grep -E "^$n rc=" "$E2E_OUT/times.txt" | tail -n 1 | sed -E 's/.* rc=([0-9]+) .*/\1/')
    # a failure main already has would fail alone too: running it again only costs time
    good "$E2E_OUT/$n.log" "$rc" || is_known "$n" "$E2E_OUT/$n.log" "$rc" > /dev/null || echo "$n $g $f 2" >> "$AGAIN"
  done < "$ALL"
fi
if [ -s "$AGAIN" ]; then
  echo "e2e: $(wc -l < "$AGAIN" | tr -d ' ') failed in the pool, once more alone: $(cut -d' ' -f1 "$AGAIN" | tr '\n' ' ')"
  xargs -P 1 -L 1 sh "$HERE/run.sh" --one < "$AGAIN"
fi
TOTAL=$(( $(date +%s) - T0 ))
echo "total ${TOTAL}s" >> "$E2E_OUT/times.txt"
cat "$E2E_OUT/times.txt"
# ---- verdict. A test passed only if it exited 0, printed no FAIL line, at least one PASS line and its "ALL OK"
#      summary. One that exited 0 with "SKIP <reason>" is skipped: counted apart, never as a pass. Anything else,
#      such as exit 0 with no verdict at all, is a failure. Only lines that START with FAIL count: the 429 "Failed to
#      load resource" that the feed test provokes on purpose shows up inside its PASS lines, never as a FAIL line.
bad=""; crashed=""; mute=""; skipped=""; flaky=""; skipfail=""; known=""; npass=0; nfail=0; nskip=0; nknown=0
SUM=$E2E_OUT/summary.md
{ echo "| Test | Result | Time | Runs |"; echo "| --- | --- | --- | --- |"; } > "$SUM"
while read -r n rest; do
  [ -z "$n" ] && continue
  log=$E2E_OUT/$n.log
  line=$(grep -E "^$n rc=" "$E2E_OUT/times.txt" | tail -n 1)
  rc=$(echo "$line" | sed -E 's/.* rc=([0-9]+) .*/\1/')
  secs=$(echo "$line" | sed -E 's/.* ([0-9]+s) .*/\1/')
  tries=$(echo "$line" | sed -E 's/.*tries=([0-9]+).*/\1/')
  if issues=$(is_known "$n" "$log" "$rc"); then
    known="$known $n($(echo "$issues" | tr ' ' ','))"; res="known failure on main: $issues"
    # its first run in the pool failed in something else too (or crashed): that is not known, so report it as flaky
    # with that run's output, as any test that failed in the pool and not alone
    rc1=$(grep -E "^$n rc=" "$E2E_OUT/times.txt" | head -n 1 | sed -E 's/.* rc=([0-9]+) .*/\1/')
    if [ "$tries" = "2" ] && ! is_known "$n" "$E2E_OUT/$n.try1.log" "$rc1" > /dev/null; then
      flaky="$flaky $n"; res="$res; flaky: its first run failed in checks that are not listed"
    fi
  elif grep -q -E "${V}(FAIL|SOME FAILED)" "$log" 2>/dev/null; then bad="$bad $n"; res="FAILED"
  elif [ "$rc" != "0" ]; then crashed="$crashed $n(rc=${rc:-none})"; res="CRASHED (exit ${rc:-none})"
  # failed in the pool and skipped alone: the skip does not cancel the failure
  elif [ "$tries" = "2" ] && grep -q -E "${V}SKIP " "$log" 2>/dev/null; then skipfail="$skipfail $n"; res="FAILED in the pool, skipped alone: $(grep -m1 -E "${V}SKIP " "$log" | sed -E "s/${V}SKIP //" | cut -c1-160)"
  elif grep -q -E "${V}SKIP " "$log" 2>/dev/null; then skipped="$skipped $n"; res="skipped: $(grep -m1 -E "${V}SKIP " "$log" | sed -E "s/${V}SKIP //" | cut -c1-200)"
  elif ! grep -q -E "${V}ALL OK" "$log" 2>/dev/null || ! grep -q -E "${V}PASS " "$log" 2>/dev/null; then mute="$mute $n"; res="NO VERDICT"
  elif [ "$tries" = "2" ]; then flaky="$flaky $n"; res="flaky (failed in the pool, passed alone)"
  else res="ok"; fi
  case $res in
    ok | flaky*) npass=$((npass + 1)) ;;
    skipped*) nskip=$((nskip + 1)) ;;
    known*) nknown=$((nknown + 1)) ;;
    *) nfail=$((nfail + 1)) ;;
  esac
  echo "| $n | $res | ${secs:-?} | ${tries:-?} |" >> "$SUM"
done < "$ALL"
logs=$(while read -r n rest; do [ -n "$n" ] && printf '%s.log ' "$n"; done < "$ALL")
counts="checks: $(cd "$E2E_OUT" && cat $logs 2>/dev/null | grep -c -E "${V}PASS ") passed, $(cd "$E2E_OUT" && cat $logs 2>/dev/null | grep -c -E "${V}FAIL ") failed"
echo "$counts"
# a skip is not a pass: each one is listed with its reason
for n in $skipped; do echo "skipped: $n: $(grep -m1 -E "${V}SKIP " "$E2E_OUT/$n.log" | sed -E "s/${V}SKIP //" | cut -c1-300)"; done
tests="tests: $npass passed, $nfail failed, $nskip skipped"
[ "$nknown" -gt 0 ] && tests="$tests, $nknown known failures on main"
[ -n "$flaky" ] && echo "flaky (failed in the pool, passed alone):$flaky"
fl=""
[ -n "$flaky" ] && fl="; flaky:$flaky"
[ -n "$known" ] && fl="$fl; known:$known"
if [ -n "$known" ]; then
  # listed, so not a failure of this run; but a later check of the test may not have run, and the FAIL lines show which
  kf=$(for k in $known; do n=${k%%\(*}; grep -H -E "${V}FAIL " "$E2E_OUT/$n.log" | sed "s|^$E2E_OUT/||" | cut -c1-320; done)
  echo "known failures on main (known-failures.txt), not failures of this run:"
  echo "$kf"
  { echo; echo "Known failures on main (tests/e2e/known-failures.txt), not counted as failures:"; echo '```'; echo "$kf"; echo '```'; } >> "$SUM"
fi
# a listed check that held: fixed (take it off the list) or, for an intermittent one, lucky this time
gone=$(node "$HERE/known.mjs" unseen "$KNOWN" "$E2E_OUT" $(cut -d' ' -f1 "$ALL"))
if [ -n "$gone" ]; then
  echo "$gone"
  { echo; echo "$gone" | sed 's/^/- /'; } >> "$SUM"
fi
{ echo; echo "$tests; $counts, total ${TOTAL} s, $WORKERS workers."; } >> "$SUM"
if [ -n "$flaky" ]; then
  # its FAIL lines; a first run that crashed or gave no verdict has none, so the end of its log instead
  { echo; echo "First (failed) run of the flaky tests:"; echo '```'; for n in $flaky; do
    t1=$E2E_OUT/$n.try1.log
    if grep -q -E "${V}FAIL " "$t1" 2>/dev/null; then grep -H -E "${V}FAIL " "$t1" | sed "s|^$E2E_OUT/||" | cut -c1-320
    else echo "$n.try1.log (no FAIL line; last lines):"; tail -n 12 "$t1" 2>/dev/null | cut -c1-300; fi
  done; echo '```'; } >> "$SUM"
fi
if [ -n "$bad$crashed$mute$skipfail" ]; then
  badlogs=$(for n in $bad; do printf '%s.log ' "$n"; done)
  fails=$(cd "$E2E_OUT" && { [ -z "$badlogs" ] || grep -H -E "${V}FAIL " $badlogs; for n in $skipfail; do grep -H -E "${V}FAIL " "$n.try1.log"; done; } 2>/dev/null | cut -c1-320)
  echo "$fails"
  { echo; echo "Failed checks:"; echo '```'; echo "$fails"; echo '```'; } >> "$SUM"
  for c in $crashed $mute; do n=${c%%\(*}; echo "--- $n.log (last lines)"; tail -n 12 "$E2E_OUT/$n.log" | cut -c1-300; done
  why="failed checks:${bad:- none}; crashed:${crashed:- none}; no verdict:${mute:- none}"
  [ -n "$skipfail" ] && why="$why; failed in the pool, skipped alone:$skipfail"
  echo "SUITE FAILED: $tests; $why$fl"
  { echo; echo "**SUITE FAILED**: $tests; $why$fl"; } >> "$SUM"
  exit 1
fi
echo "SUITE OK: $tests$fl"
{ echo; echo "**SUITE OK**: $tests$fl"; } >> "$SUM"
