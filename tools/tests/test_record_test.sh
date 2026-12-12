#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin" "$tmp/repo"
repo=$tmp/repo
git -C "$repo" init -q -b main
git -C "$repo" config user.name Tester
git -C "$repo" config user.email test@example.invalid
mkdir "$repo/tools"
cp "$root/tools/test-record.sh" "$repo/tools/"
printf 'one\ntwo\nthree\n' >"$repo/a.txt"
git -C "$repo" add . && git -C "$repo" commit -q -m initial
git -C "$repo" update-ref refs/remotes/origin/main HEAD
git -C "$repo" checkout -q -b feature
sed -i.bak 's/two/TWO/' "$repo/a.txt" && rm "$repo/a.txt.bak"
git -C "$repo" commit -q -am feature
head=$(git -C "$repo" rev-parse HEAD)

cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in
  'api repos/{owner}/{repo}') echo '{"full_name":"me/project","owner":{"login":"me"},"parent":{"full_name":"up/project"}}' ;;
  'api repos/up/project/pulls?head=me:feature&state=open --jq .[0].number // empty') [ -z "$NO_PR" ] && echo 5 || true ;;
  'api --paginate --slurp repos/up/project/issues/5/comments?per_page=100')
    jq -n --rawfile body "$POSTED" --arg who "${WHO:-OWNER}" '[[{body:$body,author_association:$who,html_url:"https://example.invalid/c/1"}]]' ;;
  'api repos/up/project/issues/5/comments -f body='*' --jq .html_url')
    body=${*#api repos/up/project/issues/5/comments -f body=}
    printf '%s' "${body% --jq .html_url}" >"$POSTED"
    echo https://example.invalid/c/1 ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" POSTED="$tmp/posted" NO_PR=
: >"$POSTED"
rec() { (cd "$repo" && sh tools/test-record.sh "$@"); }
fails() {
  local expected=$1 output
  shift
  if output=$(rec "$@" 2>&1); then printf 'FAIL test-record %s: expected a failure\n' "$*" >&2; exit 1; fi
  grep -Fq -- "$expected" <<<"$output" || { printf 'FAIL test-record %s: %s\n' "$*" "$output" >&2; exit 1; }
}

patch=$(rec patch)
[[ $patch =~ ^[0-9a-f]{40}$ ]]
[ "$patch" = "$(git -C "$repo" diff --binary main HEAD | git patch-id --verbatim | cut -d' ' -f1)" ]
[ "$(rec find smoke || echo none)" = none ]

fails 'requires --confirm' post "$head" smoke 'T0 full' '' --nope
fails 'HEAD moved' post 0123456789abcdef0123456789abcdef01234567 smoke 'T0 full' '' --confirm
[ "$(rec post "$head" 'smoke|lift' 'T0 full' '' --confirm)" = https://example.invalid/c/1 ]
grep -Fxq '<!-- test:pr record -->' "$POSTED"
grep -Fxq -- "- Tested: \`$head\`" "$POSTED"
grep -Fxq -- "- Patch: \`$patch\`" "$POSTED"
grep -Fxq -- '- Selection: `smoke|lift`' "$POSTED"
! grep -q 'Passed on retry' "$POSTED"

[ "$(rec find 'smoke|lift')" = https://example.invalid/c/1 ]
[ "$(rec find smoke || echo none)" = none ]
[ "$(WHO=NONE rec find 'smoke|lift' || echo none)" = none ]

# A rebase onto a main that changed other lines keeps the patch id, so the record still matches.
git -C "$repo" checkout -q main
printf 'zero\n' >"$repo/b.txt" && git -C "$repo" add b.txt && git -C "$repo" commit -q -m main
git -C "$repo" update-ref refs/remotes/origin/main HEAD
git -C "$repo" checkout -q feature && git -C "$repo" rebase -q main
[ "$(rec patch)" = "$patch" ]
[ "$(rec find 'smoke|lift')" = https://example.invalid/c/1 ]
# A change to the patch does not.
printf 'four\n' >>"$repo/a.txt" && git -C "$repo" commit -q -am more
[ "$(rec find 'smoke|lift' || echo none)" = none ]

rec post "$(git -C "$repo" rev-parse HEAD)" NONE 'T0 no-game' 'drive-lift' --confirm >/dev/null
grep -Fxq -- '- Passed on retry: drive-lift' "$POSTED"
more=$(git -C "$repo" rev-parse HEAD)
[ "$(rec find NONE)" = https://example.invalid/c/1 ]
[ "$(rec selection-of "$more")" = NONE ]
# Only the newest record counts: going back to an earlier patch whose record was superseded does not skip.
git -C "$repo" reset -q --hard HEAD~1
[ "$(rec find 'smoke|lift' || echo none)" = none ]
[ "$(rec selection-of HEAD || echo none)" = none ]
git -C "$repo" reset -q --hard "$more"
# Whitespace can change what code does, so it changes the patch id.
sed -i.bak 's/four/fo ur/' "$repo/a.txt" && rm "$repo/a.txt.bak"
git -C "$repo" commit -q -am spacing
[ "$(rec find NONE || echo none)" = none ]
[ "$(rec selection-of "$more")" = NONE ]

echo dirty >>"$repo/a.txt"
fails 'uncommitted or untracked' patch
git -C "$repo" checkout -q a.txt
touch "$repo/new.txt"
fails 'uncommitted or untracked' post "$(git -C "$repo" rev-parse HEAD)" smoke 'T0 full' '' --confirm
rm "$repo/new.txt"
NO_PR=1 fails 'has no open pull request' find smoke
git -C "$repo" checkout -q --detach
fails 'HEAD is detached' find smoke

printf '%s\n' 'PASS test-record keys the test:pr record by stable patch id and selection, counts only the newest, survives a clean rebase, sees whitespace and refuses dirty trees'
