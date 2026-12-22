#!/bin/sh
set -eu
# One-command per-frame profile: builds an unminified copy of the game, serves it offline, enters the game quietly
# (works on software WebGL in a cloud container), optionally skis, and prints draw calls and the top self-time functions.
#
#   tools/profile-frame.sh [--at frontslope] [--ski] [--profile 15] [--top 20] [--low|--gfx high] [--time 12:00] [--weather clear] [--size 640x360]
#
# Any tests/e2e/look.mjs option works. Defaults: --at frontslope, --profile 15, and --ski when no option is given (pass --ski yourself otherwise). The GL draw calls are no-ops, so
# the numbers are the game's JS plus three's per-frame traversal and state setup, not rasterisation or GPU time.
# Output: one JSON line per stop with profile.{frames,calls,triangles,cpuMsPerFrame,top[{fn,msPerFrame}]}.
cd "$(dirname "$0")/../game"
dist=$(mktemp -d "${TMPDIR:-/tmp}/levi-profile-frame.XXXXXX")
log="$dist.log"
server=
cleanup() {
  [ -n "$server" ] && kill "$server" 2>/dev/null
  rm -rf "$dist" "$log"
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM
npx vite build --minify false --outDir "$dist" --emptyOutDir >/dev/null
port=$(node -e 'const s=require("net").createServer().listen(0,()=>{console.log(s.address().port);s.close()})')
node node_modules/vite/bin/vite.js preview --outDir "$dist" --host 127.0.0.1 --port "$port" --strictPort --bypass-lock >"$log" 2>&1 &
server=$!
for _ in $(seq 1 60); do
  grep -q "127.0.0.1:$port" "$log" && break
  sleep 0.5
done
grep -q "127.0.0.1:$port" "$log" || { cat "$log" >&2; exit 1; }
if [ $# -eq 0 ]; then set -- --ski; fi
case " $* " in *" --at"* | *" --venue"*) ;; *) set -- "$@" --at frontslope ;; esac
case " $* " in *" --profile"*) ;; *) set -- "$@" --profile 15 ;; esac
sh tests/e2e/gate.sh node tests/e2e/look.mjs "http://127.0.0.1:$port" "${TMPDIR:-/tmp}/levi-profile-frame-out" "$@"
