#!/bin/sh
# Builds the game into a private directory and serves it offline (no Worker) on a free port, for tests/e2e/look.mjs.
#   sh tests/e2e/look-serve.sh [port]     prints vite's "Local: http://127.0.0.1:<port>/" line when it is ready and stays in the foreground
# Stop it with the process id of this command; its server and build directory are gone when it ends. Run it from game/.
set -e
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
vite build --outDir "$dir" --emptyOutDir >&2
vite preview --outDir "$dir" --host 127.0.0.1 --port "$port" --strictPort --bypass-lock
