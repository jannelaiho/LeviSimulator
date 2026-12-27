#!/usr/bin/env bash
set -euo pipefail

# tools/pr.sh with its stages stubbed: when it posts, skips or withholds the test:pr record, and what it prints.
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/repo/tools" "$tmp/repo/game/tests/e2e"
repo=$tmp/repo
git -C "$repo" init -q -b main
git -C "$repo" config user.name Tester
git -C "$repo" config user.email test@example.invalid
cp "$root/tools/pr.sh" "$root/tools/test-record.sh" "$root/tools/gh-list.sh" "$root/tools/t0-gate.sh" "$repo/tools/"
printf '#!/bin/sh\nexit 0\n' >"$repo/tools/ensure-game-deps.sh"
printf '#!/bin/sh\nexit 0\n' >"$repo/tools/sync-main.sh"
printf '#!/bin/sh\n[ -z "${ORDER_RC:-}" ] || echo "merge-order: pull request 9 goes first"\nexit "${ORDER_RC:-0}"\n' >"$repo/tools/merge-order.sh"
printf '#!/bin/sh\necho "check $*${CHECK_PART:+ part}" >>"$STAGES"\n[ "$1" = --tests-only ] && echo "unit: 3 passed"\nexit "${CHECK_RC:-0}"\n' >"$repo/tools/check.sh"
cat >"$repo/tools/run-e2e.sh" <<'EOF'
#!/bin/sh
echo "e2e $*" >>"$STAGES"
echo "lots of browser output"
[ -z "${SKIPPED:-}" ] || printf '%s\n' "$SKIPPED"
if [ "${E2E_RC:-0}" = 0 ]; then echo "SUITE OK: tests: 2 passed, 0 failed, 0 skipped${FLAKY:+; flaky: $FLAKY}"
else echo "SUITE FAILED: tests: 1 passed, 1 failed, 0 skipped; failed checks: lift-ride; crashed: none; no verdict: none"; fi
exit "${E2E_RC:-0}"
EOF
printf '#!/bin/sh\necho "${SELECTION:-smoke}"\n' >"$repo/game/tests/e2e/affected.sh"
printf 'console.log("art " + process.argv.slice(2).join(" "));\nprocess.exit(Number(process.env.ART_RC ?? 0));\n' >"$repo/game/tests/e2e/art-shaders.mjs"
printf 'const [since, base, , file] = process.argv.slice(2);\nconsole.log("weight", since, base);\nif (process.env.NOT_MINE) process.getBuiltinModule("node:fs").writeFileSync(file, process.env.NOT_MINE);\nprocess.exit(Number(process.env.WEIGHT_RC ?? 0));\n' >"$repo/game/tests/e2e/weight.mjs"
printf 'process.getBuiltinModule("node:fs").appendFileSync(process.env.STAGES, "start\\n");\nif (process.env.FIRST_TRY) console.log("start-check: first try: " + process.env.FIRST_TRY);\nprocess.exit(Number(process.env.START_RC ?? 0));\n' >"$repo/game/tests/e2e/start-check.mjs"
printf 'console.error("(node:1) Warning: noise");\nif (process.env.TOOLS_NOTE) console.log(process.env.TOOLS_NOTE);\nprocess.exit(Number(process.env.TOOLS_RC ?? 0));\n' >"$repo/tools/build-tools-ready.mjs"
printf 'one\n' >"$repo/game/a.ts"
chmod +x "$repo/tools/"*.sh "$repo/game/tests/e2e/affected.sh"
git -C "$repo" add . && git -C "$repo" commit -q -m initial
git -C "$repo" update-ref refs/remotes/origin/main HEAD
git -C "$repo" checkout -q -b feature
printf 'two\n' >>"$repo/game/a.ts" && git -C "$repo" commit -q -am feature

cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in
  'api repos/{owner}/{repo}') echo '{"full_name":"up/project","owner":{"login":"up"}}' ;;
  'api repos/up/project/pulls?head=up:feature&state=open --jq .[0].number // empty') echo 5 ;;
  'api repos/up/project/pulls/5') [ -z "${NO_PULL:-}" ] || { echo 'gh: Not Found (HTTP 404)' >&2; exit 1; }; jq -n --arg body "${BODY-Closes #3}" '{body: $body, user: {login: "me"}}' ;;
  'api --paginate --slurp repos/up/project/issues/5/comments?per_page=100')
    [ -z "${NO_LIST:-}" ] || { echo 'gh: Service Unavailable (HTTP 503)' >&2; exit 1; }
    jq -n --rawfile body "$POSTED" '[[{body:$body,author_association:"OWNER",html_url:"https://example.invalid/c/1"}]]' ;;
  'api repos/up/project/issues/5/comments -f body='*' --jq .html_url')
    [ -z "${DOWN:-}" ] || { echo 'gh: Service Unavailable (HTTP 503)' >&2; exit 1; }
    while [ "$1" != -f ]; do shift; done
    printf '%s' "${2#body=}" >"$POSTED"
    echo posted >>"$STAGES"
    echo https://example.invalid/c/1 ;;
  'api repos/{owner}/{repo}/commits/'*'/check-runs?filter=all&per_page=100')
    echo read >>"$T0_READS"
    now=$(printf '%s\n' ${CI_T0:-none} | sed -n "$(wc -l <"$T0_READS" | tr -d ' ')p")
    [ -n "$now" ] || now=$(printf '%s\n' ${CI_T0:-none} | tail -n 1)
    [ "$now" != down ] || { echo 'gh: Service Unavailable (HTTP 503)' >&2; exit 1; }
    jq -n --arg c "$now" '{check_runs: (if $c == "none" then [] else [{id: 1, name: "T0", status: (if $c == "in_progress" or $c == "queued" then $c else "completed" end),
      conclusion: $c, app: {slug: "github-actions"}, html_url: "https://example.invalid/t0"}] end)}' ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
printf '#!/bin/sh\necho "npx $*" >>"$STAGES"\nexit "${BUILD_RC:-0}"\n' >"$tmp/bin/npx"
chmod +x "$tmp/bin/gh" "$tmp/bin/npx"
export PATH="$tmp/bin:$PATH" POSTED="$tmp/posted" STAGES="$tmp/stages" T0_READS="$tmp/t0-reads" T0_POLL_SECONDS=0 T0_WAITS=3 GH_RETRY_SECONDS=0
: >"$POSTED"

run() {
  local expected=$1 message=$2 status=0
  shift 2
  : >"$STAGES"
  : >"$T0_READS"
  (cd "$repo/game" && sh ../tools/pr.sh "$@") >"$tmp/out" 2>&1 || status=$?
  if [[ $status -ne $expected ]] || ! grep -Fq -- "$message" "$tmp/out"; then
    cat "$tmp/out" >&2
    printf 'FAIL pr.sh %s: expected %s with "%s", got %s\n' "$*" "$expected" "$message" "$status" >&2
    exit 1
  fi
}
posted() { grep -qx posted "$STAGES"; }
unposted() { ! posted || { cat "$tmp/out" >&2; echo 'FAIL a record was posted' >&2; exit 1; }; }
no_browser_tests() { ! grep '^e2e' "$STAGES" >&2 || { echo 'FAIL the browser tests ran' >&2; exit 1; }; }

BODY='No issue' run 2 'test:pr: no test was run: the description of pull request 5 links no issue'
[ ! -s "$STAGES" ]
NO_PULL=1 waited() {
  local rc=0
  (cd "$repo/game" && sh ../tools/pr.sh --wait 1) >"$tmp/waited" 2>&1 || rc=$?
  [ "$rc" = "$1" ] && grep -Fq "ended with exit $1" "$tmp/waited" || { echo "FAIL --wait gave exit $rc, not $1" >&2; cat "$tmp/waited" >&2; exit 1; }
}
CHECK_RC=1 run 1 'test:pr: T0 FAILED'
BODY='No issue' CHECK_RC=1 run 1 'test:pr: T0 FAILED' --no-record
ORDER_RC=3 run 3 'merge-order: pull request 9 goes first'
[ ! -s "$STAGES" ]
grep -Fq -- '--ignore-order runs now' "$tmp/out"
ORDER_RC=3 SELECTION=NONE CHECK_RC=1 run 1 'test:pr: T0 FAILED'
ORDER_RC=3 CHECK_RC=1 run 1 'test:pr: T0 FAILED' --ignore-order
ORDER_RC=75 CHECK_RC=1 run 1 'could not tell whether another pull request goes first, so running anyway: merge-order: pull request 9'
grep -Fq 'test:pr: T0 FAILED' "$tmp/out"
CHECK_RC=1 run 1 'test:pr: T0 FAILED'
unposted
grep -Fq "record: not posted (the run did not pass)" "$tmp/out" || { cat "$tmp/out" >&2; exit 1; }
ART_RC=1 run 1 'test:pr: art style shaders FAILED'
unposted
no_browser_tests
grep -Fxq 'art --since origin/main' "$tmp/out"
WEIGHT_RC=1 run 1 'test:pr: weight of the game FAILED'
unposted
no_browser_tests
grep -Fxq 'weight --since origin/main' "$tmp/out"
over='OVER A WEIGHT LIMIT (not failed; see docs/agent-testing.md): '
! grep -Fq "$over" "$tmp/out" || { echo 'FAIL a run within the limits says OVER A WEIGHT LIMIT' >&2; exit 1; }
NOT_MINE=$'phone: 208 MB\nbar: 30 draws\n' run 0 "${over}phone: 208 MB | bar: 30 draws" --no-record --log "$tmp/full.log"
NOT_MINE=$'phone: 208 MB\n' WEIGHT_RC=1 run 1 "${over}phone: 208 MB"
E2E_RC=1 run 1 'test:pr: E2E tests FAILED'
unposted
waited 1
grep -Fq 'E2E (smoke): FAILED: tests: 1 passed, 1 failed' "$tmp/out"
[ ! -s "$POSTED" ]

