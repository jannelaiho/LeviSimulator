#!/bin/sh
set -eu

usage() {
  cat <<'EOT'
Say whether another pull request should merge before the one of the checked-out branch, or before pull request PR.

Usage:
  tools/merge-order.sh [--repo OWNER/REPO] [--pr PR]

Of two pull requests whose changes conflict with each other, the one whose first clean review is older merges first, so that its
test:pr run is not thrown away. npm run test:pr asks this before its browser tests, tools/open-pr.sh after a push and
tools/review-pr.sh handoff before the review. Another pull request counts only while its
latest review is clean, it merges with main without a conflict itself and something happened on it within the last 2 hours
(MERGE_ORDER_IDLE_SECONDS), so an abandoned one holds nobody up. A draft without a test:pr record gives only a warning once its
last commit and its latest review are both older than 30 minutes (MERGE_ORDER_DRAFT_SECONDS): it waits for something else.
One that must itself wait for another reviewed pull request by these same rules gives only a warning too, unless it has a
test:pr record or changes nothing under game/ but unit tests, so that no browser tests hold it: it can merge at any moment then. When that cannot be
told, it still goes first.
A conflict in documents (Markdown that is not an agent rule) or in the import lines at the top of a script (tools/merge-imports.mjs)
alone only gives a warning: resolving it keeps the review and the test:pr record; tools/open-pr.sh --merge-main joins import lines by itself.
As long as this pull request has no clean review, a note names each other one without a clean review that conflicts with it. One that conflicts with main loses its place until it has merged main in. A branch without a pull request of its own in the
repository that is based on main (a fork's, a stacked one) waits for nobody.
Exit codes: 0 nothing goes first, 3 another one does, or this branch itself conflicts with main (the output says what to do),
any other: could not tell (75 when a call after the first found GitHub down).
EOT
}

fail() {
  printf 'merge-order: %s\n' "$*" >&2
  exit 2
}
GH_LIST_WHO=merge-order
tools=$(CDPATH= cd -- "$(dirname "$0")" && pwd -P)
. "$tools/gh-list.sh"

repo=
mine=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo)
      [ "$#" -ge 2 ] || fail "--repo requires OWNER/REPO"
      repo=$2
      shift 2
      ;;
    --pr)
      [ "$#" -ge 2 ] || fail "--pr requires a number"
      case "$2" in ''|*[!0-9]*|0*) fail "--pr must be a pull request number" ;; esac
      mine=$2
      shift 2
      ;;
    -h|--help) usage; exit 0 ;;
    *) fail "unknown option: $1" ;;
  esac
done
[ -n "$repo" ] || repo=$(sh "$tools/role.sh" --print-repo) || exit $?
if [ -n "$mine" ]; then
  who="pull request $mine"
  branch=
else
  branch=$(git branch --show-current)
  [ -n "$branch" ] || fail "no branch is checked out"
  who=$branch
fi

pulls=$(gh_list "repos/$repo/pulls?state=open&base=main&per_page=100") || exit $?
mine=$(printf '%s\n' "$pulls" | jq -r --arg b "$branch" --arg n "$mine" --arg r "$repo" \
  '[.[][] | select((if $n == "" then .head.ref == $b else (.number | tostring) == $n end) and .head.repo.full_name == $r)][0].number // ""')
[ -n "$mine" ] || [ "$who" = "$branch" ] || { printf 'merge-order: %s is not an open one on main from a branch of %s, so it waits for nobody\n' "$who" "$repo"; exit 0; }
[ -n "$mine" ] || { printf 'merge-order: %s has no open pull request on main in %s, so it waits for nobody\n' "$branch" "$repo"; exit 0; }
others=$(printf '%s\n' "$pulls" | jq -r --argjson mine "$mine" --arg r "$repo" --argjson idle "${MERGE_ORDER_IDLE_SECONDS:-7200}" \
  '.[][] | select(.head.repo.full_name == $r and .number != $mine and (now - (.updated_at | fromdateiso8601)) < $idle) | .number')

others=$(pulls_with_head "$repo" $others) || exit $?

