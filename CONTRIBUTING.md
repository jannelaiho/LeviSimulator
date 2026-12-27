# Contributing

Thanks for taking a look. Bug reports, ideas and pull requests are welcome. This page is the whole path for an
outside contributor, with or without an AI agent of your own. How the maintainers run the repository is in
[docs/maintainer-workflow.md](docs/maintainer-workflow.md); you do not need it.

## Reporting a bug

Open an issue with:

- what you did and what happened
- your browser and device (desktop or phone)
- a screenshot or short clip, if you can

## Contributing a change

1. **Run the game** ([README: Run locally](README.md#run-locally)). Open an issue that says what you want to change, or
   comment on an existing one, so we can agree before you build. A small fix may go straight to a pull request.
2. **Fork the repository** and clone your fork. Add the original as `upstream` so tools and agents read and file
   issues in the right repository (a fork has no issues of its own):
   `git remote add upstream https://github.com/jannelaiho/LeviSimulator.git`. Branch from the latest upstream `main`
   (`tools/start-branch.sh <branch>` does it) as `feat/…`, `fix/…`, `test/…`, `docs/…` or `chore/…`, and keep one change per pull request.
3. **Check it** from `game/`: `npm run format`, `npm run check` and `npm run test:unit`, and the end-to-end test closest to
   your change if you can (`tools/run-e2e.sh --tests '<regex>'`). Follow [CONVENTIONS.md](CONVENTIONS.md). Unfinished work goes
   behind an `…_ENABLED` flag in `game/src/flags.ts`, off by default.
4. **Commit as yourself.** Your own name and email (a GitHub noreply address is fine). Message format:
   `type: summary`, lower-case imperative, no scope, no body. No `Co-authored-by` trailers, no "generated with" lines, and
   no agent as author or committer: the merge checks refuse them (tell your agent to turn its commit attribution off).
5. **Open a pull request** from your fork against `main` and fill in the template. Say which issue it closes
   (`Closes #N`), or `Related to #N` for one slice of a larger one. Every pull request needs one, so open an
   issue first when there is none. List what you did not try by hand under "Not verified".

A maintainer then reviews the change, runs the full test gate and squash-merges it: `main` gets one commit per pull
request, titled with the pull request title and its number. Pull requests from forks are never merged automatically:
the owner approves each one first, and it is tested and reviewed in a sandbox without credentials. You do not need to
run the full gate, add labels or touch the board. Please be patient: review happens on the maintainers' schedule.

## Using your own Claude Code (or another agent)

Read [CLAUDE.md](CLAUDE.md) (also `AGENTS.md`) and [docs/agent-code-notes.md](docs/agent-code-notes.md) before changing code.
Those files describe the maintainers' pipeline, so apply them to your role. `tools/role.sh` prints it; the session-start hook
prints it for you too.

- **contributor** (a fork, no write access; the default for newcomers): work from your fork as above and **stop at a ready
  pull request**. Do not run the merge, release or board tools (`ship-pr.sh`, `merge-pr.sh`, `release.sh`, `sync-board.sh`).
  Issue reads and filing (`tools/create_issue.sh`) target the upstream, so keep the `upstream` remote; the session-start
  hook sets `GH_REPO` for gh when the checkout is a fork.
- **collaborator** (write access): you may push branches to the repository and open pull requests from them
  (`tools/open-pr.sh`), run `npm run test:pr`, and ask for a review. The merge gate and a maintainer decide the merge.
- **maintainer** (admin or maintain): the full flow in [docs/maintainer-workflow.md](docs/maintainer-workflow.md).

`.claude/settings.json` runs scripts when a Claude Code session starts: one restores the game's dependencies from
the lockfile (`npm ci`), `tools/set-git-identity.sh` sets the commit author in a cloud session to the GitHub account it works
for (it never replaces an identity you already set), and `tools/role.sh --hint` prints your role. They only change your
local checkout.

Run `tools/tests/run.sh` to test the helper scripts without making GitHub changes.

## Ground rules for content

- **Parody names only.** Bars, brands, songs, artists and characters must be made up. Don't use real celebrities, real songs or real business names.
- **Free assets only.** Any model, texture or sound you add must be CC0 or your own work. Note its source and licence in your pull request.
- **No API keys or secrets** in commits. `.env` is gitignored for a reason.
- **Keep the HUD minimal** and effects realistic rather than cartoonish.

By contributing, you agree that your contribution is released under the [MIT License](LICENSE).