run 0 'test:pr: PASSED (T0 full, E2E: smoke)' --log "$tmp/full.log"
posted
grep -Fq 'record: posted https://example.invalid/c/1' "$tmp/out"
grep -Fq "full log: $tmp/full.log" "$tmp/out"
! grep -q 'lots of browser output' "$tmp/out" || { echo 'FAIL the browser output is in the summary' >&2; exit 1; }
grep -q 'lots of browser output' "$tmp/full.log"
grep -Fq 'test:pr: PASSED' "$tmp/full.log"
waited 0
grep -Fq 'test:pr: PASSED' "$tmp/waited"
grep -Fxq -- "- Tested: \`$(git -C "$repo" rev-parse HEAD)\`" "$POSTED"

run 0 'PASSED earlier on this patch with the same selection (https://example.invalid/c/1); skipped'
no_browser_tests
SELECTION='smoke|lift' run 0 'test:pr: PASSED (T0 full, E2E: smoke|lift)'
posted
run 0 'test:pr: PASSED (T0 full, E2E: smoke)' --force
posted
run 0 'record: not posted (--no-record)' --no-record --force
unposted

# What the browser tests skipped is in the summary and in the record, and a run that skips nothing replaces that record.
! grep -q 'NOT TESTED' "$tmp/out" || { echo 'FAIL a run without skips says NOT TESTED' >&2; exit 1; }
SKIPPED=$(printf 'skipped: voice: no relay\nskipped part: touch: no deer\nskipped part: touch: no deer') run 0 'NOT TESTED (skipped): voice: no relay | touch: no deer' --force
posted
grep -Fxq -- '- Not tested: voice: no relay | touch: no deer' "$POSTED"
! grep -q 'Passed on retry' "$POSTED" || { echo 'FAIL a skip is recorded as passed on retry' >&2; exit 1; }
run 0 'PASSED earlier on this patch with the same selection (https://example.invalid/c/1); skipped'
grep -Fxq 'test:pr: NOT TESTED in that run: voice: no relay | touch: no deer' "$tmp/out"
cp "$POSTED" "$tmp/skipped-record"
run 0 'test:pr: PASSED (T0 full, E2E: smoke)' --force
posted
! grep -q 'Not tested' "$POSTED" || { echo 'FAIL a run without skips keeps the old "Not tested" line' >&2; exit 1; }

