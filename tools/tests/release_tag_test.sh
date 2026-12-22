#!/usr/bin/env bash
# release.sh must have the last release's tag even when that release was published while it ran.
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL="$tmp/gitconfig"
printf '[user]\nname=Tester\nemail=test@example.invalid\n' >"$GIT_CONFIG_GLOBAL"
mkdir -p "$tmp/bin" "$tmp/seed/game" "$tmp/seed/tools"
git init -q --bare -b main "$tmp/origin.git"
git init -q -b main "$tmp/seed"
: >"$tmp/seed/game/package.json"
: >"$tmp/seed/tools/ensure-game-deps.sh"
git -C "$tmp/seed" add .
git -C "$tmp/seed" commit -q -m base
git -C "$tmp/seed" push -q "$tmp/origin.git" main
git clone -q "$tmp/origin.git" "$tmp/repo"
# the release is published, with its tag, only once release.sh asks for it
cat >"$tmp/bin/gh" <<MOCK
#!/bin/sh
[ "\${TAG_GONE:-}" = 1 ] || git --git-dir="$tmp/origin.git" tag -f v9 main >/dev/null
echo '[{"tag_name":"v9","draft":false,"prerelease":false,"published_at":"2026-01-01T00:00:00Z"}]'
MOCK
cat >"$tmp/bin/npm" <<'MOCK'
#!/bin/sh
case "$*" in
  'run test:affected -- v9') git rev-parse -q --verify v9 >/dev/null && echo 'base found' >&2; exit 7 ;;
esac
MOCK
printf '#!/bin/sh\n' >"$tmp/bin/npx"
chmod +x "$tmp/bin/gh" "$tmp/bin/npm" "$tmp/bin/npx"

run() { (cd "$tmp/repo" && PATH="$tmp/bin:$PATH" bash "$root/tools/release.sh" 2>&1) || true; }
out=$(run)
grep -q '^base found$' <<<"$out" || { echo "FAIL a tag published during the run was not fetched: $out" >&2; exit 1; }
git -C "$tmp/repo" tag -d v9 >/dev/null
git --git-dir="$tmp/origin.git" tag -d v9 >/dev/null
out=$(TAG_GONE=1 run)
grep -q 'could not fetch the tag v9' <<<"$out" || { echo "FAIL a missing tag was not named: $out" >&2; exit 1; }
echo 'PASS release fetches the tag of the last published release, or names it'
