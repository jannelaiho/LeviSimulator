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
cp "$root/tools/test-record.sh" "$root/tools/gh-list.sh" "$repo/tools/"
printf 'one\ntwo\nthree\n' >"$repo/a.txt"
git -C "$repo" add . && git -C "$repo" commit -q -m initial
git -C "$repo" update-ref refs/remotes/origin/main HEAD
git -C "$repo" checkout -q -b feature
sed -i.bak 's/two/TWO/' "$repo/a.txt" && rm "$repo/a.txt.bak"
git -C "$repo" commit -q -am feature
head=$(git -C "$repo" rev-parse HEAD)

cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
# DOWN: how many of the calls that match DOWN_AT answer 503. LOST: the first post works but its answer is a 503.
case "$*" in
  *${DOWN_AT:-/}*)
    count=$(($(cat "$DOWN_COUNT") + 1))
    if [ "$count" -le "${DOWN:-0}" ]; then
      echo "$count" >"$DOWN_COUNT"; echo '{"message":"down"}'; echo 'gh: Service Unavailable (HTTP 503)' >&2; exit 1
    fi ;;
esac
case "$*" in
  'api repos/{owner}/{repo}') echo '{"full_name":"me/project","owner":{"login":"me"},"parent":{"full_name":"up/project"}}' ;;
  'api repos/up/project/pulls?head=me:feature&state=open --jq .[0].number // empty') [ -z "$NO_PR" ] && echo 5 || true ;;
  'api --paginate --slurp repos/up/project/issues/5/comments?per_page=100')
    jq -n --rawfile body "$POSTED" --arg who "${WHO:-OWNER}" '[[{body:$body,author_association:$who,html_url:"https://example.invalid/c/1"}]]' ;;
  'api repos/up/project/issues/5/comments -f body='*' --jq .html_url')
    while [ "$1" != -f ]; do shift; done
    printf '%s' "${2#body=}" >"$POSTED"
    echo post >>"$POSTS"
    if [ -n "${REFUSE:-}" ]; then echo 'gh: Not Found (HTTP 404)' >&2; exit 1; fi
    if [ -n "${LOST:-}" ] && [ "$(wc -l <"$POSTS")" -eq 1 ]; then
      case "$LOST" in
        kept) ;;
        footer) printf '\n\n---\n_a footer_' >>"$POSTED" ;;
        *) : >"$POSTED" ;;
      esac
      [ "$LOST" != moved ] || git commit -q --allow-empty -m moved
      echo 'gh: HTTP 502' >&2; exit 1
    fi
    echo https://example.invalid/c/1 ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" POSTED="$tmp/posted" POSTS="$tmp/posts" DOWN_COUNT="$tmp/down" GH_RETRY_SECONDS=0 NO_PR=
echo 0 >"$DOWN_COUNT"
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
! grep -q 'Passed on retry' "$POSTED" || { echo 'FAIL a clean run is recorded as passed on retry' >&2; exit 1; }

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

# A short outage is retried at every call; a post whose answer was lost is not posted twice.
head=$(git -C "$repo" rev-parse HEAD)
down() { echo 0 >"$DOWN_COUNT"; : >"$POSTS"; }
posts() { wc -l <"$POSTS" | tr -d ' '; }
for at in 'repos/{owner}/{repo}' 'pulls?head' 'issues/5/comments'; do
  down
  : >"$POSTED"
  [ "$(DOWN=2 DOWN_AT=$at rec post "$head" 'smoke|lift' T0 '' --confirm 2>/dev/null)" = https://example.invalid/c/1 ]
  [ "$(posts)" = 1 ]
done
grep -Fxq -- "- Tested: \`$head\`" "$POSTED"
down
[ "$(DOWN=2 DOWN_AT=comments rec find 'smoke|lift' 2>/dev/null)" = https://example.invalid/c/1 ]
down
: >"$POSTED"
[ "$(LOST=kept rec post "$head" 'smoke|lift' T0 '' --confirm 2>/dev/null)" = https://example.invalid/c/1 ]
[ "$(posts)" = 1 ] || { echo 'FAIL test-record posted a record twice' >&2; exit 1; }
down
: >"$POSTED"
LOST=footer rec post "$head" 'smoke|lift' T0 '' --confirm >/dev/null 2>&1
[ "$(posts)" = 1 ] || { echo 'FAIL a record with a footer was posted twice' >&2; exit 1; }
# The later command does not post again either.
rec post "$head" 'smoke|lift' T0 '' --confirm >/dev/null
[ "$(posts)" = 1 ]
# A clean rerun replaces a record that says "Passed on retry".
rec post "$head" 'smoke|lift' T0 lift --confirm >/dev/null
rec post "$head" 'smoke|lift' T0 '' --confirm >/dev/null
[ "$(posts)" = 3 ]
! grep -Fq 'Passed on retry' "$POSTED" || { echo 'FAIL a clean rerun still says passed on retry' >&2; exit 1; }
down
: >"$POSTED"
LOST=dropped rec post "$head" 'smoke|lift' T0 '' --confirm >/dev/null 2>&1
[ "$(posts)" = 2 ]
grep -Fxq -- "- Tested: \`$head\`" "$POSTED"
# An older record for another commit is not taken for this one.
printf '%s\n' '<!-- test:pr record -->' '- Tested: `other`' >"$POSTED"
down
DOWN=1 DOWN_AT='comments -f' rec post "$head" 'smoke|lift' T0 '' --confirm >/dev/null 2>&1
[ "$(posts)" = 1 ]
# A long outage ends with a command that really posts the record later; an unreadable list is not "no record".
down
DOWN=99 DOWN_AT='comments' fails 'GitHub was down: could not post the record on pull request 5 (gh: Service Unavailable (HTTP 503))' post "$head" 'smoke|lift' T0 "it's flaky" --confirm
down
later=$( (DOWN=99 DOWN_AT='comments' rec post "$head" 'smoke|lift' T0 "it's flaky" --confirm 2>&1 || true) | sed -n 's/.*post its record later with: //p')
: >"$POSTED"
(cd "$repo" && sh -c "$later" >/dev/null)
grep -Fxq -- '- Selection: `smoke|lift`' "$POSTED"
grep -Fxq -- "- Passed on retry: it's flaky" "$POSTED"
down
DOWN=99 DOWN_AT=comments fails 'cannot read the records' find smoke
down
DOWN=99 DOWN_AT=comments fails 'cannot read the records' selection-of "$head"
# A refusal is not retried, and neither is a run whose commit is no longer HEAD.
down
REFUSE=1 fails 'could not post the record on pull request 5 (gh: Not Found (HTTP 404))' post "$head" smoke T0 '' --confirm
[ "$(posts)" = 1 ]
down
: >"$POSTED"
LOST=moved fails 'HEAD moved during the run' post "$head" smoke T0 '' --confirm
[ "$(posts)" = 1 ]
git -C "$repo" reset -q --hard "$head"

echo dirty >>"$repo/a.txt"
fails 'uncommitted or untracked' patch
git -C "$repo" checkout -q a.txt
touch "$repo/new.txt"
fails 'uncommitted or untracked' post "$(git -C "$repo" rev-parse HEAD)" smoke 'T0 full' '' --confirm
rm "$repo/new.txt"
NO_PR=1 fails 'has no open pull request' find smoke
git -C "$repo" checkout -q --detach
fails 'HEAD is detached' find smoke

printf '%s\n' 'PASS test-record keys the test:pr record by stable patch id and selection, counts only the newest, survives a clean rebase, sees whitespace, refuses dirty trees and rides out an outage without posting twice'
