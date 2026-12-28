# Pull requests, review and releases for agents

> Maintainers' pipeline. Contributors' agents follow [CONTRIBUTING.md](../CONTRIBUTING.md) instead (see `tools/role.sh`).

The detail behind the short rules in [CLAUDE.md](../CLAUDE.md).

## Review and keeping pull requests moving

A new head SHA is not by itself a new review trigger. If the reviewed patch is unchanged and the head changed
only in commit metadata or ancestry (for example, a base-only rebase), keep the existing review and do not
launch another reviewer. Review the delta only when the patch actually changed, and recheck unresolved
blocking findings.
After a review, a change to whole-line comments (`//` or a one-line `/* */`, no directives such as `@ts-ignore`) in
`.ts`, `.mjs` or `.js` files or to the text of an existing Markdown file keeps it (`tools/comment-only-delta.sh` decides). **A change to anything under `.claude/` (skills too), CLAUDE.md or
AGENTS.md needs a new review**, and so does a Markdown file added, removed or renamed, so make those before the
review. A `test:pr` record is stricter: after it, a comment or a `docs/agent-*.md` edit needs a new run too.

**An open pull request always has active work:** local checks running, a review in progress, a fix underway, or a
named blocker written in the pull request. Opening it is not a stopping point. Before ending a session or
reply, list the open pull requests (`gh api 'repos/{owner}/{repo}/pulls?state=open'`) and act on any
that has none of these. A draft is no exception: a stalled draft names its blocker in its description.

## Fix the change's own faults before merging

A fault that the change itself causes, found by the review, a test or a try, is fixed in the same pull request, also
when the review calls it non-blocking or it is rare. Fix all findings of a review together, add the test that would
have caught them, and get one review of that delta before `test:pr`. If the delta review finds more small faults, fix those a player
would meet in normal play; the rest may become issues, so that the rounds end.

## Picture every change to looks

A change to how the world, its people or its things are drawn is pictured before the review, however small it seems:
`node tests/e2e/look-pairs.mjs /tmp/pairs` from `game/`, about four and a half minutes. It puts ten fixed places on high graphics, one on low, two as a phone draws them and a row of animals in Painted and Comic
strip side by side, before and after; a change to rooms adds four of them from close by (40 seconds more). Look at every row of both sheets, fix what changed without meaning to, and embed
both sheets under **Screenshots** (`tools/pr-assets.sh`). `tools/open-pr.sh` reminds you when the changed lines touch
materials, colours, shaders, `art/` or `render/`; it cannot see a changed shape or place, so run it for those unasked.
A sheet's file name says which state of the change it shows (`sheet-painted-of-<mark>.jpg`), and `tools/pr-assets.sh` puts that name in the link's text: keep both, and the reminder stops until the drawn code changes again. Drawn code is what draws something itself: a file under `game/src/art` or `game/src/render`, an asset, or code that uses three.js or names a material, a shape, a light or a colour. A commit to a feature's rules beside its model keeps the sheets and a passed shader check valid; when such a file moves what is drawn (a place, a size), take the pictures again yourself.
If the reminder is wrong, as for a pure speed change that draws nothing else, write why there are no sheets, on the line it
prints (`No sheets of <mark>: <why>`): it stops until the drawn code changes again. After a review
fix that touches looks, run it again and replace the sheets. How to read them: the `look` skill.
When no reminder was printed and the fixed places cannot show the change either, as with a pose or a hand move, write
`No sheets: <why>` under **Screenshots** and embed pictures of the change itself there: the reviewer takes that line as
the reason, and without it missing sheets are a blocking finding.

## Other leftovers become issues

These get their own issue instead: a fault that was there before the change, a part left out on purpose, and a fault whose
fix is larger than the change or needs a decision (say which in the issue). File it before merging, and link it from the pull
request: under **Known issues** in the release notes when a player would notice it, otherwise under **What changed**.
Write the number after a description, as in `(#N)`, never right after close, fix, resolve, related to or refs: the
merge and release-note tools act on those words. Search the open issues first and link one that already covers it; else file it with `tools/create_issue.sh`
(unassigned, so it stays in Todo). A note in a pull request or in an agent's memory is not enough: planning reads the
issue list. This covers leftovers found after opening, in review or testing. **Not verified** stays for things nobody
has tried; once a try shows a fault, that fault is a leftover too.

## Workflow changes are batched for the owner

The merge workflow cannot change `.github/workflows/`, so those pull requests are merged by hand, after the owner's yes. To keep that
to one decision a day and keep code moving:

- A change to `.github/workflows/` goes in its own pull request (`ci: ...`), never mixed with code, so the code half
  merges with the label as usual. The code pull request names the workflow one under **Not verified**.
- Before opening one, list the open pull requests that touch workflows; if one is yours, add a commit to it instead.
  Write in the new one which other workflow pull requests are open.
- Review it as a risky change (the silent-failure-hunter and pr-test-analyzer first, then the code-reviewer, which posts, as the `review` skill says) and check the YAML with `actionlint` when it is available
  (a release binary from `github.com/rhysd/actionlint`).
  Try the change before the merge when it can be. A workflow that runs on `pull_request` (`t0.yml`) already runs your
  version on the pull request itself; one on `pull_request_target` runs the base branch's. A workflow that is already on
  `main` with `workflow_dispatch` runs the branch's version of the file with
  `gh api -X POST repos/{owner}/{repo}/actions/workflows/<file>.yml/dispatches -f ref=<branch>` (add `-f 'inputs[name]=value'`
  for its inputs). Such a run is real, with the repository's token and secrets, and joins the workflow's `concurrency`
  group even when its jobs are skipped, so it can cancel or replace a run of `main`. Never dispatch a branch's version of
  `deploy.yml`, `auto-release.yml`, `rollback.yml`, `main-check.yml`, `preview.yml`, `preview-branch.yml`,
  `delete-merged-branch.yml`, `draft-release.yml`, `board-status.yml` or any other that deploys, releases, merges, deletes
  or writes, and never remove a `refs/heads/main` guard to try a change (a guarded job is skipped on a branch). Otherwise,
  the pull request says how the first run after merging will be checked.
- Do not ask the owner per pull request. Write `Waiting for: owner merge (workflow batch)` in its description
  and leave it ready for review. The coordinator collects every ready workflow pull request and asks the owner once,
  on one decision card, then squash-merges each approved one with `tools/merge-pr.sh PR --worktree PATH --reviewed-sha SHA --checks-passed --confirm` run from the session (the workflow token may
  not merge a workflow change), oldest first, and checks its first run.

## The commands, in one block

`REPO` is the canonical repository: `REPO=$(tools/role.sh --print-repo)` (the upstream when the checkout is a fork).

```
tools/open-pr.sh --confirm --repo "$REPO" --issue N --title 'type: summary' --body-file PATH --draft
tools/review-pr.sh handoff N --repo "$REPO"
tools/review-pr.sh post N --repo "$REPO" --review-file PATH --confirm
tools/ship-pr.sh N --confirm
```

`tools/open-pr.sh --merge-main` merges main into a branch instead of rebasing it, and joins a clash in import lines alone by itself, which needs no new review. A rerun that only changes the title or description leaves the branch alone, also when it is behind main; add `--merge-main` to take main in as well. `ship-pr.sh` uses it on `claude/…` branches, which may not be force-pushed, and says whether the patch stayed the same.

## What a pull request must say

The pull request template (`.github/pull_request_template.md`) has these headings; fill in every one.

- What changed, in plain language a player would understand.
- What you ran: the T0 checks, which e2e tests, and their results.
- Screenshots for anything visible, embedded in the summary: before and after for a visual change, and both sheets of
  `look-pairs.mjs` for a change to looks (above). Commit the
  images to the `pr-assets` branch under `pr/<branch>/` and link them with
  `https://github.com/<owner>/<repo>/blob/pr-assets/pr/<branch>/<name>-<hash>.png?raw=true`, written as a Markdown image
  (`![what it shows](url)`) so the pull request displays it. Run `tools/pr-assets.sh --confirm <branch> <file>`, which prints that image link for each file, to push
  them (the hash of the content keeps the pictures of a merged pull request when its branch name is used again); a file path (such as one under `/mnt/project-files`), a bare link or "attached to the thread" is not embedding.
  Never add them to the code branch.
- Code you point to is a link that opens it: `https://github.com/<owner>/<repo>/blob/<full commit hash>/<path>#L10-L20`,
  with the function or file name as the link text. The same goes for review comments and issues.
- **What you did not verify.** Typecheck-only paths, untested devices, multiplayer cases not tried.
- **Workflow notes.** Friction you hit in the tools, docs or rules, each with a suggested fix, or `Nothing`.
  A weekly sweep (`tools/workflow-notes.sh`, Monday 08:00 Helsinki) reads the section from the week's merged pull requests,
  skips what an open or closed issue already covers and files a Task with a priority for each concrete note, unassigned so it stays in Todo.
- Release-note lines, one per player-visible change, under the heading they belong to:
  **Features**, **Fixes**, **Technical improvements**, **Known issues**.