# A blocking-review fix: test:fix posts on top of the full run's record, and only then.
reviewed=$(git -C "$repo" rev-parse HEAD)
cp "$POSTED" "$tmp/reviewed-record"
printf 'three\n' >>"$repo/game/a.ts" && git -C "$repo" commit -q -am fix
FLAKY=lift-ride SELECTION=lift run 0 'test:pr: PASSED' --fix "$reviewed"
posted
grep -Fxq -- "- Selection: \`smoke, then fix since $(git -C "$repo" rev-parse --short "$reviewed"): lift\`" "$POSTED"
grep -Fxq -- '- Passed on retry: lift-ride' "$POSTED"
! grep -q '^test:pr: PASSED ON RETRY' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL the summary says PASSED ON RETRY' >&2; exit 1; }
cp "$tmp/skipped-record" "$POSTED"
SKIPPED='skipped: ghost: no deer' SELECTION=lift run 0 'test:pr: PASSED' --fix "$reviewed"
grep -Fxq -- "- Selection: \`smoke, then fix since $(git -C "$repo" rev-parse --short "$reviewed"): lift\`" "$POSTED"
grep -Fxq -- '- Not tested: ghost: no deer | before the fix: voice: no relay | touch: no deer' "$POSTED"
SELECTION=lift run 0 "the newest test:pr record is not for $reviewed's patch" --fix "$reviewed"
unposted
# An amend that changes the reviewed patch is not a delta on top of it, even with the reviewed patch's record newest.
git -C "$repo" reset -q --hard "$reviewed"
cp "$tmp/reviewed-record" "$POSTED"
printf 'amended\n' >>"$repo/game/a.ts"
git -C "$repo" commit -q --amend -am amended
SELECTION=lift run 2 "$reviewed is not in HEAD's history and no commit on this branch has its patch" --fix "$reviewed"
unposted
# A rebase onto a moved main keeps the patch: the rebased twin stands in for the reviewed commit.
git -C "$repo" reset -q --hard "$reviewed"
git -C "$repo" checkout -q main
printf 'other\n' >"$repo/game/b.ts" && git -C "$repo" add game/b.ts && git -C "$repo" commit -q -m other
git -C "$repo" update-ref refs/remotes/origin/main HEAD
git -C "$repo" checkout -q feature
git -C "$repo" rebase -q main
twin=$(git -C "$repo" rev-parse HEAD)
[ "$twin" != "$reviewed" ]
printf 'four\n' >>"$repo/game/a.ts" && git -C "$repo" commit -q -am fix2
cp "$tmp/reviewed-record" "$POSTED"
SELECTION=lift run 0 "was rebased; following its twin $twin" --fix "$reviewed"
posted

touch "$repo/stray.txt"
run 0 'record: not posted: the work tree has uncommitted or untracked files' --force
unposted
rm "$repo/stray.txt"
run 2 'is inside the work tree and not ignored' --log inside.log
[ ! -e "$repo/game/inside.log" ]

# An outage at the post keeps the run: the summary gives the command that posts the record later, and it works as printed.
git -C "$repo" clean -fdq && git -C "$repo" checkout -q .
: >"$POSTED"
DOWN=1 SELECTION='smoke|lift' run 0 'record: not posted: GitHub was down: could not post the record on pull request 5' --force
unposted
later=$(sed -n 's/.*do not repeat it, post its record later with: //p' "$tmp/out")
(cd "$repo/game" && sh -c "$later" >/dev/null)
grep -Fxq -- '- Selection: `smoke|lift`' "$POSTED"

# Records that cannot be read stop the run before its tests, not after them.
NO_LIST=1 run 2 'run the same command again in a few minutes'
grep -Fq 'no test was run: GitHub was down' "$tmp/out"
[ ! -s "$STAGES" ]
NO_LIST=1 run 2 'run the same command again in a few minutes' --fix HEAD
[ ! -s "$STAGES" ]

printf '%s\n' 'PASS test:pr posts its record only after a clean passing run, skips a recorded patch, chains test:fix and summarises with --log'

# The T0 check on GitHub: a newest run that passed skips T0 here; anything else, a dirty tree or --force runs it.
CI_T0=failure run 0 'T0 runs here (the newest T0 check on GitHub for this commit is: failure)' --no-record
CI_T0=success run 0 'test:pr: PASSED (T0 (CI), E2E: smoke)' --no-record
grep -Fq 'T0 skipped: the T0 check on GitHub passed' "$tmp/out"
CI_T0=success run 0 'T0 runs here (--force)' --no-record --force

# While GitHub still runs T0, the browser tests go first and nothing of T0 runs here; only a pass there posts a record.
no_checks_here() { ! grep '^check' "$STAGES" >&2 || { echo 'FAIL T0 ran here as well' >&2; exit 1; }; }
: >"$POSTED"
CI_T0='in_progress in_progress success' run 0 'test:pr: PASSED (T0 (CI), E2E: smoke)'
no_checks_here
posted
[ "$(paste -s -d' ' - <"$STAGES")" = 'e2e --affected posted' ]
: >"$POSTED"
CI_T0='in_progress failure' run 1 'T0 (CI): FAILED on GitHub: https://example.invalid/t0'
no_checks_here
unposted
CI_T0='in_progress' E2E_RC=1 run 1 'E2E tests FAILED'
unposted
for silent in in_progress 'in_progress cancelled' 'in_progress down' 'in_progress none'; do
  : >"$POSTED"
  CI_T0=$silent run 0 'T0 runs here'
  [ "$(paste -s -d' ' - <"$STAGES")" = 'e2e --affected check  posted' ]
  : >"$POSTED"
  CI_T0=$silent CHECK_RC=1 run 1 'test:pr: T0 FAILED (see above)'
  unposted