# git reads and prints paths relative to the current directory, and npm run test:pr calls this from game/.
cd "$(git rev-parse --show-toplevel)"
refs=refs/merge-order/$$
trap 'status=$?; rm -f "${github_err:-}"; git for-each-ref --format="delete %(refname)" "$refs" | git update-ref --stdin || :; exit "$status"' EXIT
trap '' PIPE
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
set -- "+refs/heads/main:$refs/main"
head=HEAD
[ -n "$branch" ] || { head=$refs/$mine; set -- "$@" "+refs/pull/$mine/head:$head"; }
for n in $others; do set -- "$@" "+refs/pull/$n/head:$refs/$n"; done
github_retry 'fetch the open pull requests' git fetch -q "https://github.com/$repo.git" "$@" || exit $?

# conflicts A B prints the files in which A and B conflict, and answers 1 when there are none, 2 when git could not try.
conflicts() {
  conflict_status=0
  tried=$(git merge-tree --write-tree --name-only --no-messages "$1" "$2") || conflict_status=$?
  case "$conflict_status" in
    0) return 1 ;;
    1) printf '%s\n' "$tried" | sed 1d | sort -u ;;
    *) printf 'merge-order: git could not try the merge of %s and %s\n' "$1" "$2" >&2; return 2 ;;
  esac
}
# clean_since PR prints when its first clean review and its latest review were posted, or nothing when the latest is not clean.
clean_since() {
  reviews=$(gh_list "repos/$repo/pulls/$1/reviews?per_page=100") || return $?
  printf '%s\n' "$reviews" | jq -r "$REVIEW_JQ"'[.[][] | select(by_maintainer and verdict != null) | {at: .submitted_at, clean: (verdict == "clean")}]
    | if length > 0 and .[-1].clean then "\([.[] | select(.clean)][0].at) \(.[-1].at)" else "" end'
}

# jq_says ARGS: the answer of jq -e. 1: no, 2: jq failed.
jq_says() {
  jq_status=0
  jq -e "$@" >/dev/null || jq_status=$?
  [ "$jq_status" -le 1 ] || return 2
  return "$jq_status"
}

# has_record PR: whether it has a test:pr record. 2: could not tell.
has_record() {
  comments=$(gh_list "repos/$repo/issues/$1/comments?per_page=100") || return 2
  printf '%s\n' "$comments" | jq_says "$REVIEW_JQ"'any(.[][]; by_maintainer and ((.body // "") | startswith("<!-- test:pr record -->")))'
}

# waiting_draft PR REVIEWED: a draft that nobody is finishing: no test:pr record, and no commit or review for a while. 2: could not tell.
waiting_draft() {
  printf '%s\n' "$pulls" | jq_says --argjson n "$1" 'any(.[][]; .number == $n and .draft == true)' || return $?
  committed=$(git log -1 --format=%ct "$refs/$1") || return 2
  jq_says -n --argjson at "$committed" --arg reviewed "$2" --argjson quiet "${MERGE_ORDER_DRAFT_SECONDS:-1800}" \
    'now - ([$at, ($reviewed | fromdateiso8601)] | max) >= $quiet' || return $?
  record_status=0
  has_record "$1" || record_status=$?
  [ "$record_status" != 2 ] || return 2
  [ "$record_status" = 1 ]
}

# keeps_review FILES A B: resolving the conflict of A and B in these files keeps the review and the test:pr record. Sets where to
# what it is in: documents, import lines, or both. 1: it does not, 2: could not tell.
keeps_review() {
  keeps_a=$2
  keeps_b=$3
  scripts=$(printf '%s\n' "$1" | while IFS= read -r file; do doc_path "$file" || printf '%s\n' "$file"; done)
  where=documents
  [ -n "$scripts" ] || return 0
  where='import lines'
  [ "$scripts" = "$1" ] || where='documents and import lines'
  keeps_base=$(git merge-base --all "$keeps_a" "$keeps_b") || return 2
  [ "$(printf '%s\n' "$keeps_base" | wc -l)" -eq 1 ] || return 1
  old_ifs=$IFS
  IFS='
'
  set -f
  set -- $scripts
  set +f
  IFS=$old_ifs
  without=$(git --literal-pathspecs grep -L '^import ' "$keeps_a" -- "$@") || [ $? = 1 ] || return 2
  [ -z "$without" ] || return 1
  keeps_status=0
  node "$tools/merge-imports.mjs" . "$keeps_base" "$keeps_a" "$keeps_b" "$@" || keeps_status=$?
  [ "$keeps_status" -le 1 ] || return 2
  return "$keeps_status"
}