## Releases (for reference; they run by themselves)

After each merge the `Check main` workflow runs T0 on `main`; when it passes, the `Release` workflow publishes that commit
as `vMAJOR.MINOR.PATCH` and deploys it. A merge that changes only docs, tools or tests makes no release. Pausing and going
back a version: the `release` skill. Checks run locally on the pull request head and never deploy to production. Each merge to `main` deploys a preview
(https://main-levi-simulator.rotsi.workers.dev, its own data) with `.github/workflows/preview.yml`, which builds but runs no tests.
Any branch can be tried the same way: run the `Deploy branch preview` workflow with the branch name (Actions tab, or
`gh workflow run preview-branch.yml -f branch=<name>`). It deploys to `https://b-<branch-slug>-<hash>-levi-simulator.rotsi.workers.dev` (the run summary shows it; `tools/preview-name.sh <branch>` prints the name)
with its own data; run it again with `-f action=delete` to remove it. Its last job, `start`, opens the preview in a browser (about 2 minutes) and fails when the game does not start there; its log also shows how the page's largest script is served. A cloud session can open the address too ([agent-testing-run.md](agent-testing-run.md)). It also fails when the preview is deployed again or deleted while it runs ("does not serve this build"). A preview is removed when its pull request is merged; otherwise run the delete action. Release notes are grouped as Features, Fixes, Technical improvements and Known issues.

## Opening, reviewing and merging (the full steps)

- Open the pull request as a draft, and push to it or change its title or body only with `tools/open-pr.sh`, which
  keeps the `Closes #N` line the merge needs (a plain `git push` to the branch is not enough: use the tool again to
  update it). Name an issue in words, not by number alone. After a push it names the open pull requests that
  change the same source files: agree with their author when both change the same function.
- Once a review with no blocking findings is **posted on the pull request** with `tools/review-pr.sh post` and T1
  has passed on the final head (`test:pr` posts its record on the pull request), run `tools/ship-pr.sh N --confirm`:
  it marks it ready, checks the branch merged with the newest main (`tools/merge-check.mjs`: types, lint and the tests that both sides touch, usually 10 to 90 seconds, about 3 minutes for a change that many tests depend on; commits that land meanwhile get a shorter check of what lies close to the branch, about 20 seconds when they are unrelated; a merge that would break main is refused with the files), waits for the T0 check on GitHub (a red one stops the merge, whatever passed locally), adds the `ready to merge` label and waits for the workflow (it refuses when `main` changed one of the same files after the label; `ship-pr.sh` then checks and labels again), which squash-merges it as one
  commit titled with the pull request title plus ` (#N)`, so the title must be a `type: summary` subject. Merge only
  that way or with `tools/merge-pr.sh`, never `gh pr merge` or the merge or rebase button, and without waiting for
  another go-ahead (the `integrate` skill). A pull request that changes `.github/workflows/` waits
  for the owner's yes in the daily batch.
- A short GitHub outage needs nothing from you: `test:pr`, `ship-pr.sh` and the merge workflow retry for about 2.5
  minutes per call. When they still end with `GitHub was down`, run the command they print a few minutes later; never
  repeat a passed `test:pr` run for it.
- An open issue titled "main is broken: …" means the checks fail on `main` itself, usually because two merges that each
  passed alone fail together (the `Check main` workflow files it and closes it). A red T0 with the same failure is not
  your branch's fault: fix that issue first, or wait for its fix and merge `main` in again.
- "main was not released" means that `Check main` had no result three times in a row, mostly because downloads failed, or that the job that
  reports its result or starts the release broke. The issue says what to do and when it closes itself.
- Code is reviewed by someone who did not write it, with the `review` skill, before it is merged. An authoring
  agent delegates to an independent review agent and never reviews its own work. Fix blocking findings and review
  the fix. A review counts only once it is posted with `tools/review-pr.sh post` (it must carry the lines
  `Verdict: no blocking findings` and `Independent agent review: …`); `ship-pr.sh` refuses without it, and `post`
  refuses a review whose `## Independent review of <hash>` heading is not the current head, unless only `main` was merged in since. The reviewer posts its own
  review, briefed to do so, and the fixes are reviewed and get their own posted verdict on the new head: the author
  never writes one (the `review` skill). Documentation-only and agent-rules pull requests are exempt.
- Anything a pull request did not try by hand goes in its "Not verified" section, one bullet per item, in words a
  player can act on (device, input, second player); `tools/playtest-list.sh` gathers those from the pull requests
  merged since the last published release, or since a time with `--since`. The daily play-test (the `playtest` skill) starts from that list; it is never sent to the owner as things to test.
