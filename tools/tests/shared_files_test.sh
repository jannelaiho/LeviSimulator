#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/hub/up"
hub=$tmp/hub/up/project.git
git init -q --bare "$hub"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Tester
git config user.email test@example.invalid
echo '/list.ts merge=union' >.gitattributes
for f in one.ts two.ts list.ts notes.md 'sp ace.ts' a.ts b.ts c.ts d.ts; do echo base >"$f"; done
git add -A && git commit -q -m base
base=$(git rev-parse HEAD)
git push -q "$hub" HEAD:refs/heads/main

change() {
  git checkout -q --detach "$base"
  for f in "${@:2}"; do echo "$1" >>"$f"; done
  git commit -q -am "$1"
}
pull() {
  change "pull $@"
  git -c push.negotiate=false push -q -f "$hub" "HEAD:refs/pull/$1/head"
}
pull 1 one.ts 'sp ace.ts' notes.md
pull 2 list.ts notes.md
pull 3 one.ts
pull 4 one.ts two.ts a.ts b.ts c.ts d.ts
change mine one.ts two.ts list.ts notes.md 'sp ace.ts' a.ts b.ts c.ts d.ts
git checkout -q -b mine

cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
[ -z "${DOWN:-}" ] || { echo 'gh: Service Unavailable (HTTP 503)' >&2; exit 1; }
[ "$*" = 'api --paginate --slurp repos/up/project/pulls?state=open&base=main&per_page=100' ] || { echo "unexpected gh command: $*" >&2; exit 1; }
jq -n '[[{number: 9, title: "mine", head: {ref: "mine", repo: {full_name: "up/project"}}}],
  [(1, 2, 4) | {number: ., title: "fix: \(.)", head: {ref: "branch-\(.)", repo: {full_name: (env.OTHER_REPO // "up/project")}}}],
  [{number: 3, title: "from a fork", head: {ref: "branch-3", repo: {full_name: "stranger/project"}}}]]'
MOCK
chmod +x "$tmp/bin/gh"
REAL_GIT=$(command -v git)
export REAL_GIT PATH="$tmp/bin:$PATH" GH_RETRY_SECONDS=0
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$tmp/hub/.insteadOf" GIT_CONFIG_VALUE_0=https://github.com/

"$root/tools/shared-files.sh" --repo up/project >"$tmp/output"
diff "$tmp/output" - <<'EXPECTED'
pull request 1 (fix: 1) also changes: one.ts, sp ace.ts
pull request 4 (fix: 4) also changes: a.ts, b.ts, c.ts, d.ts, one.ts and 1 more
EXPECTED
[ -z "$(git for-each-ref refs/shared-files)" ]
OTHER_REPO=Up/Project "$root/tools/shared-files.sh" --repo up/project | diff "$tmp/output" -
git -C "$hub" update-ref -d refs/pull/2/head
"$root/tools/shared-files.sh" --repo up/project 2>"$tmp/err" | diff "$tmp/output" -
grep -Fq 'no head for pull request 2, so it is left out' "$tmp/err"
cat >"$tmp/bin/git" <<'MOCK'
#!/bin/sh
[ "$1" != ls-remote ] || [ -z "${LIST_FAILS:-}" ] || { echo "fatal: unable to access: The requested URL returned error: $LIST_FAILS" >&2; exit 128; }
exec "$REAL_GIT" "$@"
MOCK
chmod +x "$tmp/bin/git"
for case in '503 75' '403 1'; do
  status=0
  LIST_FAILS=${case% *} "$root/tools/shared-files.sh" --repo up/project >/dev/null 2>"$tmp/err" || status=$?
  [ "$status" = "${case#* }" ] && ! grep -Fq 'left out' "$tmp/err" || { cat "$tmp/err" >&2; echo "FAIL a list that fails with $case gave $status" >&2; exit 1; }
done
mkdir game
(cd game && "$root/tools/shared-files.sh" --repo up/project) | diff "$tmp/output" -
git checkout -q -B mine "$base"
echo word >>notes.md && git commit -q -am notes
[ -z "$("$root/tools/shared-files.sh" --repo up/project)" ]
! DOWN=1 "$root/tools/shared-files.sh" --repo up/project 2>"$tmp/err" || { echo 'FAIL shared-files passed while GitHub was down' >&2; exit 1; }
grep -Fq 'GitHub was down' "$tmp/err"

echo 'PASS shared-files names the open pull requests of the repository that change the same source files'