# unstoppable PR: it can merge at any moment, whoever goes first: tested already, or without browser tests to stop. 2: could not tell.
unstoppable() {
  game_status=0
  git diff --quiet "$refs/main...$refs/$1" -- game ':(exclude)game/tests/*-unit.mjs' || game_status=$?
  case "$game_status" in
    0) return 0 ;;
    1) has_record "$1" ;;
    *) return 2 ;;
  esac
}

indented() { printf '%s\n' "$1" | sed 's/^/  /'; }

status=0
files=$(conflicts "$head" "$refs/main") || status=$?
if [ "$status" = 0 ] && keeps_review "$files" "$refs/main" "$head"; then
  printf 'merge-order: warning: this branch conflicts with main in %s, which stops no test run; merge main in before the merge (tools/open-pr.sh --confirm --merge-main):\n%s\n' "$where" "$(indented "$files")"
elif [ "$status" = 0 ]; then
  printf 'merge-order: this branch conflicts with main in:\n%s\nmerge main in (tools/open-pr.sh --confirm --merge-main names the files too), have the conflict reviewed, then run again\n' "$(indented "$files")"
  exit 3
fi
[ "$status" -le 1 ] || exit "$status"

my_time=$(clean_since "$mine") || exit $?
my_time=${my_time%% *}
first=0
unknown=0
unreviewed=
# goes_first PR: whether it goes before this one. One that cannot be judged must not hide another that goes first.
goes_first() {
  files=$(conflicts "$head" "$refs/$1") || return $?
  status=0
  conflicts "$refs/main" "$refs/$1" >/dev/null || status=$?
  [ "$status" != 0 ] || return 1
  [ "$status" = 1 ] || return "$status"
  time=$(clean_since "$1") || { status=$?; [ "$status" != 1 ] || status=2; return "$status"; }
  if [ -z "$time" ]; then
    [ -n "$my_time" ] || keeps_review "$files" "$refs/$1" "$head" ||
      unreviewed="$unreviewed
  https://github.com/$repo/pull/$1: $(printf '%s\n' "$files" | paste -sd ' ' -)"
    return 1
  fi
  latest=${time#* }
  time=${time%% *}
  [ -n "$my_time" ] || return 0
  [ "$(printf '%s %09d\n' "$time" "$1" "$my_time" "$mine" | LC_ALL=C sort | head -n 1)" = "$(printf '%s %09d' "$time" "$1")" ]
}

# clash A B: whether two other pull requests conflict in more than documents and import lines. 2: could not tell.
clash() {
  clash_files=$(conflicts "$refs/$1" "$refs/$2") || return $?
  clash_status=0
  keeps_review "$clash_files" "$refs/$1" "$refs/$2" || clash_status=$?
  case "$clash_status" in
    0) return 1 ;;
    1) return 0 ;;
    *) return 2 ;;
  esac
}

# contender PR prints "TIME NUMBER", which sorts in review order, when others may have to wait for it. 1: nobody has to, 2: could not tell.
contender() {
  status=0
  conflicts "$refs/main" "$refs/$1" >/dev/null || status=$?
  [ "$status" != 0 ] || return 1
  [ "$status" = 1 ] || return 2
  time=$(clean_since "$1") || return 2
  [ -n "$time" ] || return 1
  status=0
  waiting_draft "$1" "${time#* }" || status=$?
  case "$status" in
    0) return 1 ;;
    1) printf '%s %09d\n' "${time%% *}" "$1" ;;
    *) return 2 ;;
  esac
}

