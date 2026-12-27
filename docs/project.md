# About this project

What is settled, so that no agent has to ask again. This page is public: private words and details stay in the agents'
private memory. How the work is done is in [CLAUDE.md](../CLAUDE.md).

- **Goal:** a funny multiplayer game set in the real Levi and Sirkka that is worth opening again with friends.
- **It leaves out on purpose:** real brands, artists and celebrities, anything that costs money to run, and recorded voice.
- **Devices:** computers with keyboard, touchpad or controller, and phones and tablets with touch. Low graphics on a
  phone is the weakest tier we support. Everything works on both.
- **Technology:** three.js, TypeScript and Vite in the browser, a Cloudflare Worker with Durable Objects as the server.
  Why not Unity: [rendering-engine.md](rendering-engine.md).

## Decisions

When the owner settles something new, change the line here in the same pull request.

- **Commits:** the author is the person the agent works for, with GitHub's no-reply address. AI is not mentioned.
- **Repository:** public. `main` changes only through pull requests with a passed T0 check, with no exceptions, the owner included.
- **Merging:** threads merge their own pull requests with `tools/ship-pr.sh`. Workflow files need the owner's yes.
- **Releases:** automatic after the checks on `main`. Pausing them and going back a version need the owner's yes.
- **Reviews:** one independent review; two for workflows, merge and release tools, the server and saved data.
- **Backlog:** when out of work, agents take the next issue by priority, after checking that it isn't already done.
- **Testing:** agents test everything themselves, playing as a person would, and say what they could not try.
- **Looks:** two art styles, Painted (the default) and Comic strip. New things are made and pictured in both.
- **Costs:** free plans only.

## The agent blueprint

The way of working here was written down for other projects as the
[agent blueprint](https://github.com/jannelaiho/agent-blueprint). This repository was last compared with **version 2.4**
(26 December 2026). Do not run its `apply.sh` here: it would put simpler scripts beside the ones that already do the
job. To update, read what is new since the version above, take in by hand what is missing, and change the version here.

| Blueprint | Here |
|---|---|
| `tools/project.sh check` | `tools/check.sh` |
| `create-issue.sh`, `claim.sh` | `tools/create_issue.sh --assignee @me`, and the claim rule in [agent-workflow.md](agent-workflow.md) |
| `test-pr.sh`, `affected-tests.map` | `npm run test:pr` from `game/` |
| `ship-pr.sh` needs the branch to hold the newest `main` | `tools/ship-pr.sh` tests the branch merged with the newest `main` instead, so that merges do not send each other back |
| `release.yml`, `go-back.sh` | the `Release` and `Go back a version` workflows (the `release` skill) |
| `errors.yml` | the `fault-watch` workflow |
| Every change to the agents' rules gets a review | documents and agent rules are exempt, so that small corrections land at once |
