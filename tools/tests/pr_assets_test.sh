#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_GLOBAL="$tmp/global" GIT_CONFIG_NOSYSTEM=1
git config --file "$GIT_CONFIG_GLOBAL" user.name Test
git config --file "$GIT_CONFIG_GLOBAL" user.email test@example.com

git init -q --bare "$tmp/origin.git"
git -C "$tmp/origin.git" config uploadpack.allowFilter true
git clone -q "$tmp/origin.git" "$tmp/mine" 2>/dev/null
mkdir -p "$tmp/mine/pr/old"
printf 'old\n' >"$tmp/mine/pr/old/old.png"
git -C "$tmp/mine" add pr
git -C "$tmp/mine" commit -q -m base
old=$(git -C "$tmp/mine" rev-parse HEAD:pr/old/old.png)
git -C "$tmp/mine" push -q origin HEAD:pr-assets
git clone -q -b pr-assets "$tmp/origin.git" "$tmp/other"
mkdir "$tmp/bin" "$tmp/shots"
printf 'mine\n' >"$tmp/shots/mine.png"
hash=$(git hash-object "$tmp/shots/mine.png" | cut -c1-10)

# The hook runs after the script has fetched and committed, so another push here makes its push lose the race.
git -C "$tmp/mine" config core.hooksPath "$tmp/hooks"
mkdir "$tmp/hooks"
cat >"$tmp/hooks/pre-push" <<'EOF2'
#!/bin/sh
echo 'from the pre-push hook'
git cat-file --batch-all-objects --batch-check='%(objectname)' >"$TEST_TMP/held"
cd "$TEST_TMP"
left=$(cat races)
[ "$left" -gt 0 ] || exit 0
echo $((left - 1)) >races
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
git -C other pull -q --rebase
git -C other commit -q --allow-empty -m "docs: add screenshots for other $left"
git -C other push -q origin HEAD:pr-assets
EOF2
chmod +x "$tmp/hooks/pre-push"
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

config=$(cat "$tmp/mine/.git/config")

echo 3 >"$tmp/races"
upload feat/retried || fail "three lost races were not retried"
[[ $(remote show pr-assets:pr/feat/retried/mine-$hash.png) == mine ]] || fail "screenshot missing after retry"
[[ $(remote log --format=%s pr-assets | grep -c 'for other') == 3 ]] || fail "another thread's commit was lost"
[[ $(remote show pr-assets:pr/old/old.png) == old ]] || fail "an older picture was dropped"
[[ -s $tmp/held ]] || fail "the hook saw no objects"
if grep -q "$old" "$tmp/held"; then fail "an older picture was downloaded"; fi
[[ $(cat "$tmp/mine/.git/config") == "$config" && ! -e $tmp/mine/.git/shallow ]] || fail "the checkout was changed"
[[ -z $(find "$tmp/mine/.git" -maxdepth 1 -name 'pr-assets.*') ]] || fail "the temporary repository was left behind"

before=$(remote rev-parse pr-assets)
upload feat/retried || fail "uploading the same file again failed"
[[ $(remote rev-parse pr-assets) == "$before" ]] || fail "uploading the same file again pushed a commit"
git -C "$tmp/mine" config url."$tmp/origin.git".insteadOf https://github.com/someone/game.git
git -C "$tmp/mine" config remote.origin.url https://github.com/someone/game.git
cp "$tmp/shots/mine.png" "$tmp/shots/bar at night.png"
link=$(cd "$tmp/mine" && sh "$root/tools/pr-assets.sh" --confirm feat/retried "$tmp/shots/mine.png" "$tmp/shots/bar at night.png" 2>"$tmp/out")
at=https://github.com/someone/game/blob/pr-assets/pr/feat/retried
[[ $link == "![mine]($at/mine-$hash.png?raw=true)"$'\n'"![bar at night]($at/bar%20at%20night-$hash.png?raw=true)" ]] || fail "wrong image links: $link"

printf 'next\n' >"$tmp/shots/mine.png"
next=$(git hash-object "$tmp/shots/mine.png" | cut -c1-10)
git -C "$tmp/mine" config remote.origin.url "$tmp/origin.git"
echo 0 >"$tmp/races"
upload feat/retried || fail "uploading other content under the same name failed"
[[ $(remote show "pr-assets:pr/feat/retried/mine-$hash.png") == mine ]] || fail "the picture of an earlier pull request was replaced"
[[ $(remote show "pr-assets:pr/feat/retried/mine-$next.png") == next ]] || fail "the new picture is missing"
grep -q "/mine-$next.png?raw=true)" "$tmp/out" || fail "the new picture has no link of its own"
printf 'mine\n' >"$tmp/shots/mine.png"
cp "$tmp/shots/mine.png" "$tmp/shots/plain"
(cd "$tmp/mine" && sh "$root/tools/pr-assets.sh" --confirm feat/plain "$tmp/shots/plain") >"$tmp/out" 2>&1 || fail "a name without an ending was refused"
[[ $(remote show "pr-assets:pr/feat/plain/plain-$hash") == mine ]] || fail "a name without an ending was stored wrong"

cp "$tmp/shots/mine.png" "$tmp/shots/sheet-painted-of-0123456789ab.jpg"
(cd "$tmp/mine" && sh "$root/tools/pr-assets.sh" --confirm feat/sheet "$tmp/shots/sheet-painted-of-0123456789ab.jpg") >"$tmp/out" 2>&1 || fail "a sheet was refused"
[[ $(remote show "pr-assets:pr/feat/sheet/sheet-painted-$hash.jpg") == mine ]] || fail "a sheet was stored under its mark"
grep -Eq "^!\[sheet-painted-of-0123456789ab\]\(.*/sheet-painted-$hash\.jpg\?raw=true\)$" "$tmp/out" || fail "a sheet's link does not say which change it shows"

echo 4 >"$tmp/races"
if upload feat/beaten; then fail "a push that never succeeds reported success"; fi
grep -q 'giving up' "$tmp/out" || fail "no message after giving up"
if remote cat-file -e pr-assets:pr/feat/beaten/mine-$hash.png 2>/dev/null; then fail "screenshot pushed after giving up"; fi

echo 0 >"$tmp/races"
upload pr/feat/prefixed || fail "a name that starts with pr/ was refused"
[[ $(remote show pr-assets:pr/feat/prefixed/mine-$hash.png) == mine ]] || fail "pr/ was nested twice"

git -C "$tmp/mine" worktree add -q --detach "$tmp/linked"
(cd "$tmp/linked" && sh "$root/tools/pr-assets.sh" --confirm feat/linked "$tmp/shots/mine.png") >"$tmp/out" 2>&1 ||
  fail "upload from a linked worktree failed"
[[ $(remote show pr-assets:pr/feat/linked/mine-$hash.png) == mine ]] || fail "screenshot from a linked worktree missing"
