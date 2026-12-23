#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_GLOBAL="$tmp/global" GIT_CONFIG_NOSYSTEM=1
git config --file "$GIT_CONFIG_GLOBAL" user.name Test
git config --file "$GIT_CONFIG_GLOBAL" user.email test@example.com

git init -q --bare "$tmp/origin.git"
git clone -q "$tmp/origin.git" "$tmp/mine" 2>/dev/null
git -C "$tmp/mine" commit -q --allow-empty -m base
git -C "$tmp/mine" push -q origin HEAD:pr-assets
git clone -q -b pr-assets "$tmp/origin.git" "$tmp/other"
mkdir "$tmp/bin" "$tmp/shots"
printf 'mine\n' >"$tmp/shots/mine.png"

# The hook runs after the script has fetched and committed, so another push here makes its push lose the race.
cat >"$tmp/mine/.git/hooks/pre-push" <<'EOF2'
#!/bin/sh
cd "$TEST_TMP"
left=$(cat races)
[ "$left" -gt 0 ] || exit 0
echo $((left - 1)) >races
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
git -C other pull -q --rebase
git -C other commit -q --allow-empty -m "docs: add screenshots for other $left"
git -C other push -q origin HEAD:pr-assets
EOF2
chmod +x "$tmp/mine/.git/hooks/pre-push"
printf '#!/bin/sh\n' >"$tmp/bin/sleep"
chmod +x "$tmp/bin/sleep"
export PATH="$tmp/bin:$PATH" TEST_TMP="$tmp"

upload() { (cd "$tmp/mine" && sh "$root/tools/pr-assets.sh" --confirm "$1" "$tmp/shots/mine.png") >"$tmp/out" 2>&1; }
fail() {
  echo "FAIL $1" >&2
  cat "$tmp/out" >&2
  exit 1
}
remote() { git -C "$tmp/origin.git" "$@"; }

echo 3 >"$tmp/races"
upload feat/retried || fail "three lost races were not retried"
[[ $(remote show pr-assets:pr/feat/retried/mine.png) == mine ]] || fail "screenshot missing after retry"
[[ $(remote log --format=%s pr-assets | grep -c 'for other') == 3 ]] || fail "another thread's commit was lost"

before=$(remote rev-parse pr-assets)
upload feat/retried || fail "uploading the same file again failed"
[[ $(remote rev-parse pr-assets) == "$before" ]] || fail "uploading the same file again pushed a commit"
git -C "$tmp/mine" config url."$tmp/origin.git".insteadOf https://github.com/someone/game.git
git -C "$tmp/mine" config remote.origin.url https://github.com/someone/game.git
cp "$tmp/shots/mine.png" "$tmp/shots/bar at night.png"
link=$(cd "$tmp/mine" && sh "$root/tools/pr-assets.sh" --confirm feat/retried "$tmp/shots/mine.png" "$tmp/shots/bar at night.png" 2>"$tmp/out" | grep '^!')
at=https://github.com/someone/game/blob/pr-assets/pr/feat/retried
[[ $link == "![mine]($at/mine.png?raw=true)"$'\n'"![bar at night]($at/bar%20at%20night.png?raw=true)" ]] || fail "wrong image links: $link"

echo 4 >"$tmp/races"
if upload feat/beaten; then fail "a push that never succeeds reported success"; fi
grep -q 'giving up' "$tmp/out" || fail "no message after giving up"
if remote cat-file -e pr-assets:pr/feat/beaten/mine.png 2>/dev/null; then fail "screenshot pushed after giving up"; fi

echo 0 >"$tmp/races"
upload pr/feat/prefixed || fail "a name that starts with pr/ was refused"
[[ $(remote show pr-assets:pr/feat/prefixed/mine.png) == mine ]] || fail "pr/ was nested twice"
