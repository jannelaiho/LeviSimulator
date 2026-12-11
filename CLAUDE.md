# Levi Simulator: rules for AI agents

These rules apply to every AI coding agent working in this repository, whoever runs it (`AGENTS.md` is this
file). The owner's own hand-made commits are not held to them. They are reviewed like
code: change them with a pull request. People should read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[README](README.md) first; this file adds what an agent needs to be told explicitly.

## Goal

A task is done only after it has gone through this workflow and its changes are merged to `main`.

## The project

A comedic multiplayer browser game set in the real village of Sirkka and the Levi fell in Finnish Lapland.

| Path | What it is |
|---|---|
| `game/src` | The client: three.js, TypeScript, built with Vite |
| `game/worker` | The server: a Cloudflare Worker with Durable Objects (`room.ts` per multiplayer room, `feed.ts`, `scores.ts`, `stats.ts`) |
| `game/tests` | Unit tests (`*-unit.mjs`), the live header check (`headers.mjs`) and the Playwright suite (`e2e/`) |
| `game/public/world` | Generated world data. Never edit by hand; change the tool that writes it |
| `tools` | The Python world-data pipeline and reusable contributor commands |
| `data/raw` | Downloaded map data. Not in git |

Contributor workflows have human- and agent-runnable commands in `tools/`, documented in
[CONTRIBUTING.md](CONTRIBUTING.md). Use those scripts as the implementation rather than duplicating their logic in
agent instructions. Any external write requires its script's `--confirm` flag. Project status is managed by the
enabled GitHub Project workflows, except for the start-work checkpoint in [CONTRIBUTING.md](CONTRIBUTING.md).
Pull request helpers accept the canonical target repository explicitly, so contributors can push from a fork
without targeting their fork's main branch.

Things to know before changing code:

- **Simulation and rendering are separate.** `game/src/sim` holds plain serialisable state, advanced on a fixed
  tick through a command queue. Rendering reads it and never writes it.
- **Coordinates.** `x = E − 409000`, `z = 7521000 − N` (ETRS-TM35FIN metres). Forward for a yaw is
  `(−sin yaw, −cos yaw)`.
- **Ground height.** `World.heightAt` includes the drawn road surface. Stand things on it; do not add your own offset.
- **Controls** are registered in `game/src/player/actions.ts`. Three rules pick the key: E acts on the world
  (talk, sit, open, ride, get off), Q uses what is in the hand (`game/src/sim/equipped.ts`), C is the skis. Every wheel slot, phone tile and menu entry has
  exactly one key (`game/src/ui/wheelKeys.ts`).
- **The wire protocol** is in `game/src/net/protocol.ts` and validated in `game/worker/room.ts`. Old clients
  stay connected for minutes after a deploy: a protocol change must keep working with the previous client and
  the previous server. Add capability bits or optional trailing fields; never renumber or reuse.
- **Ids are stable.** Venue, lift, piste, road and spawn ids in the world data are referenced by saves and by
  other players. Append; never renumber.
- **Characters only appear and disappear out of sight** (`unseen()` in `game/src/npc/common.ts`).
- **Debug handles** for tests live on `window.__levi` (state, commands, world, npcs and most systems),
  `window.__leviNet` and `window.__leviQuests`. They exist in dev builds and with `?debug` in the address.
- **Features register themselves.** A new feature is a `*.feature.ts` file in its own folder, found
  automatically ([game/src/features/README.md](game/src/features/README.md)). It gets the shared services
  through `AppContext`, lists what it must come after, and hooks into the frame, the prompt line and the debug
  handle. Do not add construction or per-frame calls for a new feature to `main.ts`.
