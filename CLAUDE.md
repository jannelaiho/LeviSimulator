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
requires its script's `--confirm` flag.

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

1. **One issue, one task, one branch, one pull request.** Every piece of work has an issue before it starts (search
   for an open one, else file it yourself with `tools/create_issue.sh --assignee @me`, which requires a type and a
   Priority). The pull request closes it with `Closes #N` (`--relation related` for one slice of an epic); never open
   one without a linked issue, and name an issue in words, not by number alone. Branch from the canonical remote's latest `main` as `feat/…`, `fix/…`, `test/…`,
   `docs/…` or `chore/…` (a cloud session that may push only `claude/…` uses that branch). Finished work is pushed,
   never left in a working tree. Issues without a `## Spec` get one first (the `spec` skill). The board moves
   itself; never edit it by hand. Details: [docs/agent-workflow.md](docs/agent-workflow.md). **Fewer tool calls:** batch
   independent calls, block on long runs instead of polling, filter logs (same file).
2. **Unfinished features go behind a flag**: an `…_ENABLED` constant in `game/src/flags.ts`, off by default.
   `main` must always be releasable. Do not flip another feature's flag in your branch; to try one, override it
   for your build (`VITE_FLAGS=<name> npx vite build`, or `?flags=<name>` on the dev server) instead of editing the file.
   A finished feature ships switched on. A feature branch ends with a commit that only flips its own flag, once
   the branch is reviewed and its tests pass with the flag on. A flag stays off only when something concrete
   makes the feature unfit to ship, and the pull request says what is missing.
3. **Commits are atomic:** one feature or fix each, and the tree type-checks at every commit.
4. **Commits** are `type: summary` (`feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `build`, `ci`), no
   scope, lower-case imperative, no body. **No AI attribution** (no `Co-Authored-By`, no "generated with"), and **no
   agent is ever author or committer**: commit as the person you work for with their noreply address, which the
   SessionStart hook sets with `tools/set-git-identity.sh` (that hook only runs when the session starts inside the
   repository: if `git config user.email` is not the person's noreply address, run the script yourself first). Details:
   [docs/agent-workflow.md](docs/agent-workflow.md).
5. **The pull request carries its issue and evidence.** Open it as a draft, and push to it or change its title or body
   only with `tools/open-pr.sh`, which keeps the `Closes #N` line the merge needs (a plain `git push` to the
   branch is not enough: use the tool again to update it). Once a review with no blocking findings is **posted on the
   pull request** with `tools/review-pr.sh post` and T1 has passed on the final head (test:pr posts its record on the pull request), run
   `tools/ship-pr.sh N --confirm`: it marks it ready, adds the `ready to merge` label and waits for the workflow, which
   squash-merges it as one commit titled with the pull request title plus ` (#N)`, so the title must be a
   `type: summary` subject. Merge only that way or with `tools/merge-pr.sh`, never `gh pr merge` or the merge or
   rebase button, and without waiting for another go-ahead (see the `integrate` skill). A pull request that changes
   `.github/workflows/` is merged by the owner in a daily batch.
6. **Code is reviewed by someone who did not write it**, with the `review` skill, before it is merged. An authoring
   agent delegates to an independent review agent and never reviews its own work. Fix blocking findings and review the
   fix. A review counts only once it is posted on the pull request with `tools/review-pr.sh post` (it must carry the
   lines `Verdict: no blocking findings` and `Independent agent review: …`); `ship-pr.sh` refuses without it, and `post` refuses a review whose `## Independent review of <hash>` heading is not the current head. The
   reviewer writes the review but does not post it: the author posts it. Documentation-only and agent-rules pull
   requests are exempt. An open pull request always has active work or a
   named blocker written in it, so before ending a session list the open pull requests and act on any that has none.
   Details: [docs/agent-pull-requests.md](docs/agent-pull-requests.md).
7. **Branches do not linger.** The `delete-merged-branch` workflow deletes the remote branch when its pull request merges; do not delete it yourself or report it. Remove your own local worktree. A branch with no
   commits for two weeks is finished or deleted; say which. `pr-assets` is the one permanent branch besides `main`.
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
  rebasing onto latest `main`; a code change after it makes it stale, a base-only rebase does not. Format only with
  `npm run format` (Biome), never Prettier.
- **Never end your turn, or reply, while `test:pr` runs:** the run is stopped with the session and lost. Run it in
  the foreground with output to a log and wait on that log (command in docs/agent-testing.md). Runs never overlap.
- **E2E tests cover only critical player flows** (boot and spawn, core controls on desktop and touch, lifts and skiing,
  saving, money, multiplayer; the list is in docs/agent-testing.md). A new feature gets unit tests, not a new
  E2E script, unless it changes one of those flows.
- Tests press the real keys or touch controls, never call feature code directly; update a test your change affects
  in the same pull request.
- **Flaky tests are deleted, not quarantined**, in their own pull request. `game/tests/e2e/known-failures.txt`
  lists only deterministic failures on `main`, each with an open issue.
- A test failing for a reason unrelated to your change: say so with the output; never delete, weaken or retry it
  until it passes in an unrelated pull request. Pass-on-retry, browser-script gate and process-wait rules are in
  docs/agent-testing.md.

The pull request template has every heading to fill in; what a pull request must say (screenshots on `pr-assets`,
linked code, what you did not verify, release-note lines) is in [docs/agent-pull-requests.md](docs/agent-pull-requests.md).
`main` is released by a person publishing a GitHub Release (see the `release` skill).
Anything a pull request did not try by hand goes in its "Not verified" section, one bullet per item, in words a
player can act on (device, input, second player); `tools/playtest-list.sh` gathers those from the pull requests
merged since the last published release. When the owner releases, the coordinator posts that list to them.

## Installed plugins

Use these where they fit; the repo's own tools stay the way to do the work, the plugins add the method:

- **Review:** the `review` skill runs the `pr-review-toolkit` code-reviewer (Opus), plus silent-failure-hunter and
  pr-test-analyzer only on risky PRs; its posted review is what the merge gate reads.
- **UI, HUD and visual work:** load `frontend-design` first, then keep to the house rules above.
- **Launching the game and screenshots:** the `run` skill, backed by the `look` skill (`look.mjs`).
- **Editing this file or `AGENTS.md`:** use `claude-md-management` (`revise-claude-md`, `claude-md-improver`).
- **Worker, Durable Object and wrangler work:** the `cloudflare` skills (`durable-objects`, `workers-best-practices`, `wrangler`).
