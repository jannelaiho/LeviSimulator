#!/usr/bin/env bash
# Boots the whole game locally: the Worker (wrangler dev, no credentials) and the Vite client with an /api proxy.
# Works on macOS (bash 3.2, BSD tools) and in the cloud container. Ctrl-C stops both.
#   ./start-local-env.sh                 hot-reload client on :5173, Worker on :8787
#   ./start-local-env.sh --built         one frozen production build served by the Worker alone on :8787
#   --client-port N / --worker-port N    change the ports; --no-install skips the dependency check
set -eu

root=$(cd -- "$(dirname -- "$0")" && pwd)
client_port=5173
worker_port=8787
built=0
install=1

while [ $# -gt 0 ]; do
  case $1 in
    --built) built=1 ;;
    --no-install) install=0 ;;
    --client-port) client_port=${2:?--client-port needs a number}; shift ;;
    --worker-port) worker_port=${2:?--worker-port needs a number}; shift ;;
    -h | --help) sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
  shift
done

command -v node >/dev/null 2>&1 || { echo "Node.js 26 is required (see .nvmrc); install it from https://nodejs.org or with nvm" >&2; exit 1; }
want=$(tr -d '[:space:]v' <"$root/.nvmrc")
have=$(node -p 'process.versions.node.split(".")[0]')
if [ "$have" != "$want" ]; then
  echo "Node $want is required (see .nvmrc) but this is $(node -v). Try: nvm install $want && nvm use $want" >&2
  exit 1
fi

cd "$root/game"

# npm ci when node_modules is missing or older than the lockfile
if [ "$install" = 1 ] && { [ ! -x node_modules/.bin/vite ] || [ ! -x node_modules/.bin/wrangler ] || [ package-lock.json -nt node_modules/.package-lock.json ]; }; then
  echo "Installing dependencies (npm ci)..."
  npm ci
fi

port_free() { node -e 'const s=require("net").createServer();s.on("error",()=>process.exit(1));s.listen(+process.argv[1],"127.0.0.1",()=>s.close())' "$1"; }
for p in $worker_port $([ "$built" = 1 ] || echo "$client_port"); do
  port_free "$p" || { echo "Port $p is already in use; pick another with --client-port / --worker-port" >&2; exit 1; }
done

if [ "$built" = 1 ]; then
  echo "Building..."
  npm run build
else
  # wrangler refuses to start without its assets directory; the dev server serves the client itself
  mkdir -p dist
fi

# own process groups, so one signal stops a server and everything it spawned
set -m
pids=""
stop() {
  status=$?
  trap - INT TERM EXIT
  echo
  echo "Stopping..."
  for p in $pids; do kill -TERM -- "-$p" 2>/dev/null || true; done
  wait 2>/dev/null || true
  exit $status
}
trap stop EXIT
trap "exit 0" INT TERM

# FEED_DEBUG lifts the per-address limits so several local tabs can play together; never set in production
npx wrangler dev --local --port "$worker_port" --ip 127.0.0.1 --var FEED_DEBUG:1 </dev/null &
pids="$pids $!"
if [ "$built" = 1 ]; then
  url="http://localhost:$worker_port"
else
  LEVI_WORKER_PORT=$worker_port npx vite --port "$client_port" --strictPort </dev/null &
  pids="$pids $!"
  url="http://localhost:$client_port"
fi

# wait for the entry point, bail out if a server died
i=0
until curl -fs -m 2 -o /dev/null "$url/"; do
  for p in $pids; do kill -0 "$p" 2>/dev/null || { echo "A server exited before it was ready" >&2; exit 1; }; done
  i=$((i + 1))
  [ $i -lt 120 ] || { echo "Timed out waiting for $url" >&2; exit 1; }
  sleep 1
done
echo
echo "Game ready: $url   (Ctrl-C stops everything)"
wait
