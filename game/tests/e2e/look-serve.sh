#!/bin/sh
# Builds the game into a private directory and serves it offline (no Worker) on a free port, for tests/e2e/look.mjs.
#   sh tests/e2e/look-serve.sh [port]     prints vite's "Local: http://127.0.0.1:<port>/" line when it is ready and stays in the foreground
# Stop it with the process id of this command; its build directory is removed then. Run it from game/.
set -e
dir=$(mktemp -d "${TMPDIR:-/tmp}/look-dist.XXXXXX")
trap 'rm -rf "$dir"' EXIT
port=${1:-$(node -e 'const s=require("net").createServer().listen(0,()=>{console.log(s.address().port);s.close()})')}
npx vite build --outDir "$dir" --emptyOutDir >&2
npx vite preview --outDir "$dir" --host 127.0.0.1 --port "$port" --strictPort --bypass-lock
