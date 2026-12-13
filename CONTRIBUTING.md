# Contributing

Thanks for taking a look. Bug reports, ideas and pull requests are welcome.

## Reporting a bug

Open an issue with:

- what you did and what happened
- your browser and device (desktop or phone)
- a screenshot or short clip, if you can

## Creating an issue with the GitHub CLI

Use `tools/create_issue.sh` to create a repository issue. Every issue has a type and a priority:

```sh
tools/create_issue.sh --confirm --type Feature --priority medium --title "Add a feature" --body "Describe what players should be able to do."
```

Types are `Bug`, `Feature`, and `Task`. Priorities are `urgent`, `high`, `medium` and `low`; the script sets the
issue's own `Priority` field, which the project board shows. To change an issue's priority, pick it in the issue's
sidebar or run `tools/set_priority.sh --confirm ISSUE high`. Add `--assignee @me` to assign the new issue to yourself
when you start on it at once. To also add the issue to a GitHub Project, pass its owner and project number.
Project workflows manage later status transitions. Project placement is optional because contributors may not
have access to the maintainers' project:

```sh
tools/create_issue.sh --confirm --type Task --priority low --title "Update the guide" --project OWNER/1
```

The `Sync board status` workflow (see below) manages the board's `Status` field; the project's own built-in
workflows may set it too, and the sync agrees with them.

The script requires an authenticated GitHub CLI (`gh auth login`). Project placement also requires access to
that project and the `project` scope (`gh auth refresh --hostname github.com --scopes project`). Use
`--body-file PATH` instead of `--body` for a longer description.

Run `tools/tests/run.sh` to test the contributor helpers without making GitHub changes.

## If you are not the maintainer

Most of "Making a change" below describes how the maintainer and their agents work: the project board, the
`ready to merge` label and the agent review format. You do not need any of that. As an outside contributor:

1. Open an issue that says what you want to change, or comment on an existing one, so we can agree before you build.
2. Fork the repository, create a branch, and make the change (see the [README](README.md#running-locally)).
3. Run `npm run format`, `npm run check` and `npm run test:unit` from `game/`, and the end-to-end test closest to your change if you can.
   `test:pr` also prints new unused code from `npm run unused` (knip, report only; baseline in `game/tests/unused-baseline.txt`). Drop a needless `export` rather than adding to the baseline.
4. Open a pull request from your fork against `main` and fill in the template. Say which issue it addresses.

The maintainer then runs `npm run test:pr`, has the change reviewed independently, and squash-merges it: `main` gets one commit per pull request, titled with the pull request title and its number. You
do not need to run the full gate, add labels or touch the board. Please be patient: review and merging happen on the
maintainer's schedule.

If you open the repository in Claude Code, `.claude/settings.json` runs two scripts when the session starts. One
restores the game's dependencies from the lockfile (`npm ci`). The other, `tools/set-git-identity.sh`, does
nothing on your own machine; in a Claude Code cloud session it sets the commit author to the GitHub account
that session works for. Both only change your local checkout.

## Making a change

Every piece of work starts from an issue, even a small fix asked for in passing or a task that ends without a pull
request, such as a release or a plan. Search the open issues first; if none covers the work, file one with
`tools/create_issue.sh` before you begin, so the project board shows everything that is under way.

Assign the issue to yourself before you start. The `Sync board status` workflow moves it on the
[Levi Simulator project](https://github.com/users/jannelaiho/projects/1) by itself: assigned → **In Progress**, a
pull request that closes it (`Closes #N`) → **In Review**, closed → **Done**. It adds the issue to the board if it is
missing, and a daily sweep repairs anything an event missed. Nobody edits the board by hand, and cloud agents cannot.
If the workflow run fails, it comments on the issue; report that. The workflow uses the `PROJECT_TOKEN` repository
secret: a classic token with the `project` scope, and while the repository is private also the `repo` scope.
`tools/sync-board.sh` is what it runs.

1. Fork the repo and create a branch.
2. Run the game locally (see the [README](README.md#running-locally)).
3. Keep the change focused: one fix or feature per pull request.
4. Follow the [coding conventions](CONVENTIONS.md).
5. After the independent review is clean, run `npm run test:pr` from `game/`. It runs T0, the affected end-to-end
   tests and the smoke set once for the pull request (a change outside the game runs only the checks it can
   affect). Until then run only the tests your change affects (`tools/run-e2e.sh --tests REGEX`). On a clean,
   committed head whose branch has an open pull request, a passing run comments a test:pr record there (the
   commit, its patch id and the selection); the merge needs it. A later run on the same patch and selection, such
   as after a rebase that left the patch alone, finds the record and skips (`--force` runs it anyway).
   `--log FILE` keeps the full output in FILE and prints only the stages and a summary.
   The check, e2e and release helpers run `npm ci` from the lockfile if game dependencies are missing, including
   in fresh worktrees; this requires network access.
6. A code change after the passing run invalidates T1. For a blocking review fix, run
   `npm run test:fix -- REVIEWED_SHA`: T0 runs again and only E2E tests mapped to the fix delta run, without
   the smoke set. When the newest test:pr record is for REVIEWED_SHA's patch, the fix run posts its own record
   for the new head; otherwise run the full `npm run test:pr`. A rebase-only change keeps the existing result.
7. Prepare the pull request body from `.github/pull_request_template.md` in a temporary file outside the checkout,
   identify the issue it addresses, then use (`REPO` is the upstream `OWNER/REPO`, from
   `gh repo view --json nameWithOwner --jq .nameWithOwner`)
   `tools/open-pr.sh --confirm --repo "$REPO" --issue NUMBER --title TITLE --body-file PATH`
   to push the clean branch and open it; add `--draft` while the work is in progress. The helper adds `Closes #NUMBER` below
   the attribution lines to link the issue (repeat `--issue` for more than one). Use
   `--relation related` when the PR is related to, but does not complete, the issue. For a fork, keep `origin`
   pointed at the fork, set `--repo` to this upstream repository, and set `--head-owner` to the fork owner; it
   defaults to your GitHub login. Never open a PR without an issue. A branch behind `main` is rebased first; on a
   conflict the rebase is aborted and the conflicting files are listed. `--no-rebase` pushes the branch as it is
   (a branch that is only behind `main` merges fine). Run the same command again to push later commits or to
   change the title or body: for an open PR every option but `--confirm` and `--repo` is optional, and a new body
   keeps the PR's `Closes #N` line. Never edit a PR body with a raw `gh api -X PATCH`, which drops that line.
8. Request independent review with `tools/review-pr.sh handoff PR --repo "$REPO"`. The reviewer inspects the exact head and makes
   the judgment. On a follow-up, the handoff automatically names the prior reviewed commit and scopes the
   review to that delta while rechecking unresolved blocking findings. A new head SHA alone does not need
   another reviewer: when commit metadata or ancestry changed but the reviewed patch did not, keep the existing
   review. To post their review (a Markdown summary, or JSON with findings on lines; see the `review` skill), they use
   `tools/review-pr.sh post PR --repo "$REPO" --review-file PATH --confirm`.
9. Once the local checks, independent review and the PR's T1 result are green for the same code, merge
   immediately; do not wait for a batch or repeat E2E at merge time. A base-only rebase keeps the review and
   local evidence when the patch is unchanged.
10. Run `tools/ship-pr.sh PR --confirm`: it marks the pull request ready for review, adds the `ready to merge`
   label and waits for the answer, ending with the merge or the reason it was refused. The "Merge when ready" workflow runs `tools/merge-ready-pr.sh`, which works out the arguments below
   from the pull request and merges it, or comments why not and removes the label. The workflow cannot merge a
   change to `.github/workflows/`; the owner merges those by hand. To merge by hand, use
   `tools/merge-pr.sh PR --repo OWNER/REPO --worktree PATH --reviewed-sha SHA --checks-passed --confirm`
   (the workflow passes the test:pr record's commit and patch id as `--tested-sha SHA --tested-patch ID` instead of
   `--checks-passed`). For a Markdown-only,
   `.claude/skills/` or `docs/` pull request, use `--docs-only` instead. It squash-merges into `main` (the commit is the pull request title plus ` (#N)`) and removes the
   upstream branch, worktree and local branch. Fork branches are left for their owner to clean up. If a reviewed
   branch was rebased without a conflict resolved by hand (the patch is unchanged, or only lines next to it
   changed on `main`), add `--rebased-after-review`. A branch that is only behind `main` needs no rebase,
   because GitHub builds the squash commit; a conflict is refused and needs a rebase by hand. Run it from the target repository checkout.
   If an independent agent posted under a contributor's account, verify its independence, ensure the review
   body includes `Independent agent review:` and pass `--same-account-agent-review`. The helpers use only
   GitHub's REST API, so they also work in sessions without GraphQL. Merge without waiting
   for a separate go-ahead.
11. For screenshots, use `tools/pr-assets.sh --confirm BRANCH FILE...`; it publishes only to `pr-assets`.
    `tools/release.sh` runs the release preflight. Draft release notes are maintained automatically by the
    repository workflow.
12. After adding or moving a slope webcam (`game/src/webcams/cams.ts`), render the link-preview stills in
    `game/public/webcams/` again: serve a fresh build with `./start-local-env.sh --built` and run
    `npm run webcam-stills -- http://127.0.0.1:8787` from `game/`.

The code was reformatted once by Biome in a single commit, listed in `.git-blame-ignore-revs`. Run
`git config blame.ignoreRevsFile .git-blame-ignore-revs` once so `git blame` looks past it; GitHub already does.

## Before a release: the playtest checklist

`tools/playtest-list.sh` prints what merged since the last published release and was not tried by hand, taken from
each pull request's "Not verified" section. Run it when the owner is about to release.

## Open pull requests keep moving

An open pull request always has active work: local checks running, a review in progress, a fix underway, or a named
blocker written in the pull request. Opening it is not the end of the task. Author or reviewer, if you see an open
pull request with none of these, take the next step or say what blocks it.

## Ground rules for content

- **Parody names only.** Bars, brands, songs, artists and characters must be made up. Don't use real celebrities, real songs or real business names.
- **Free assets only.** Any model, texture or sound you add must be CC0 or your own work. Note its source and licence in your pull request.
- **No API keys or secrets** in commits. `.env` is gitignored for a reason.
- **Keep the HUD minimal** and effects realistic rather than cartoonish.

By contributing, you agree that your contribution is released under the [MIT License](LICENSE).
