---
name: spec
description: Turn a thin GitHub issue into a clear spec (goal, acceptance checks, likely files, tests, open questions, size) before anyone starts work on it. Use when asked to spec, refine or triage an issue, or before starting a thread on an issue that has no spec yet.
model: sonnet
---

# Writing a spec for an issue

A thread that starts from a clear spec asks fewer questions and finishes sooner. You write the spec; you do not
start the work. Specs are cheap: search with a Haiku subagent, and spend no more than a few
minutes on one issue.

## When an issue needs a spec

- It has no `## Spec` section in its body.
- It is open and not yet being worked on (an assignee with an open pull request owns the scope). The thread
  that is about to start on an issue may spec it first.
- It is not an epic or a plan tracker. For those, spec the child issues instead.

## Steps

1. Read the issue and its comments (`gh api repos/{owner}/{repo}/issues/N` and `.../comments`). Keep the
   author's words: you add a section, you never rewrite what they wrote.
2. Find where the change lands. Search the code for the names in the issue; read
   [docs/agent-code-notes.md](../../../docs/agent-code-notes.md) for how features register. Note the
   `*.feature.ts` file to add or change, and whether it needs a flag in `game/src/flags.ts`.
3. Find the tests: the unit test to add or extend (`game/tests/*-unit.mjs`), and what
   the `// covers:` header lines of the E2E scripts (`game/tests/e2e/tests/`) map the likely files to.
4. Decide what you can. Pick the option a careful contributor would pick, following CLAUDE.md and the house
   rules (minimal HUD, touch route, low-graphics cost, parody names). Leave as an open question only what
   changes the goal or cannot be undone, and give your recommended answer with it.
5. Check what the spec says about the code before somebody builds on it. Behind each claim about how something works
   now, link the line of code (a GitHub link with `#L`, at a commit). Where content goes into a list, table or file,
   name that file, or say that none exists yet. A spec that rests on one measurement says so, and measuring again is
   its first step.
6. Append the spec to the issue body (`gh api -X PATCH repos/{owner}/{repo}/issues/N -F body=@file`), in this shape:

```markdown
## Spec

**Goal:** one or two sentences on what a player (or contributor) gets.

**Acceptance checks**
- [ ] Observable result, each one testable.

**Approach:** the way to do it, in one or two sentences. When the issue lists options, pick one and say why.

**Likely files:** `game/src/...` (why), new `game/src/.../x.feature.ts`; flag `X_ENABLED` (yes/no).

**Tests:** unit `game/tests/x-unit.mjs` (add/extend); E2E picked by test:affected: `name`, `name`.

**Risk:** none, or the area (wire protocol, saved ids, worker, workflows, release) and what to watch.

**Size:** S (under an hour), M (a few hours) or L (split it: list the child issues).

**Open questions** (recommended answer first)
- Question? Recommended: answer, because reason.
```

   A fault that only players in a tab still open on an older version see is not "nothing to build" because the old
   client cannot be changed. First name what the new clients or the server send or do that the old one mishandles, and
   say whether the new side can hold that back from those players or tell the versions apart: `KNOWS_SLOT` in
   `game/src/net/protocol.ts` carries flags for what a player's version understands and has room for more bits
   (`KNOWS_LIFT` was the first). Settle on waiting for the old tabs to close only when neither is possible, and say why.
7. If the type or Priority looks wrong, say so in the spec's Risk line; do not change them yourself.
8. Report back to whoever asked, in one line per issue: the issue in plain words, its size, the approach, and any
   open question. Open questions for the owner go on a decision card (in a cloud thread the
   `request_decision` tool: two to four options, one recommended, a last "Other" option; where you have no such tool, ask
   with the same shape in a message), never as plain prose.
