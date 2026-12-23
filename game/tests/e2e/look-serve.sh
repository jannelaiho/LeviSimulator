#!/bin/sh
# Builds the game into a private directory and serves it offline (no Worker) on a free port, for tests/e2e/look.mjs.
#   sh tests/e2e/look-serve.sh [--dist DIR] [port]     prints vite's "Local: http://127.0.0.1:<port>/" line when it is ready and stays in the foreground
# --dist DIR serves a build that exists (npx vite build --outDir DIR) as it is, and leaves it there. VITE_FLAGS in front of the command goes into a build made here.
# Stop it with the process id of this command; its server and build directory are gone when it ends. Run it from game/.
set -e
dist=
if [ "${1-}" = --dist ]; then
  dist=${2-}
  [ -f "$dist/index.html" ] || { echo "look-serve: no build in '$dist'" >&2; exit 2; }
  shift 2
fi
[ "$#" -le 1 ] || { echo "look-serve: usage: look-serve.sh [--dist DIR] [port]" >&2; exit 2; }
if [ -n "${1-}" ] && ! node -e 'require("net").createServer().once("error",()=>process.exit(1)).listen(Number(process.argv[1]),"127.0.0.1",function(){this.close()})' "$1"; then
  echo "look-serve: port $1 is in use. Pictures from it would show the build its server has, not yours: stop it or pick another port." >&2
  exit 2
fi
dir=$(mktemp -d "${TMPDIR:-/tmp}/look-dist.XXXXXX")
child=
cleanup() {
  if [ -n "$child" ]; then
    kill "$child" 2>/dev/null || true
    wait "$child" 2>/dev/null || true
  fi
  rm -rf "$dir"
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM
# vite runs in the background and without the npx wrapper: a signal reaches this script at once, and vite dies with it
vite() {
  node node_modules/vite/bin/vite.js "$@" &
  child=$!
  wait "$child"
  child=
}
port=${1:-$(node -e 'const s=require("net").createServer().listen(0,()=>{console.log(s.address().port);s.close()})')}
[ -n "$dist" ] || vite build --bypass-lock --outDir "$dir" --emptyOutDir >&2
vite preview --outDir "${dist:-$dir}" --host 127.0.0.1 --port "$port" --strictPort --bypass-lock
