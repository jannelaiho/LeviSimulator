# Contributing

Thanks for taking a look. Bug reports, ideas and pull requests are welcome.

## Reporting a bug

Open an issue with:

- what you did and what happened
- your browser and device (desktop or phone)
- a screenshot or short clip, if you can

## Creating an issue with the GitHub CLI

Use `tools/create_issue.sh` to create a repository issue with one of its required types:

```sh
tools/create_issue.sh --confirm --type Feature --title "Add a feature" --body "Describe what players should be able to do."
```

Types are `Bug`, `Feature`, and `Task`. To also add the issue to a GitHub Project, pass its owner and project number.
Project workflows manage later status transitions. Project placement is optional because contributors may not
have access to the maintainers' project:

```sh
tools/create_issue.sh --confirm --type Task --title "Update the guide" --project OWNER/1
```

The Levi Simulator project has enabled built-in workflows including `Item added to project`, `Item closed`,
`Pull request linked to issue`, and `Pull request merged`. Let those workflows manage the `Status` field, except
for the start-work checkpoint below.

The script requires an authenticated GitHub CLI (`gh auth login`). Project placement also requires access to
that project and the `project` scope (`gh auth refresh --hostname github.com --scopes project`). Use
`--body-file PATH` instead of `--body` for a longer description.

Run `tools/tests/run.sh` to test the contributor helpers without making GitHub changes.

## Making a change

Before starting work on a tracked issue, check its status in the
[Levi Simulator project](https://github.com/users/jannelaiho/projects/1). Move it from **Todo** to
**In Progress** on the board, or run:

```sh
gh project item-edit 1 --owner jannelaiho \
  --url https://github.com/jannelaiho/LeviSimulator/issues/ISSUE_NUMBER \
  --field "Status" --value "In Progress"
```

Replace `ISSUE_NUMBER` with the issue number. If it is already **In Progress**, leave it there; do not move an
issue back from a later status. If the issue is not on the project or you cannot update it, report the problem
instead of silently leaving the board unchanged. Project access and the `project` scope are required for the CLI.

1. Fork the repo and create a branch.
2. Run the game locally (see the [README](README.md#running-locally)).
3. Run `npm install` in `game/` to install dependencies and the repository's Git commit-message hook. The hook rejects AI or agent attribution trailers; CI checks pull request commits too.
4. Keep the change focused: one fix or feature per pull request.
5. Follow the [coding conventions](CONVENTIONS.md).
6. Before opening the pull request, run `tools/check.sh`. It formats and checks the code, type-checks the client and
   Worker, builds the game, runs unit tests and tests the contributor helpers.
   The check, e2e and release helpers run `npm ci` from the lockfile if game dependencies are missing, including
   in fresh worktrees; this requires network access.
7. While the branch is in review, run only the end-to-end test(s) of the feature it changes:
   `tools/run-e2e.sh --tests 'TEST_NAME_REGEX'`. For a reviewed batch, run
   `tools/run-e2e.sh --affected` once on the combined head; if it reports `FULL`, pass `--full-selection` for the
   changed files' tests. The script adds the smoke set, starts an isolated local Worker and uses the browser gate.
8. Prepare the pull request body from `.github/pull_request_template.md` in a temporary file outside the checkout,
   identify the issue it addresses, then use
   `tools/open-pr.sh --confirm --repo jannelaiho/LeviSimulator --issue NUMBER --title TITLE --body-file PATH`
   to push the clean branch and open it. The helper adds `Closes #NUMBER` to link the issue. Use
   `--relation related` when the PR is related to, but does not complete, the issue. For a fork, keep `origin`
   pointed at the fork, set `--repo` to this upstream repository, and set `--head-owner` to the fork owner; it
   defaults to your GitHub login. Never open a PR without an issue. To push later commits or update the PR body, use
   `tools/update-pr.sh PR --confirm --repo jannelaiho/LeviSimulator --push --body-file PATH --issue NUMBER`.
9. Request independent review with `tools/review-pr.sh handoff PR --repo jannelaiho/LeviSimulator`. The reviewer inspects the exact head and makes
   the judgment. On a follow-up, the handoff automatically names the prior reviewed commit and scopes the
   review to that delta while rechecking unresolved blocking findings. To post their completed COMMENT review JSON, they use
   `tools/review-pr.sh post PR --repo jannelaiho/LeviSimulator --review-file PATH --confirm`.
10. Stack one to three reviewed PR worktrees once with
   `tools/prepare-merge-batch.sh --repo jannelaiho/LeviSimulator --confirm PR:WORKTREE ...`.
   It first verifies each original head's independent no-blocking review, rebases in argument order, stops on
   conflicts, and prints the one T0 and T1b command set for the combined head. Push the resulting branches with
   `--force-with-lease`; a base-only rebase keeps the existing review valid because the merge helper verifies
   that its patch is unchanged.
11. After the review has no blocking findings and the combined batch e2e tests pass, merge with
   `tools/merge-pr.sh PR --worktree PATH --reviewed-sha SHA --batch-e2e-passed --confirm`. For a Markdown-only,
   `.claude/` or `docs/` pull request, use `--docs-only` instead of `--batch-e2e-passed`. It fast-forwards `main`
   and removes the upstream branch, worktree and local branch. Fork branches are left for their owner to clean up.
   If the preparation helper rebased a reviewed branch, use the `--rebased-after-review` flag it prints.
   Run it from the target repository checkout. If an independent agent posted under a contributor's account,
   verify its independence, ensure the review body includes `Independent agent review:` and pass
   `--same-account-agent-review`. The helper cannot verify agent independence automatically. Merge when these
   requirements are met without waiting for a separate go-ahead.
12. For screenshots, use `tools/pr-assets.sh --confirm BRANCH FILE...`; it publishes only to `pr-assets`.
    `tools/release.sh` runs the release preflight. Draft release notes are maintained automatically by the
    repository workflow.

The code was reformatted once by Biome in a single commit, listed in `.git-blame-ignore-revs`. Run
`git config blame.ignoreRevsFile .git-blame-ignore-revs` once so `git blame` looks past it; GitHub already does.

## Open pull requests keep moving

An open pull request always has active work: checks running, a review in progress, a fix underway, or a named
blocker written in the pull request. Opening it is not the end of the task. Author or reviewer, if you see an open
pull request with none of these, take the next step or say what blocks it.

## Ground rules for content

- **Parody names only.** Bars, brands, songs, artists and characters must be made up. Don't use real celebrities, real songs or real business names.
- **Free assets only.** Any model, texture or sound you add must be CC0 or your own work. Note its source and licence in your pull request.
- **No API keys or secrets** in commits. `.env` is gitignored for a reason.
- **Keep the HUD minimal** and effects realistic rather than cartoonish.

By contributing, you agree that your contribution is released under the [MIT License](LICENSE).
