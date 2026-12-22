# Sourced by the merge scripts after gh-list.sh, with GH_LIST_WHO set to their name.
# t0_gate REPO SHA waits until the T0 check on GitHub has answered for SHA. It says on stderr what it waits for and returns
#   0  the newest T0 run passed, or GitHub is not running one: none appears within T0_APPEAR_SECONDS (180), or the newest is
#      unfinished T0_FINISH_SECONDS (1800) after it started, longer than the 20 minutes its workflow allows
#   3  the newest T0 run ended without passing; the last line names it
#   1, 75  the check could not be read (github_retry has said why; 75 when GitHub was down)
t0_gate() {
  t0_poll=${T0_POLL_SECONDS:-20}
  t0_appear=${T0_APPEAR_SECONDS:-180}
  t0_finish=${T0_FINISH_SECONDS:-1800}
  t0_waited=0
  t0_said=
  while :; do
    t0_reply=$(github_retry 'read the T0 check' t0_newest "$1" "$2") || return $?
    read -r t0_state t0_age t0_url <<T0_REPLY
$t0_reply
T0_REPLY
    [ "$t0_age" != - ] || t0_age=$t0_waited
    case "$t0_state" in
      success)
        printf '%s: the T0 check on GitHub passed for %s\n' "$GH_LIST_WHO" "$2" >&2
        return 0
        ;;
      none)
        if [ "$t0_waited" -ge "$t0_appear" ]; then
          printf '%s: warning: GitHub has started no T0 check for %s in %s s; going on without it, on the recorded local run\n' \
            "$GH_LIST_WHO" "$2" "$t0_waited" >&2
          return 0
        fi
        t0_say="waiting for GitHub to start the T0 check for $2 (up to $t0_appear s, then going on without it)"
        ;;
      queued|in_progress|waiting|requested|pending)
        if [ "$t0_age" -ge "$t0_finish" ]; then
          printf '%s: warning: the T0 check on GitHub is still %s after %s s, so GitHub is not running it; going on without it, on the recorded local run: %s\n' \
            "$GH_LIST_WHO" "$t0_state" "$t0_age" "$t0_url" >&2
          return 0
        fi
        t0_say="waiting for the T0 check on GitHub, now $t0_state (it takes about 5 minutes; given up after $t0_finish s): $t0_url"
        ;;
      *)
        t0_run=$(printf '%s\n' "$t0_url" | sed -n 's|.*/actions/runs/\([0-9][0-9]*\).*|\1|p')
        printf '%s: the T0 check on GitHub did not pass for %s (%s): %s . Fix it and push; if the branch is not at fault, run it again: gh api -X POST repos/%s/actions/runs/%s/rerun-failed-jobs\n' \
          "$GH_LIST_WHO" "$2" "$t0_state" "$t0_url" "$1" "${t0_run:-RUN_ID}" >&2
        return 3
        ;;
    esac
    [ "$t0_say" = "$t0_said" ] || printf '%s: %s\n' "$GH_LIST_WHO" "$t0_say" >&2
    t0_said=$t0_say
    sleep "$t0_poll"
    t0_waited=$((t0_waited + t0_poll))
  done
}

# t0_newest REPO SHA prints "STATE AGE URL" of the newest T0 run: its conclusion, or its status while unfinished; "-" is an unknown age.
t0_newest() {
  t0_checks=$(gh api "repos/$1/commits/$2/check-runs?check_name=T0&per_page=100") || return 1
  printf '%s\n' "$t0_checks" | jq -er '[.check_runs[] | select(.name == "T0" and .app.slug == "github-actions")] | max_by(.id)
    | if . == null then "none - -"
      else "\(if .status == "completed" then .conclusion else .status end) \(
        if .started_at then (now - (.started_at | fromdateiso8601) | floor) else "-" end) \(.html_url)" end' 2>/dev/null || {
    printf 'GitHub did not answer with a list\n' >&2
    return 1
  }
}
