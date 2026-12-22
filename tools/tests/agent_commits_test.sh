#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_GLOBAL="$tmp/global"
git config --file "$GIT_CONFIG_GLOBAL" user.name Claude
git config --file "$GIT_CONFIG_GLOBAL" user.email noreply@anthropic.com
git init -q -b main "$tmp/work"
cd "$tmp/work"
git config user.name 'Pat Person'
git config user.email pat@example.invalid

die() { echo "FAIL $*" >&2; exit 1; }
tool() {
  local expected=$1 status=0
  shift
  sh "$root/tools/agent-commits.sh" "$@" >"$tmp/out" 2>&1 || status=$?
  [[ $status -eq $expected ]] || { cat "$tmp/out" >&2; die "agent-commits $*: expected exit $expected, got $status"; }
}
as() { GIT_AUTHOR_EMAIL=$1 GIT_COMMITTER_EMAIL=$2 git commit -q --allow-empty -m "$3"; }

printf '1\n2\n3\n' >clash.txt && printf 'call(old)\n' >caller.txt && git add . && git commit -qm base
git checkout -qb feature
git commit -q --allow-empty -m 'feat: clean' -m 'Prose about a Claude-Session: trailer, and one co-authored-by: nobody.'
tool 0 check main
[[ ! -s "$tmp/out" ]] || die 'a clean branch was reported'

signed=$(git cat-file commit HEAD | awk '/^$/ && !done { print "gpgsig fake"; done = 1 } { print }' | git hash-object -t commit -w --stdin --literally)
git reset -q --hard "$signed"

agent_ids='noreply@anthropic.com claude@anthropic.com 209825114+claude[bot]@users.noreply.github.com 198982749+Copilot@users.noreply.github.com'
for id in $agent_ids; do
  as "$id" pat@example.invalid "feat: author $id"
  tool 1 check HEAD~1
  as pat@example.invalid "$id" "feat: committer $id"
  tool 1 check HEAD~1
done
as mate@example.invalid mate@example.invalid 'feat: by a mate'
tool 0 check HEAD~1

for line in 'Co-Authored-By: Claude <noreply@anthropic.com>' 'Claude-Session: https://example.invalid/s' 'Generated with a tool'; do
  git commit -q --allow-empty -m 'feat: trailer' -m 'Kept line.' -m "$line"
  tool 1 check HEAD~1
done

# A merge of main with a resolved conflict and a hand edit no merge would make again.
printf '1\nbranch\n3\n' >clash.txt && git commit -qam 'feat: clash'
git checkout -q main && printf '1\nmain\n3\n' >clash.txt && git commit -qam 'fix: clash'
main=$(git rev-parse HEAD)
git checkout -q feature
git merge -q main >/dev/null 2>&1 && die 'the merge was meant to conflict'
printf '1\nboth\n3\n' >clash.txt && printf 'call(new)\n' >caller.txt && git add . && git commit -qm 'merge main'
tree=$(git rev-parse 'HEAD^{tree}')
count=$(git rev-list --count HEAD)

git config user.email noreply@anthropic.com
before=$(git rev-parse HEAD)
tool 2 fix main
[[ $(git rev-parse HEAD) = "$before" ]] || die 'a checkout that commits as an agent was rewritten'
git config user.email pat@example.invalid

tool 0 fix main~1
grep -Fq "git reset --hard $before" "$tmp/out" || die 'fix does not say how to undo it'
tool 0 check main
git merge-base --is-ancestor "$signed" HEAD || die 'fix rewrote a clean signed commit older than the first bad one'
[[ $(git rev-parse 'HEAD^{tree}') = "$tree" && $(cat caller.txt) = 'call(new)' && -z $(git status --porcelain) ]] || die 'fix changed files'
[[ $(git rev-parse HEAD^2) = "$main" && $(git rev-list --count HEAD) = "$count" ]] || die 'fix changed the shape of the history'
[[ $(git log --format=%ae main..HEAD | sort -u | tr '\n' ' ') = 'mate@example.invalid pat@example.invalid ' ]] || die 'fix changed the wrong authors'
[[ $(git log --format=%ce --grep='by a mate') = mate@example.invalid ]] || die 'fix changed another committer'
[[ $(git log -1 --format=%B --grep='feat: trailer') = $'feat: trailer\n\nKept line.' ]] || die 'fix changed more than the trailer'

