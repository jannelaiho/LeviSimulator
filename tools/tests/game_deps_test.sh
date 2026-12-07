#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/repo/tools" "$tmp/repo/game" "$tmp/bin"
cp "$root/tools/ensure-game-deps.sh" "$tmp/repo/tools/"
cat >"$tmp/bin/npm" <<'EOF'
#!/bin/sh
echo "$*" >>"$CALLS"
[ "${FAIL_INSTALL:-false}" = false ] || exit 17
mkdir -p node_modules/.bin node_modules/three node_modules/@types/three node_modules/playwright
for tool in biome tsc vite wrangler; do
  printf '#!/bin/sh\nexit 0\n' >"node_modules/.bin/$tool"
  chmod +x "node_modules/.bin/$tool"
done
touch node_modules/three/package.json node_modules/@types/three/package.json node_modules/playwright/package.json
EOF
chmod +x "$tmp/bin/npm"
export PATH="$tmp/bin:$PATH" CALLS="$tmp/calls"

sh "$tmp/repo/tools/ensure-game-deps.sh"
sh "$tmp/repo/tools/ensure-game-deps.sh"
[[ $(wc -l <"$CALLS") -eq 1 ]] && grep -Fxq 'ci' "$CALLS" || {
  echo 'FAIL dependencies were not installed exactly once with npm ci' >&2
  exit 1
}
rm "$tmp/repo/game/node_modules/.bin/biome"
if FAIL_INSTALL=true sh "$tmp/repo/tools/ensure-game-deps.sh"; then
  echo 'FAIL dependency installation error was ignored' >&2
  exit 1
fi
printf '%s\n' 'PASS missing game dependencies are installed once and installation failures propagate'
