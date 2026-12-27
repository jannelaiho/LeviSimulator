#!/bin/sh
set -eu
# One-command per-frame profile: builds an unminified copy of the game, serves it offline, enters the game quietly
# (works on software WebGL in a cloud container), optionally skis, and prints draw calls and the top self-time functions.
#
#   tools/profile-frame.sh [--at frontslope] [--ski] [--profile 15] [--top 20] [--low|--gfx high] [--time 12:00] [--weather clear] [--size 640x360]
#   tools/profile-frame.sh --against origin/main [the same options]
#
# Any tests/e2e/look.mjs option works. Defaults: --at frontslope, --profile 15, and --ski when no option is given (pass --ski yourself otherwise).
# --ski without --at or --venue skis down piste 5.3 with --seed 1, the same route every time. The GL draw calls are no-ops, so
# the numbers are the game's JS plus three's per-frame traversal and state setup, not rasterisation or GPU time.
# When the page crashes or stops answering (it can run out of memory on software WebGL) the measurement runs once more.
# --against REF builds that commit too, measures it and this checkout (as it is, uncommitted changes included) in turn, three times each with the
# same options and --seed 1 unless another is given, and prints the middle value and the spread of both, and whether they differ by more than that
# (about 5 minutes on software WebGL). The JSON line of every run goes to stderr, for --heap, --draws and --slowest.
# Peak memory of the browser's processes goes to stderr after each run.
# Output: one JSON line per stop with profile.{frames,calls,triangles,cpuMsPerFrame,usPerDraw,steady,top[{fn,msPerFrame}],
# costs{features[{feature,msPerFrame,phases}],drawing,topOthers}}.
cd "$(dirname "$0")/../game"
RUNS_EACH=3
ref=
left=$#
while [ "$left" -gt 0 ]; do
  arg=$1
  shift
  left=$((left - 1))
  if [ "$arg" != --against ]; then
    set -- "$@" "$arg"
    continue
  fi
  if [ "$left" -eq 0 ] || [ -z "$1" ]; then
    echo "profile-frame: --against needs a commit, branch or tag" >&2
    exit 2
  fi
  ref=$1
  shift
  left=$((left - 1))
done
if [ -n "$ref" ]; then
  case " $* " in
    *" --raw"* | *" --trace"*)
      echo "profile-frame: --raw and --trace name one file for one run: leave them out with --against" >&2
      exit 2
      ;;
  esac
  sha=$(git rev-parse --verify --quiet "$ref^{commit}") || {
    echo "profile-frame: no commit \"$ref\" here; fetch it first" >&2
    exit 2
  }
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/levi-profile-frame.XXXXXX")
out="$work/out"
servers=
look=
cleanup() {
  if [ -n "$look" ]; then pkill -P "$look" 2>/dev/null || true; fi
  for p in $look $servers; do kill "$p" 2>/dev/null || true; done
  rm -rf "$work"
  if [ -n "$ref" ]; then git worktree prune; fi
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM
# builds the game in directory $2 and serves it under the name $1; leaves the address in $url
serve() {
  (cd "$2" && npx vite build --bypass-lock --minify false --outDir "$work/$1" --emptyOutDir >/dev/null)
  port=$(node -e 'const s=require("net").createServer().listen(0,()=>{console.log(s.address().port);s.close()})')
  node node_modules/vite/bin/vite.js preview --outDir "$work/$1" --host 127.0.0.1 --port "$port" --strictPort --bypass-lock >"$work/$1.log" 2>&1 &
  servers="$servers $!"
  for _ in $(seq 1 60); do
    grep -q "127.0.0.1:$port" "$work/$1.log" && break
    sleep 0.5
  done
  grep -q "127.0.0.1:$port" "$work/$1.log" || { cat "$work/$1.log" >&2; exit 1; }
  url="http://127.0.0.1:$port"
}

serve now .
now=$url
if [ -n "$ref" ]; then
  git worktree add --quiet --detach "$work/tree" "$sha"
  if cmp -s package-lock.json "$work/tree/game/package-lock.json"; then
    ln -s "$PWD/node_modules" "$work/tree/game/node_modules"
  else
    (cd "$work/tree/game" && npm ci --ignore-scripts --no-audit --no-fund >/dev/null)
  fi
  serve before "$work/tree/game"
  before=$url
fi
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
if [ -n "$ref" ]; then
  case " $* " in *" --seed"*) ;; *) set -- "$@" --seed 1 ;; esac
fi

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

# measures the build served at $1 with the options that follow
measure() {
  at=$1
  shift
  sh tests/e2e/gate.sh node tests/e2e/look.mjs "$at" "${TMPDIR:-/tmp}/levi-profile-frame-out" "$@" >"$out" &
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

# the same, and once more after a crash; the lines are in $out
measure_surely() {
  status=0
  measure "$@" || status=$?
  if [ "$status" -ne 0 ] && grep -Eq 'crashed|CRASHED|has been closed|of memory left|Timeout [0-9]+ms exceeded|HUD never came up' "$out"; then
    cat "$out" >&2
    echo "profile-frame: the page crashed or stopped answering; measuring once more" >&2
    status=0
    measure "$@" || status=$?
  fi
  return "$status"
}

if [ -z "$ref" ]; then
  status=0
  measure_surely "$now" "$@" || status=$?
  cat "$out"
  exit "$status"
fi

run=1
while [ "$run" -le "$RUNS_EACH" ]; do
  # each goes first every other time, so that a machine getting slower or faster treats both alike
  if [ $((run % 2)) -eq 1 ]; then turns="before now"; else turns="now before"; fi
  for name in $turns; do
    echo "profile-frame: run $run of $RUNS_EACH, $name" >&2
    if [ "$name" = now ]; then url=$now; else url=$before; fi
    status=0
    measure_surely "$url" "$@" || status=$?
    if [ "$status" -ne 0 ]; then
      cat "$out"
      echo "profile-frame: a run of $name failed, so the two were not compared" >&2
      exit "$status"
    fi
    cat "$out" >&2
    cat "$out" >>"$work/$name.lines"
  done
  run=$((run + 1))
done
node tests/e2e/profile-against.mjs "$work/before.lines" "$work/now.lines" "$(git log -1 --format='%h (%s)' "$sha")"