done
export CHECK_PART=2/3
CI_T0='in_progress cancelled' run 0 'T0 runs here' --no-record
[ "$(paste -s -d' ' - <"$STAGES")" = 'e2e --affected check ' ] || { cat "$STAGES" >&2; echo 'FAIL CHECK_PART reached the checks' >&2; exit 1; }
unset CHECK_PART
CI_T0='queued success' run 0 'test:pr: PASSED (T0 (CI), E2E: smoke)' --no-record
no_checks_here
CI_T0=down run 0 'T0 runs here (the newest T0 check on GitHub for this commit is unreadable' --no-record
grep -q '^check --build-only' "$STAGES"
printf '%s\n' 'PASS test:pr reads the T0 check that GitHub is still running after the browser tests, and runs it here when GitHub gives no verdict'

# A change to the build tools also starts the built game; nothing else does.
! grep -q 'start check' "$tmp/out" || { cat "$tmp/out" >&2; echo 'FAIL the start check ran for a change to the game alone' >&2; exit 1; }
stages() { [ "$(paste -s -d' ' - <"$STAGES")" = "$1" ] || { cat "$STAGES" >&2; echo "FAIL the stages are not: $1" >&2; exit 1; }; }
for file in package-lock.json vite.config.ts; do
  git -C "$repo" checkout -q -B "tools-$file" feature
  printf 'x\n' >"$repo/game/$file"
  git -C "$repo" add game && git -C "$repo" commit -q -m "$file"
  CI_T0=success run 0 "start check of the built game (game/$file changed)" --no-record
  grep -Fxq 'start check: passed' "$tmp/out"
  stages 'npx vite build start e2e --affected'
done
git -C "$repo" checkout -q -B feature
run 0 'start check: passed' --no-record
grep -q '^start$' "$STAGES"
! grep '^npx' "$STAGES" >&2 || { echo 'FAIL the build of T0 was made again' >&2; exit 1; }
: >"$POSTED"
CI_T0=success START_RC=1 run 1 'test:pr: start check FAILED'
stages 'npx vite build start'
grep -Fxq 'start check: FAILED: the built game does not start (see above)' "$tmp/out"
: >"$POSTED"
FIRST_TRY='no Play' TOOLS_NOTE=$'Chromium: 1\nWebKit: 2' run 0 'start check: passed only on the second try; the first: no Play'
grep -Fxq -- '- Not tested: Chromium: 1 | WebKit: 2 | start check, first try failed: no Play' "$POSTED"
LEVI_CHECKED_BUILD=1 CI_T0=success run 0 'start check: passed' --no-record
stages 'npx vite build start e2e --affected'
: >"$POSTED"
CI_T0=success BUILD_RC=1 run 1 'start check: FAILED: the build (see above)'
stages 'npx vite build'
TOOLS_NOTE='run npm ci' TOOLS_RC=1 run 1 'start check: cannot run: run npm ci'
[ ! -s "$STAGES" ]
grep -Fxq 'T0 full: did not run' "$tmp/out"
TOOLS_NOTE='Chromium 2: 1 in its place' SKIPPED='skipped: voice: no relay' run 0 'NOT TESTED (skipped): Chromium 2: 1 in its place | voice: no relay'
grep -Fxq -- '- Not tested: Chromium 2: 1 in its place | voice: no relay' "$POSTED"
printf 'five\n' >>"$repo/game/a.ts" && git -C "$repo" commit -q -am fix3
SELECTION=lift run 0 'test:pr: PASSED' --no-record --fix HEAD~1
! grep -q '^start$' "$STAGES" || { echo 'FAIL a fix that leaves the build tools alone ran the start check' >&2; exit 1; }
printf 'y\n' >>"$repo/game/vite.config.ts" && git -C "$repo" commit -q -am fix4
SELECTION=lift run 0 'start check: passed' --no-record --fix HEAD~1
grep -q '^start$' "$STAGES"
printf '%s\n' 'PASS test:pr starts the built game when the build tools changed, and says when the browser is not the one asked for'
