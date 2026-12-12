# Levi Simulator: rules for AI agents

These rules apply to every AI coding agent working in this repository, whoever runs it (`AGENTS.md` is this
file). The owner's own hand-made commits are not held to them. They are reviewed like code: change them with a
pull request. People should read [CONTRIBUTING.md](CONTRIBUTING.md) and the [README](README.md) first.

A task is done only after it has gone through this workflow and its changes are merged to `main`.

## The project

A comedic multiplayer browser game set in the real village of Sirkka and the Levi fell in Finnish Lapland.

| Path | What it is |
|---|---|
| `game/src` | The client: three.js, TypeScript, built with Vite. `main.ts` only calls the stages in `boot/` |
| `game/worker` | The server: a Cloudflare Worker with Durable Objects (`room.ts`, `feed.ts`, `scores.ts`, `stats.ts`) |
| `game/tests` | Unit tests (`*-unit.mjs`), the live header check (`headers.mjs`) and the Playwright suite (`e2e/`) |
| `game/public/world` | Generated world data. Never edit by hand; change the tool that writes it |
| `tools` | The Python world-data pipeline and reusable contributor commands |
| `data/raw` | Downloaded map data. Not in git |

Contributor workflows have human- and agent-runnable commands in `tools/`, documented in
[CONTRIBUTING.md](CONTRIBUTING.md); use those scripts rather than duplicating their logic. Any external write
requires its script's `--confirm` flag. Project board status is moved by the `Sync board status` workflow alone; never
edit it by hand. Pull request helpers accept the canonical target repository
explicitly, so contributors can push from a fork without targeting their fork's main branch.

**Before changing code read [docs/agent-code-notes.md](docs/agent-code-notes.md)** (simulation vs rendering,
coordinates, ground height, controls, debug handles, how features register) and
[CONVENTIONS.md](CONVENTIONS.md). The rules agents break most often:

- **The wire protocol** (`game/src/net/protocol.ts`, validated in `game/worker/room.ts`) must keep working with the
  previous client and server: add capability bits or optional trailing fields; never renumber or reuse.
- **Ids are stable.** Venue, lift, piste, road and spawn ids are referenced by saves and other players: append, never renumber.
- **A new feature is a `*.feature.ts` file** found automatically; do not add construction or per-frame calls to `main.ts` or `boot/`.
  Keep edits to the shared files (`main.ts`, `net/index.ts`, `ui/screens.ts`, `sim/types.ts`) small and additive.
- Comments explain why and carry **no feature tags** such as `(loot)`; nothing is allocated in code that runs every frame.

## Never do these

- **Never publish a release or deploy on your own initiative.** No `wrangler deploy` or `gh release create`.
  A release needs an explicit go-ahead in the current session; one go-ahead does not cover the next release.
  When asked to release, follow the `release` skill.
- **Never read, print, copy or commit secrets.** That means `.env`, `.dev.vars` and the values of the
  production Worker's secrets. You may refer to a secret by name. Do not call Cloudflare account APIs.
- **Never call the National Land Survey (NLS) API or run `tools/fetch_nls.py`.** That data was fetched once and
  is reused from `data/raw`. Rebuilding world data from `data/raw` is fine.
- **Never use real names for made-up things.** Bars, brands, songs, artists and characters are parodies; no
  real celebrities, logos or artwork. Real street names, piste numbers and place names are geography and are
  allowed. A reference photo is for shapes and colours only; copy nothing from it.
- **Never add an asset that is not CC0 or made for this project.** State its source and licence in the pull request.
- **Never add a cost.** Hosting and services stay on free plans.
- **Never record or store voice.** Voice chat is relayed only, and the microphone opens only when the player acts.
- **Never send a contributor's name, email or other personal details to an outside service.**
- **Never rewrite published history** (`main`, release tags) and never run broad process kills such as
  `pkill node`; stop only what you started.

## How work flows