- **Shared files.** `game/src/main.ts`, `net/index.ts`, `ui/screens.ts` and `sim/types.ts` are touched by most
  features. Keep edits there small and additive, and rebase often; never reformat or reorder them.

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
   as In Progress, and close it with the pull request (`Closes #N`) or a comment naming the result. Never open a
   pull request without a linked issue; Dependabot's pull requests are the exception. Every issue you file has a type (Bug, Feature or Task) and a
   Priority (urgent, high, medium or low): create it with `tools/create_issue.sh`, which requires both and sets the
   issue's Priority field (not a label; change it later with `tools/set_priority.sh`).
   Before starting, fetch the canonical repository's `main`: use `origin` when it points to this repository, or
   `upstream` when `origin` points to your fork. Create the task branch from that remote's latest `main`, not a
   potentially stale local `main`; rebase an existing task branch onto that latest commit before making changes.
   Use branch names `feat/…`, `fix/…`, `test/…`, `docs/…`, `chore/…`. A cloud agent session that may push only
   its own `claude/…` branch uses that branch; its commits and pull request title carry the type. Work in a git worktree when other work
   is going on in the same checkout. Finished work is committed and pushed; it is never left uncommitted in a
   working tree. Before starting work on a tracked issue, follow the start-work checkpoint in
   [CONTRIBUTING.md](CONTRIBUTING.md); report any failure to update its project status.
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
   in commits or pull requests. Before every commit, inspect the complete proposed commit message and remove
   any `Co-authored-by` trailer that names Copilot, ChatGPT, Claude, Codex or any other AI agent. Do not run the
   commit command until no such trailer remains. **No agent is ever a commit's author or committer:** commit as
   the person you work for, with their GitHub noreply address `<id>+<login>@users.noreply.github.com`. A cloud
   session's default identity is `Claude <noreply@anthropic.com>`, and a rebase, cherry-pick or amend makes the
   configured identity the committer even when the commit was made with `git -c`. So set it for the checkout once,
   before the first commit: the SessionStart hook runs `tools/set-git-identity.sh`, which does this from
   `gh api user` and prints the identity it set. If it printed an error, run `git config user.name "<their name>"`
   and `git config user.email <id>+<login>@users.noreply.github.com` yourself.
5. **The pull request carries its issue and evidence** (see below). Open it as a draft while the work is in
   progress, and mark it ready for review once T1 has passed and the review has no blocking findings. Then
   merge it by fast-forward (see the `integrate` skill) without waiting for another go-ahead: add the
   `ready to merge` label, and the "Merge when ready" workflow checks the review and the ticked `npm run test:pr`
   box and fast-forwards `main`. A pull request that changes `.github/workflows/` is merged by the owner instead.
   Never use the squash or merge button.
6. **Code is reviewed by someone who did not write it.** Before a pull request that changes code is merged,
   a person or an agent with no part in writing it reviews the head commit (the `review` skill) and posts a
   review on the pull request: findings on the lines they concern, and a short verdict. An agent that authored
   the change must delegate this review to an independent review agent; it must not review its own work or stop
   at saying another reviewer is needed. Blocking findings are fixed and the fix is reviewed again. Pull requests
   that change only documentation or agent rules are exempt.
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
7. **Branches do not linger.** An upstream branch is deleted, locally and remotely, as soon as it is merged, and
   so is its worktree. A fork branch is left to its owner or GitHub's automatic cleanup. A branch with no commits
   for two weeks is either finished or deleted; say which in the pull request or to its owner. `pr-assets` and
   `e2e-baseline` (written only by its workflow) are the permanent branches besides `main`.

## Coding conventions

[CONVENTIONS.md](CONVENTIONS.md) says how code here is written: where things go, TypeScript, performance,
the wire protocol, comments, naming, errors and tests. Read it before writing code. Two points agents get
wrong most often: comments explain why and carry **no feature tags** such as `(loot)`; and nothing is
allocated in code that runs every frame.

## The game's house rules

- **Minimal HUD.** No new panels, toasts, chat clutter or Help rows without the owner's say-so. Reuse the
  existing prompt line; standing prompts show for a few seconds and fade.
- **Effects are realistic,** not cartoonish. The humour is in what happens, not in the rendering.
- **Touch is a first-class input.** Anything reachable by key needs a touch route, and touch buttons must
  step aside when a menu or the phone is open.
- **Low graphics is a real tier.** Say what a visual change costs there (triangles, draw calls, texture memory).

## Checks before you open a pull request

Run `npm run test:pr` from `game/` before opening a pull request. It runs the T0 checks and contributor-helper
tests, then the affected E2E tests plus smoke:

```sh
cd game
npm run format
npm run check
npx tsc --noEmit -p .
npx tsc -p worker --noEmit
npm run build
npm run test:unit
```

The sequence above documents T0. `tools/run-e2e.sh --affected` is the browser half. The `e2e` skill has the
tier rules and failure procedure; [game/tests/e2e/README.md](game/tests/e2e/README.md) has every setting and
the list of tests.

Testing comes in four tiers. Each stage runs its tier once:

| Tier | What | When |
|---|---|---|
| T0 | format, check, both type-checks, build, unit tests | every code change; a release runs the same checks locally on the release commit |
| T1 | the affected e2e tests plus the smoke set | once per pull request, in parallel with independent review |
| T2 | the affected tests since the last release tag, the smoke set, then the live sanity check | each release |
| T3 | the full e2e suite | only when the owner asks for it |

- **The affected tests are picked for you:** `npm run test:affected` (or `npm run test:affected -- <tag>` for
  a release) prints the tests with the files that chose them and ends with the `ONLY=` value to run, `FULL`
  or `NONE`. The map is `tests/e2e/covers.json`; a file it does not know gets the smoke set, so add it there.