# A subject is left for a person to reword.
git commit -q --allow-empty -m 'feat: trees generated with noise'
tool 1 fix main
grep -Fq 'reword the subject' "$tmp/out" || die 'the subject was not reported'
[[ $(git log -1 --format=%s) = 'feat: trees generated with noise' ]] || die 'fix edited a subject'

# A message in another encoding keeps all its lines.
printf 'feat: latin\n\none\ncaf\351\nClaude-Session: x\nthree\n' >"$tmp/latin"
git reset -q --hard HEAD~1
clean=$(git rev-parse HEAD)
git -c i18n.commitEncoding=ISO-8859-1 commit -q --allow-empty -F "$tmp/latin"
LC_ALL=C.UTF-8 tool 0 fix HEAD~1
[[ $(git cat-file commit HEAD | LC_ALL=C sed '1,/^$/d' | LC_ALL=C grep -Ec '^(feat: latin|one|caf.+|three)$') = 4 ]] || die 'fix lost a line in another encoding'
git reset -q --hard "$clean" && git commit -q --allow-empty -m 'feat: placeholder'

# In a shallow clone main's old commits look like the branch's own; fix fetches the rest and leaves them alone.
git reset -q --hard HEAD~1
git commit -q --allow-empty -m 'feat: agent' -m 'Claude-Session: x'
git clone -q --depth 2 "file://$tmp/work" "$tmp/shallow" 2>/dev/null
cd "$tmp/shallow"
git config user.name 'Pat Person' && git config user.email pat@example.invalid
git fetch -q --depth 1 origin "+refs/heads/main:refs/remotes/origin/main"
tool 0 fix origin/main
[[ $(git rev-parse HEAD^^2) = "$main" ]] || die 'fix rewrote main in a shallow clone'

# A cut above the bad commit hides it; check and fix fetch the history rather than report a clean branch.
cd "$tmp/work" && git commit -q --allow-empty -m 'feat: clean on top' && git commit -q --allow-empty -m 'feat: clean on top again'
for command in check fix; do
  git clone -q --depth 1 "file://$tmp/work" "$tmp/$command" 2>/dev/null
  cd "$tmp/$command"
  git config user.name 'Pat Person' && git config user.email pat@example.invalid
  git fetch -q --depth 1 origin "+refs/heads/main:refs/remotes/origin/main"
  if [[ $command = check ]]; then tool 1 check origin/main; else tool 0 fix origin/main; fi
done
tool 0 check origin/main

# A full clone whose base was fetched shallow: the base no longer excludes old main commits, which must stay as they are.
cd "$tmp/work"
git checkout -q main && git commit -q --allow-empty -m 'fix: old main' -m 'Co-authored-by: a <a@example.invalid>'
git commit -q --allow-empty -m 'fix: newer main' && fork=$(git rev-parse HEAD)
git checkout -q -b stacked && git commit -q --allow-empty -m 'feat: agent' -m 'Claude-Session: x'
git checkout -q main && git commit -q --allow-empty -m 'fix: main moved'
git clone -q -b stacked "file://$tmp/work" "$tmp/moved" 2>/dev/null
cd "$tmp/moved"
git config user.name 'Pat Person' && git config user.email pat@example.invalid
git fetch -q --depth 1 origin "+refs/heads/main:refs/remotes/origin/main"
[[ $(git rev-parse --is-shallow-repository) = true ]]
tool 0 fix origin/main
[[ $(git rev-parse HEAD^) = "$fork" ]] || die 'fix rewrote old main commits after a shallow fetch of the base'

# A clone that stays shallow, and a grep that breaks, stop the run instead of passing.
git clone -q --depth 1 "file://$tmp/work" "$tmp/source" 2>/dev/null
git clone -q "file://$tmp/source" "$tmp/still" 2>/dev/null
cd "$tmp/still"
tool 2 check HEAD
grep -Fq 'shallow clone' "$tmp/out"
cd "$tmp/work" && git checkout -q stacked
before=$(git rev-parse HEAD)
mkdir "$tmp/bin" && real_grep=$(command -v grep)
printf '#!/bin/sh\n[ "$1" != -Eiv ] || exit 2\nexec "%s" "$@"\n' "$real_grep" >"$tmp/bin/grep" && chmod +x "$tmp/bin/grep"
PATH="$tmp/bin:$PATH" tool 2 fix main
[[ $(git rev-parse HEAD) = "$before" ]] || die 'a failed rewrite moved the branch'
tool 2 check no-such-base
printf '%s\n' 'PASS agent-commits finds commits that credit an agent and cleans them without touching files, merges or other authors'