1. **One issue, one task, one branch, one pull request.** Every piece of work has an issue before it starts,
   including work asked for in a chat message and work that never becomes a pull request (a release, a plan):
   search for an open one first, otherwise file it yourself without being asked, assign it so the board shows it
   as In Progress, and close it with the pull request (`Closes #N`) or a comment naming the result. A pull request that is only one slice of an epic uses `--relation related`
   (`Related to #N`) so the epic stays open. Never open a
   pull request without a linked issue; Dependabot's pull requests are the exception. Every issue you file has a type (Bug, Feature or Task) and a
   Priority (urgent, high, medium or low): create it with `tools/create_issue.sh --assignee @me`, which requires both, sets
   the issue's Priority field (not a label; change it later with `tools/set_priority.sh`) and assigns it.
   An issue picked up without a `## Spec` section gets one first (the `spec` skill), so the work starts from a
   goal, acceptance checks and likely files rather than a title.
   Before starting, fetch the canonical repository's `main`: use `origin` when it points to this repository, or
   `upstream` when `origin` points to your fork. Create the task branch from that remote's latest `main`, not a
   potentially stale local `main`; rebase an existing task branch onto that latest commit before making changes.
   Use branch names `feat/…`, `fix/…`, `test/…`, `docs/…`, `chore/…`. A cloud agent session that may push only
   its own `claude/…` branch uses that branch; its commits and pull request title carry the type. Work in a git worktree when other work
   is going on in the same checkout. Finished work is committed and pushed; it is never left uncommitted in a
   working tree. Assigning the issue and linking the pull request with `Closes #N` is all the board needs; report a
   failed `Sync board status` run.
   The board shows In Progress for any open assigned issue, so when your session ends or parks without closing an issue
   (the rest of an epic, an abandoned task), unassign it with `gh api -X DELETE repos/OWNER/REPO/issues/N/assignees -f 'assignees[]=LOGIN'`.
   The workflow only runs for events in the repository's Actions policy (Settings > Actions > Policies, Restrict events);
   a workflow that uses a new trigger needs it added there by the owner.
2. **Unfinished features go behind a flag**: an `…_ENABLED` constant in `game/src/flags.ts`, off by default.
   `main` must always be releasable. Do not flip another feature's flag in your branch; to try one, override it
   for your build (`VITE_FLAGS=<name> npx vite build`, or `?flags=<name>` on the dev server) instead of editing the file.
   A finished feature ships switched on. A feature branch ends with a commit that only flips its own flag, once
   the branch is reviewed and its tests pass with the flag on. A flag stays off only when something concrete
   makes the feature unfit to ship, and the pull request says what is missing.
3. **Commits are atomic:** one feature or fix each, and the tree type-checks at every commit.
4. **Commit messages** are `type: summary` with `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`,
   `build` or `ci`. No scope in brackets, lower-case imperative, and the subject names what it is about, for
   example `fix: keep the camera free when standing on a roof or a car`. No body explaining the reasoning,
   no "release" wording, and **no AI attribution**: no `Co-Authored-By` line and no "generated with" footer,
   in commits or pull requests. In a cloud session the GitHub proxy appends a "Generated by Claude Code" footer to every pull request body and review written
   through `gh api`; leave it, the merge removes it. Before every commit, inspect the complete proposed commit message and remove
   any `Co-authored-by` trailer that names Copilot, ChatGPT, Claude, Codex or any other AI agent. Do not run the
   commit command until no such trailer remains. **No agent is ever a commit's author or committer:** commit as
   the person you work for, with their GitHub noreply address `<id>+<login>@users.noreply.github.com`. A cloud
   session's default identity is `Claude <noreply@anthropic.com>`, and a rebase, cherry-pick or amend makes the
   configured identity the committer even when the commit was made with `git -c`. So set it for the checkout once,
   before the first commit: the SessionStart hook runs `tools/set-git-identity.sh`, which does this from
   `gh api user` and prints the identity it set. If it printed an error, run `git config user.name "<their name>"`
   and `git config user.email <id>+<login>@users.noreply.github.com` yourself.
5. **The pull request carries its issue and evidence** (see below). Open it, push to it and change its title or
   body only with `tools/open-pr.sh`, which keeps the `Closes #N` line the merge needs. Open it as a draft while the work is in
   progress, and mark it ready for review once the review has no blocking findings and T1 has passed on the final head. Then
   merge it by squash (see the `integrate` skill) without waiting for another go-ahead: add the
   `ready to merge` label, and the "Merge when ready" workflow checks the review and the ticked `npm run test:pr`
   box and squash-merges it into `main`: one commit per pull request, titled with the pull request title plus ` (#N)`, no body
   and no trailers, so the pull request title must be a `type: summary` commit subject. A pull request that changes `.github/workflows/` is merged by the owner instead, in a daily
   batch (see [docs/agent-pull-requests.md](docs/agent-pull-requests.md)).
   Never use the merge or rebase button, and merge only through the label or `tools/merge-pr.sh`, never `gh pr merge`.