- **The smoke set** is `sanity|ios|touch|feed|social`. Shared files (`main.ts`, `net/index.ts`,
  `net/protocol.ts`, `sim/types.ts`, `ui/screens.ts`, `worker/room.ts`) get the smoke set plus at most a few
  fixed tests: `flow` and `timescale` for `main.ts`, `pvp` and `sledhill-mp` for the network and the room, and `reconnect` for the room.
- **Turning on a flag** runs that feature's tests, not the full suite.
- **A pull request has one E2E gate.** Run `npm run test:pr` from `game/` while independent review runs.
  A code change after that run invalidates T1. A base-only rebase keeps it.
- **A blocking review finding starts a short fix loop.** Fix and push, then run
  `npm run test:fix -- <reviewed-commit>`. It reruns T0 and only E2E tests mapped to the fix delta, without
  repeating smoke. The reviewer checks only the delta and its interaction
  with the earlier review.
- **The pull request gates run in parallel:** local T0/T1 and independent review. Once they pass for the same
  code, merge immediately. There is no merge-time or batch E2E stage.
- **The full suite is never run routinely:** not daily, not for the first release of the day, and not when the
  harness, the sim step or the world pipeline change. It runs only when the owner asks for it. When
  `npm run test:affected` answers `FULL`, run the tests whose files changed plus the smoke set, and say in the
  pull request that the full suite was not run.
- **One run per stage.** Do not run tests again to show they are stable. The runner runs a test that failed in
  the pool once more alone by itself. Failed in the pool and passed alone (`flaky:` in the summary): report it
  as flaky with its first run's output (`<test>.try1.log`); it gets fixed, it is not proven again. Run a test
  three times only when it failed alone.
- **Reviewers do not rerun tests.** They verify the recorded T0/T1 evidence.
- **Known failures on main** are listed in `game/tests/e2e/known-failures.txt`, each with its issue. The runner
  marks a test that failed only in listed checks as `known:`, and it does not fail the run. Do not rerun `main` to
  check a listed failure. For an unlisted failure, read the **baseline of `main`** instead of running `main`:
  `tools/run-e2e.sh` prints, after a failed run, which failed checks also fail there (the `e2e-baseline` branch,
  recorded on demand by `.github/workflows/e2e-baseline.yml`; with no baseline of a recent `main`, start the
  workflow as the `e2e` skill says and carry on). Run `main` yourself only when the failing test is not in the
  baseline; if a check fails on `main` too, file the issue and add the entry in its own pull request (the `e2e` skill).
- **If `main` moves after T1 passed,** rebase, verify the patch is unchanged and keep the result. Do not rerun
  E2E solely because the base moved. A conflict resolution that changes code invalidates T1.

If your change alters behaviour a test asserts, update the test in the same pull request. If a test fails for
a reason unrelated to your change, say so with the output; do not delete or weaken it, and do not retry it
until it passes. A test that also fails on `main` and has an open issue does not block the pull request: link the
issue next to the output and tick the `npm run test:pr` box. Such a failure belongs in `known-failures.txt`.

Headless browsers are heavy on this game, and several agents may share one machine:

- **Start every script that opens a browser through the gate:** `sh tests/e2e/gate.sh node my-look.mjs`. It
  waits for one of a few machine-wide slots. The suite runner counts as one script; give it 2 or 3 workers.
- Launch Chromium with `--use-angle=metal --ignore-gpu-blocklist --enable-gpu` on macOS; without them it
  renders on the CPU.
- Use `&lowgfx=1` unless you are judging looks. One browser per script; a multiplayer look opens its two or
  three clients in that one browser. Always close it, and check nothing of yours is left running.
- Test a frozen build (`npx vite build --outDir <your own directory>`), never a hot-reloading dev server and
  never another checkout's `dist`.
- Prove logic with a unit test where that shows the same thing.

**Waiting on background work:** wait on a process id (`while kill -0 $PID`) or a marker line in a log, always
with a time limit. Never loop on `pgrep -f <pattern>`: the loop's own command line matches the pattern and
it waits forever.

## What a pull request must say

The pull request template (`.github/pull_request_template.md`) has these headings; fill in every one.

- What changed, in plain language a player would understand.
- What you ran: the checks above, which e2e tests, and their results.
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

## Skills

Procedures that are too long for this file live in `.claude/skills/` and load when their task comes up:

| Skill | Use it when |
|---|---|
| `e2e` | Running end-to-end tests for a change, or working out why one failed |
| `review` | Asked to review a pull request or branch you did not write |
| `release` | Asked to publish a release |
| `integrate` | Merge one or more reviewed pull requests that are ready |
| `switch-on` | A feature behind an off flag is to ship |
| `look` | Taking screenshots or frame measurements of the game at chosen places |