# find_waiting PR...: sets waiting to a line "PR OTHER" for each pull request, among these and those they depend on, that waits
# for OTHER. In review order, one waits when it conflicts with an earlier one that does not wait. 2: could not tell.
find_waiting() {
  waiting=
  queue=$*
  seen=" $* "
  ranked=
  newest=$(printf '%s' "$ahead" | while read -r n time; do printf '%s %09d\n' "$time" "$n"; done | LC_ALL=C sort | tail -n 1)
  while [ -n "$queue" ]; do
    set -- $queue
    this=$1
    shift
    queue=$*
    status=0
    rank=$(contender "$this") || status=$?
    [ "$status" != 1 ] || continue
    [ "$status" = 0 ] || return 2
    [ "$(printf '%s\n%s\n' "$rank" "$newest" | LC_ALL=C sort | tail -n 1)" = "$newest" ] || continue
    ranked="$ranked$rank
"
    for other in $others; do
      case "$seen" in *" $other "*) continue ;; esac
      status=0
      clash "$this" "$other" || status=$?
      [ "$status" != 1 ] || continue
      [ "$status" = 0 ] || return 2
      seen="$seen$other "
      queue="$queue $other"
    done
  done
  going=
  for this in $(printf '%s' "$ranked" | LC_ALL=C sort | sed 's/.* 0*//'); do
    waits_for=
    for other in $going; do
      status=0
      clash "$this" "$other" || status=$?
      [ "$status" -le 1 ] || return 2
      [ "$status" = 1 ] || { waits_for=$other; break; }
    done
    if [ -n "$waits_for" ]; then
      status=0
      unstoppable "$this" || status=$?
      [ "$status" -le 1 ] || return 2
      [ "$status" = 0 ] || { waiting="$waiting$this $waits_for
"; continue; }
    fi
    going="$going $this"
  done
}

ahead=
for n in $others; do
  answer=0
  goes_first "$n" || answer=$?
  case "$answer" in
    0)
      if keeps_review "$files" "$refs/$n" "$head"; then
        printf 'merge-order: warning: pull request %s was reviewed first and conflicts with this one in %s, which stops no test run:\n%s\n' \
          "https://github.com/$repo/pull/$n" "$where" "$(indented "$files")"
        continue
      fi
      if waiting_draft "$n" "$latest"; then
        printf 'merge-order: warning: pull request %s was reviewed first and conflicts with this one, but it is a draft without a test:pr record that has stood still, so it stops no test run:\n%s\n' \
          "https://github.com/$repo/pull/$n" "$(indented "$files")"
        continue
      fi
      ahead="$ahead$n $time
"
      ;;
    1) ;;
    *) unknown=$answer ;;
  esac
done
[ -z "$unreviewed" ] ||
  printf 'merge-order: note: these conflict with this one, and none has a clean review yet; the first to get one merges first, and the others then need another review:%s\n' "$unreviewed"
waiting=
if [ -n "$ahead" ] && ! find_waiting $(printf '%s' "$ahead" | cut -d' ' -f1); then
  waiting=
  echo 'merge-order: could not tell whether the ones below wait for another pull request themselves, so they go first'
fi
while read -r n time; do
  [ -n "$n" ] || continue
  files=$(conflicts "$head" "$refs/$n") || files='(git could not list the files)'
  waits_for=$(printf '%s' "$waiting" | sed -n "s/^$n //p")
  if [ -n "$waits_for" ]; then
    printf 'merge-order: warning: pull request %s was reviewed first and conflicts with this one, but it waits itself for %s, so it stops no test run:\n%s\n' \
      "https://github.com/$repo/pull/$n" "https://github.com/$repo/pull/$waits_for" "$(indented "$files")"
    continue
  fi
  first=3
  printf 'merge-order: pull request %s goes first (reviewed clean at %s); this one conflicts with it in:\n%s\n' \
    "https://github.com/$repo/pull/$n" "$time" "$(indented "$files")"
done <<EOT
$ahead
EOT
if [ "$first" = 3 ]; then
  echo 'wait until it has merged, merge main in (tools/open-pr.sh --confirm --merge-main), have the conflict reviewed, then run again'
  exit 3
fi
exit "$unknown"
