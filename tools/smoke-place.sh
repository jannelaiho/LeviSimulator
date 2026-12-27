#!/bin/sh
set -eu
# Proves a place pack boots: builds PLACE=<id>, starts its Worker, and has two players load the world and meet.
# Usage: tools/smoke-place.sh [place-id]   (default: test)
{
root=$(cd "$(dirname "$0")/.." && pwd)
PLACE=${1:-${PLACE:-test}}
export PLACE
port=${SMOKE_PORT:-8797}
[ -f "$root/places/$PLACE/place.json" ] || { echo "smoke-place: no places/$PLACE/place.json" >&2; exit 2; }
cd "$root/game"
sh "$root/tools/ensure-game-deps.sh"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/levi-smoke.XXXXXX")
pid=
kill_tree() {
  for child in $(pgrep -P "$1" 2>/dev/null || true); do kill_tree "$child"; done
  kill "$1" 2>/dev/null || true
}
cleanup() {
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && kill_tree "$pid"
  rm -rf "$tmp"
}
trap cleanup EXIT
npx vite build --bypass-lock --outDir "$tmp/dist" --emptyOutDir
trap 'exit 130' INT
trap 'exit 143' TERM
node wranglerPlace.mjs dev --local --port "$port" --ip 127.0.0.1 --persist-to "$tmp/data" --var FEED_DEBUG:1 --assets "$tmp/dist" &
pid=$!
i=0
until curl --fail --silent --max-time 2 "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; do
  kill -0 "$pid" 2>/dev/null || { echo "smoke-place: the Worker exited" >&2; exit 1; }
  i=$((i + 1))
  [ "$i" -lt 60 ] || { echo "smoke-place: the Worker did not start" >&2; exit 1; }
  sleep 1
done
E2E_BASE="http://127.0.0.1:$port" E2E_NAME="place-smoke-$PLACE" sh tests/e2e/gate.sh node tests/e2e/place-smoke.mjs
}