6. **Code is reviewed by someone who did not write it.** Before a pull request that changes code is merged,
   a person or an agent with no part in writing it reviews the head commit (the `review` skill) and posts a
   review on the pull request: findings on the lines they concern, and a short verdict. An agent that authored
   the change must delegate this review to an independent review agent; it must not review its own work or stop
   at saying another reviewer is needed. Blocking findings are fixed and the fix is reviewed again. Pull requests
   that change only documentation or agent rules are exempt.
   Details, and the rules for keeping pull requests moving, are in
   [docs/agent-pull-requests.md](docs/agent-pull-requests.md). In short: an open pull request always has active work
   (checks running, a review in progress, a fix underway, or a named blocker written in it), so before ending a
   session list the open pull requests and act on any that has none.
7. **Branches do not linger.** An upstream branch is deleted, locally and remotely, as soon as it is merged, and
   so is its worktree. A fork branch is left to its owner or GitHub's automatic cleanup. A branch with no commits
   for two weeks is either finished or deleted; say which in the pull request or to its owner. `pr-assets` is the
   one permanent branch besides `main`.
8. **Decide and keep going.** When you are fairly sure which option is right, take it, say which you took and why,
   and carry on; do not wait for the owner on choices a reviewer can check and a later commit can undo. Ask the owner
   only about a step that cannot be undone or reaches outside the repository (a release, a workflow merge, rewriting
   history, a message to someone), or a choice that changes what the task is for. Ask once, with your recommended
   answer, and work on that answer while you wait unless the step is irreversible. If the owner does not answer,
   park the task and pick up other work.

## The game's house rules

- **Minimal HUD.** No new panels, toasts, chat clutter or Help rows without the owner's say-so. Reuse the
  existing prompt line; standing prompts show for a few seconds and fade.
- **Effects are realistic,** not cartoonish. The humour is in what happens, not in the rendering.
- **Touch is a first-class input.** Anything reachable by key needs a touch route, and touch buttons must
  step aside when a menu or the phone is open.
- **Low graphics is a real tier.** Say what a visual change costs there (triangles, draw calls, texture memory).

## Checks before a pull request merges

Full rules, tiers and the smoke set: [docs/agent-testing.md](docs/agent-testing.md). The ones agents break:

- While iterating run only the tests your change affects (`tools/run-e2e.sh --tests '<regex>'`). Open a draft, get
  the independent review, then run `npm run test:pr` from `game/` **once**, on the head you mean to merge, after
  rebasing onto latest `main`. A code change after that run makes it stale; a base-only rebase does not. It runs T0
  (format, check, both type-checks, build, unit tests) and the affected E2E tests plus smoke, about 10 minutes.
  A change with no game code runs no E2E test. Format only with `npm run format` (Biome), never Prettier.
- **Never end your turn, or reply, while `test:pr` runs:** a run left going is stopped with the session and lost.
  Run it in the foreground, output to a log (`npm run test:pr > /tmp/test-pr.log 2>&1`, shell timeout 600000 ms);
  if the shell times out first, wait on the log in the foreground again (the command is in docs/agent-testing.md)
  until it prints `test:pr: PASSED` or a failure. Runs never overlap.
- Tests press the real keys or touch controls and the prompt, never call feature code directly. If your change
  alters behaviour a test asserts, update the test in the same pull request.
- **Flaky tests are deleted, not quarantined**, in their own pull request. `game/tests/e2e/known-failures.txt`
  lists only deterministic failures on `main`, each with an open issue; do not rerun `main` to check them.
- A test failing for a reason unrelated to your change: say so with the output; never delete or weaken it in an
  unrelated pull request and never retry it until it passes.
- `PASSED ON RETRY` (a test failed in the pool and passed alone) lets you tick the box. List each such test in the
  pull request with its first failing check and an open issue (Bug, Priority medium).
- Start every script that opens a browser through the gate: `sh tests/e2e/gate.sh node my-look.mjs`. Use `&lowgfx=1`
  unless judging looks, and close every browser you open.
- Wait on a process id or a log marker with a time limit; never loop on `pgrep -f`.

The pull request template has every heading to fill in; what a pull request must say (screenshots on `pr-assets`,
linked code, what you did not verify, release-note lines) is in [docs/agent-pull-requests.md](docs/agent-pull-requests.md).
`main` is released by a person publishing a GitHub Release (see the `release` skill).

## Skills

Procedures that are too long for this file live in `.claude/skills/` and load when their task comes up: `e2e` (run
tests, explain a failure), `review`, `release`, `integrate` (merge reviewed pull requests), `switch-on` (ship a
feature behind a flag), `look` (screenshots and frame measurements), `spec` (turn a thin issue into a spec before
work starts).
