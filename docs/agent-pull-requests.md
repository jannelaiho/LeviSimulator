# Pull requests, review and releases for agents

Detail moved out of [CLAUDE.md](../CLAUDE.md). The short rules stay there.

## Review and keeping pull requests moving

   A new head SHA is not by itself a new review trigger. If the reviewed patch is unchanged and the head changed
only in commit metadata or ancestry (for example, a base-only rebase), keep the existing review and do not
launch another reviewer. Review the delta only when the patch actually changed, and recheck unresolved
blocking findings.
**Keep pull requests moving:** follow through on local checks and review, fix findings, resolve addressed threads,
and prepare each pull request for merge without waiting to be prompted for each step. If work cannot proceed,
report the concrete blocker; do not leave actionable work idle.
**An open pull request always has active work:** local checks running, a review in progress, a fix underway, or a
named blocker written in the pull request. Opening it is not a stopping point. Before ending a session or
reply, list the open pull requests (`gh api 'repos/jannelaiho/LeviSimulator/pulls?state=open'`) and act on any
that has none of these. A draft is no exception: a stalled draft names its blocker in its description.

## What a pull request must say

The pull request template (`.github/pull_request_template.md`) has these headings; fill in every one.

- What changed, in plain language a player would understand.
- What you ran: the T0 checks, which e2e tests, and their results.
- Screenshots for anything visible, embedded in the summary: before and after for a visual change. Commit the
  images to the `pr-assets` branch under `pr/<branch>/` and link them with
  `https://github.com/<owner>/<repo>/blob/pr-assets/pr/<branch>/<file>?raw=true`. Never add them to the code branch.
- Code you point to is a link that opens it: `https://github.com/<owner>/<repo>/blob/<full commit hash>/<path>#L10-L20`,
  with the function or file name as the link text. The same goes for review comments and issues.
- **What you did not verify.** Typecheck-only paths, untested devices, multiplayer cases not tried.
- Release-note lines, one per player-visible change, under the heading they belong to:
  **Features**, **Fixes**, **Technical improvements**, **Known issues**.

## Releases (for reference; a person runs them)

`main` is released by publishing a GitHub Release tagged `vMAJOR.MINOR.PATCH`, which triggers the deploy workflow.
Checks run locally on the pull request head and never deploy. Nothing runs automatically on `main` itself:
the release runs the checks locally on the commit it releases. Release notes are grouped as Features, Fixes, Technical improvements and Known issues.
