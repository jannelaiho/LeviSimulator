#!/bin/sh
# Builds the game into a private directory and serves it offline (no Worker) on a free port, for tests/e2e/look.mjs.
#   sh tests/e2e/look-serve.sh [port]     prints "serving http://127.0.0.1:<port>" and stays in the foreground
# Stop it with the process id of this command. Run it from game/.
set -e
dir=$(mktemp -d "${TMPDIR:-/tmp}/look-dist.XXXXXX")
trap 'rm -rf "$dir"' EXIT
port=${1:-$(node -e 'const s=require("net").createServer().listen(0,()=>{console.log(s.address().port);s.close()})')}
npx vite build --outDir "$dir" --emptyOutDir >&2
echo "serving http://127.0.0.1:$port"
exec npx vite preview --outDir "$dir" --host 127.0.0.1 --port "$port" --strictPort
