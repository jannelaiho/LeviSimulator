# Sourced by the merge scripts after gh-list.sh, with GH_LIST_WHO set to their name.
# t0_gate REPO PR SHA waits until the T0 check on GitHub has answered for SHA, the head of PR. It says on stderr what it waits for and returns
#   0  the newest T0 run passed
#   3  it ended without passing, or GitHub is not running one: none appears within T0_APPEAR_SECONDS (180), or the newest is
#      unfinished T0_FINISH_SECONDS (1800) after it started, longer than the 20 minutes its workflow allows. The rules of main
#      require T0, so GitHub would refuse the merge; the last line says why
#   1, 75  the check could not be read (github_retry has said why; 75 when GitHub was down)
# Only the reason for a refusal starts with GH_LIST_WHO, because tools/merge-followup.sh posts the last such line as the reason.
t0_gate() {
  t0_poll=${T0_POLL_SECONDS:-20}
  t0_appear=${T0_APPEAR_SECONDS:-180}
  t0_finish=${T0_FINISH_SECONDS:-1800}
  t0_waited=0
  t0_said=
  while :; do
    t0_reply=$(github_retry 'read the T0 check' t0_newest "$1" "$3") || return $?
    read -r t0_state t0_age t0_earlier t0_url <<T0_REPLY
$t0_reply
T0_REPLY
    [ "$t0_age" != - ] || t0_age=$t0_waited
    case "$t0_state" in
      success)
        printf 'T0 gate: the T0 check on GitHub passed for %s\n' "$3" >&2
        return 0
        ;;
      none)
        if [ "$t0_waited" -ge "$t0_appear" ]; then
          printf '%s: GitHub has started no T0 check for %s in %s s, and main requires it. GitHub starts none while the branch conflicts with main or the run waits for the owner'\''s approval; otherwise a push starts one: tools/open-pr.sh --confirm --merge-main takes main in and keeps the review\n' \
            "$GH_LIST_WHO" "$3" "$t0_waited" >&2
          return 3
        fi
        t0_say="waiting for GitHub to start the T0 check for $3 (up to $t0_appear s)"
        ;;
      queued|in_progress|waiting|requested|pending)
        if [ "$t0_age" -ge "$t0_finish" ]; then
          if [ "$t0_earlier" = failed ]; then
            printf '%s: the T0 check on GitHub failed for %s, and its new run is still %s after %s s: %s\n' \
              "$GH_LIST_WHO" "$3" "$t0_state" "$t0_age" "$t0_url" >&2
            return 3
          fi
          printf '%s: the T0 check on GitHub is still %s after %s s, so GitHub is not running it, and main requires it. Cancel that run on its page, choose "Re-run all jobs" there, then try the merge again: %s\n' \
            "$GH_LIST_WHO" "$t0_state" "$t0_age" "$t0_url" >&2
          return 3
        fi
        t0_say="waiting for the T0 check on GitHub, now $t0_state (it takes 2 to 6 minutes; given up after $t0_finish s): $t0_url"
        ;;
      *)
        # A push cancels the old head's run, and running that one again would cancel the new head's.
        t0_head=$(github_retry 'read the pull request head' gh api "repos/$1/pulls/$2" --jq .head.sha) || return $?
        if [ "$t0_head" != "$3" ]; then
          printf '%s: the head moved from %s to %s during the wait for the T0 check; start the merge again for the new head\n' \
            "$GH_LIST_WHO" "$3" "$t0_head" >&2
          return 3
        fi
        t0_run=$(printf '%s\n' "$t0_url" | sed -n 's|.*/actions/runs/\([0-9][0-9]*\).*|\1|p')
        printf '%s: the T0 check on GitHub did not pass for %s (%s): %s . Fix it and push; if the branch is not at fault, run it again: gh api -X POST repos/%s/actions/runs/%s/rerun-failed-jobs\n' \
          "$GH_LIST_WHO" "$3" "$t0_state" "$t0_url" "$1" "${t0_run:-RUN_ID}" >&2
        return 3
        ;;
    esac
    [ "$t0_say" = "$t0_said" ] || printf 'T0 gate: %s\n' "$t0_say" >&2
    t0_said=$t0_say
    sleep "$t0_poll"
    t0_waited=$((t0_waited + t0_poll))
  done
}

# t0_newest REPO SHA prints "STATE AGE EARLIER URL" of the newest T0 run: its conclusion, or its status while unfinished; its age, "-" when
# unknown; and "failed" when any run of the commit failed or, while a T0 of parts is running, a part or an older run did not pass, "-" when none did.
# T0 may be the last of several jobs, "T0 part (…)", which GitHub lists only once those have ended: parts newer than the newest T0 mean
# that T0 is still running, also when an older T0 failed and its failed jobs are being run again.
t0_newest() {
  t0_checks=$(gh api "repos/$1/commits/$2/check-runs?filter=all&per_page=100") || return 1
  printf '%s\n' "$t0_checks" | jq -er '[.check_runs[] | select(.app.slug == "github-actions")] as $all
    | [$all[] | select(.name == "T0")] as $runs | ($runs | max_by(.id)) as $newest
    | [$all[] | select((.name | startswith("T0 part")) and .id > ($newest.id // 0))] as $parts
    | if ($runs | length) == 0 and (.total_count // 0) > 100 then error("T0 may be on another page") else . end
    | (if any($runs[]; .conclusion == "failure" or .conclusion == "timed_out")
        or (($parts | length) > 0 and any($runs[], $parts[]; .status == "completed" and .conclusion != "success")) then "failed" else "-" end) as $earlier
    | (if ($parts | length) > 0 then ($parts | min_by(.started_at // "9") | .status = "in_progress") else $newest end)
    | if . == null then "none - - -"
      else "\(if .status == "completed" then .conclusion else .status end) \(
        if .started_at then (now - (.started_at | fromdateiso8601) | floor) else "-" end) \($earlier) \(.html_url)" end' 2>/dev/null || {
    printf 'GitHub did not answer with a list\n' >&2
    return 1
  }
}
