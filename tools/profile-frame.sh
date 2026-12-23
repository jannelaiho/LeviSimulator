#!/bin/sh
set -eu
# One-command per-frame profile: builds an unminified copy of the game, serves it offline, enters the game quietly
# (works on software WebGL in a cloud container), optionally skis, and prints draw calls and the top self-time functions.
#
#   tools/profile-frame.sh [--at frontslope] [--ski] [--profile 15] [--top 20] [--low|--gfx high] [--time 12:00] [--weather clear] [--size 640x360]
#
# Any tests/e2e/look.mjs option works. Defaults: --at frontslope, --profile 15, and --ski when no option is given (pass --ski yourself otherwise).
# --ski without --at or --venue skis down piste 5.3 with --seed 1, the same route every time. The GL draw calls are no-ops, so
# the numbers are the game's JS plus three's per-frame traversal and state setup, not rasterisation or GPU time.
# When the page crashes or stops answering (it can run out of memory on software WebGL) the measurement runs once more.
# Peak memory of the browser's processes goes to stderr after each run.
# Output: one JSON line per stop with profile.{frames,calls,triangles,cpuMsPerFrame,usPerDraw,steady,top[{fn,msPerFrame}],
# costs{features[{feature,msPerFrame,phases}],drawing,topOthers}}.
cd "$(dirname "$0")/../game"
dist=$(mktemp -d "${TMPDIR:-/tmp}/levi-profile-frame.XXXXXX")
log="$dist.log"
server=
look=
cleanup() {
  if [ -n "$look" ]; then pkill -P "$look" 2>/dev/null || true; fi
  for p in $look $server; do kill "$p" 2>/dev/null || true; done
  rm -rf "$dist" "$log" "$log.out"
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM
npx vite build --bypass-lock --minify false --outDir "$dist" --emptyOutDir >/dev/null
port=$(node -e 'const s=require("net").createServer().listen(0,()=>{console.log(s.address().port);s.close()})')
node node_modules/vite/bin/vite.js preview --outDir "$dist" --host 127.0.0.1 --port "$port" --strictPort --bypass-lock >"$log" 2>&1 &
server=$!
for _ in $(seq 1 60); do
  grep -q "127.0.0.1:$port" "$log" && break
  sleep 0.5
done
grep -q "127.0.0.1:$port" "$log" || { cat "$log" >&2; exit 1; }
if [ $# -eq 0 ]; then set -- --ski; fi
case " $* " in
  *" --at"* | *" --venue"*) ;;
  *" --ski"*)
    # piste 5.3, straight down: on the front slope the player only crawls
    heading=@yaw=-0.893
    case " $* " in *" --yaw"*) heading= ;; esac
    set -- "$@" --at "429.4,-444.4$heading"
    case " $* " in *" --seed"*) ;; *) set -- "$@" --seed 1 ;; esac
    ;;
  *) set -- "$@" --at frontslope ;;
esac
case " $* " in *" --profile"*) ;; *) set -- "$@" --profile 15 ;; esac

# resident memory of a process and everything under it, in MB: "<total> <largest process> <its --type>"
memory_of() {
  ps -A -o pid=,ppid=,rss=,args= | awk -v root="$1" '
    { parent[$1] = $2; rss[$1] = $3; type[$1] = match($0, /--type=[a-z-]+/) ? substr($0, RSTART + 7, RLENGTH - 7) : "main" }
    END {
      for (p in parent) {
        for (q = p; q != "" && q != root && q in parent; q = parent[q]);
        if (q != root) continue
        total += rss[p]
        if (rss[p] > most) { most = rss[p]; kind = type[p] }
      }
      printf "%d %d %s\n", total / 1024, most / 1024, kind
    }'
}

measure() {
  sh tests/e2e/gate.sh node tests/e2e/look.mjs "http://127.0.0.1:$port" "${TMPDIR:-/tmp}/levi-profile-frame-out" "$@" >"$log.out" &
  look=$!
  peak=0
  largest=0
  kind=none
  while kill -0 "$look" 2>/dev/null; do
    read -r total most type <<MEM
$(memory_of "$look")
MEM
    if [ "${total:-0}" -gt "$peak" ]; then
      peak=$total
      largest=$most
      kind=$type
    fi
    sleep 1
  done
  status=0
  wait "$look" || status=$?
  look=
  echo "profile-frame: peak memory $peak MB, $largest MB of it in the $kind process" >&2
  return "$status"
}

status=0
measure "$@" || status=$?
if [ "$status" -ne 0 ] && grep -Eq 'crashed|CRASHED|has been closed|of memory left|Timeout [0-9]+ms exceeded|HUD never came up' "$log.out"; then
  cat "$log.out" >&2
  echo "profile-frame: the page crashed or stopped answering; measuring once more" >&2
  status=0
  measure "$@" || status=$?
fi
cat "$log.out"
exit "$status"
