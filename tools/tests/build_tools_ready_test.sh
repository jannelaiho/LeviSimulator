#!/usr/bin/env bash
set -euo pipefail

# tools/build-tools-ready.mjs on a made-up node_modules: which packages and which browser it accepts.
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
game=$tmp/game
mkdir -p "$tmp/tools" "$game/node_modules/playwright" "$game/node_modules/playwright-core"
cp "$root/tools/build-tools-ready.mjs" "$tmp/tools/"
echo '{}' >"$game/package.json"
echo '{"version":"1.66.1"}' >"$game/node_modules/playwright-core/package.json"
echo '{"browsers":[{"name":"chromium","browserVersion":"0"},{"name":"chromium-headless-shell","browserVersion":"161.0.1"}]}' >"$game/node_modules/playwright-core/browsers.json"
cat >"$game/node_modules/playwright/index.js" <<'MOCK'
const { LAUNCH_ERROR: error, MOCK_VERSION: got = "161.0.1" } = process.env;
exports.webkit = { executablePath: () => process.env.MOCK_WEBKIT };
exports.chromium = { launch: async () => { if (error) throw new Error(error); return { version: () => got, close: async () => {} }; } };
MOCK
cat >"$game/package-lock.json" <<'LOCK'
{"packages":{"":{"version":"0.1.0"},"node_modules/vite":{"version":"8.4.4"},"node_modules/other-system":{"version":"1.0.0","optional":true}}}
LOCK
mkdir -p "$tmp/webkit-2413" "$tmp/old/webkit-2388" "$tmp/linked"
touch "$tmp/webkit-2413/run.sh" "$tmp/old/webkit-2388/run.sh"
ln -s "$tmp/old/webkit-2388" "$tmp/linked/webkit-2413"
export MOCK_WEBKIT=$tmp/webkit-2413/run.sh
installed() { printf '{"packages":{%s}}' "$1" >"$game/node_modules/.package-lock.json"; }
expect() {
  local status=0 out
  out=$(node "$tmp/tools/build-tools-ready.mjs" 2>&1) || status=$?
  if [[ $status != "$1" || $out != "$2" ]]; then
    printf 'FAIL expected %s "%s", got %s "%s"\n' "$1" "$2" "$status" "$out" >&2
    exit 1
  fi
}

expect 1 'npm has not installed the packages; run `npm ci` in game/'
installed ''
expect 1 'node_modules/vite is not installed, the lockfile asks for 8.4.4; run `npm ci` in game/'
installed '"node_modules/vite":{"version":"8.4.1"}'
expect 1 'node_modules/vite is 8.4.1, the lockfile asks for 8.4.4; run `npm ci` in game/'
installed '"node_modules/vite":{"version":"8.4.4"}'
expect 0 ''
MOCK_WEBKIT=$tmp/linked/webkit-2413/run.sh expect 0 'webkit-2413, the WebKit of Playwright 1.66.1: webkit-2388 is installed in its place'
MOCK_WEBKIT=$tmp/none/webkit-2413/run.sh expect 1 'the WebKit of Playwright 1.66.1 is not installed; run `npx playwright install chromium webkit` in game/'
MOCK_VERSION=159.0.2 expect 0 'Chromium 161.0.1, the browser of Playwright 1.66.1: Chromium 159.0.2 is installed in its place'
LAUNCH_ERROR="browserType.launch: Executable doesn't exist at /x" expect 1 \
  'Chromium 161.0.1, the browser of Playwright 1.66.1, is not installed; run `npx playwright install chromium webkit` in game/'
LAUNCH_ERROR=$'no libnss3\nmore' expect 1 'Chromium 161.0.1, the browser of Playwright 1.66.1, does not start: no libnss3'
installed '"node_modules/vite":{"version":"8.4.4"},"node_modules/other-system":{"version":"0.9.0"}'
expect 1 'node_modules/other-system is 0.9.0, the lockfile asks for 1.0.0; run `npm ci` in game/'
mv "$game/node_modules" "$tmp/shared" && ln -s "$tmp/shared" "$game/node_modules"
expect 1 'node_modules/other-system is 0.9.0, the lockfile asks for 1.0.0; run `rm node_modules && npm ci` (it is a link) in game/'
printf '%s\n' 'PASS the installed packages and browser are compared with what the lockfile and Playwright ask for'
