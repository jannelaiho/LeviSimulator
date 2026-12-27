---
name: review
description: Independently review a code pull request in this repository before it is merged, and post the verdict on the pull request. Use when asked to review a pull request or branch you did not write.
---

# Reviewing a pull request

You are the second pair of eyes. You took no part in writing this change, and your job is to find what is
wrong with it, not to confirm that it is fine. If you wrote any of it, stop and say so: someone else reviews.

## Ground rules

- **Read the code, not the claim.** Form your view from the diff and the surrounding code before you read the
  pull request's summary. Then compare: anything the summary claims that the diff does not do is a finding.
- **Do not fix anything.** No commits, no pushes to the branch. You report; the author fixes.
- **Do not merge.** Your verdict is an input to whoever merges.
- **Leave the checkout as you found it.** It is often the author's own. Never run `git fetch` with `--depth` or `--filter` in it: that
  makes the repository shallow or partial, and later fetches fail. Get pictures as under "Opening the pictures".
- Review the exact commit at the head of the pull request and name it in your verdict. On a follow-up, review
  the delta from the previous reviewed commit rather than rereading unchanged files, and recheck every
  unresolved blocking finding. A base-only rebase with the same patch does not make previously reviewed code
  new again. A new head SHA alone is not a reason to launch or post another review. If the patch is unchanged
  and only commit metadata or ancestry changed, report that the existing review still applies and stop.

## Use the pr-review-toolkit agents

The installed `pr-review-toolkit` plugin supplies the specialist reviewers. A subagent cannot start subagents, so
the thread itself (not a delegated reviewer) launches them with the Agent tool, on the exact head, all on Opus. They
are the independent review, and do not add a second review pass on top:

- `pr-review-toolkit:code-reviewer`: always; it replaces any other single independent review, and it posts the verdict.
- `pr-review-toolkit:silent-failure-hunter` and `pr-review-toolkit:pr-test-analyzer`: only for risky PRs
  (multiplayer or server, save data, workflows, merge or release tooling). Do not run them on every PR, and
  do not run the other specialists, to keep token cost flat.

On a risky PR, run those two first, in one parallel batch. Their replies reach the thread only as messages, so each
writes its report to a file: make one folder with `mktemp -d`, outside the checkout so no report can be committed, and
give each its own full path in it (`<folder>/silent-failure-hunter.md`, `<folder>/pr-test-analyzer.md`): "Write your
whole report to this file before you reply, also when you found nothing." Put the paths, not the findings, in the code
reviewer's brief, and have it read both files in full. The thread never edits or shortens them. If a file is missing or
empty, put that agent's reply word for word in the brief instead.

The author may fix what the two reports found before the code reviewer runs, in one commit: that saves a posted
"blocking" round. The code reviewer is then launched on the new head, and its brief says that the reports describe the
earlier head and names that SHA, so it checks each finding against the code as it is now, and on every other path that
could have the same fault. The reports stay as they were written.

The code reviewer checks each finding against the diff, dedupes, drops anything that is style or unverifiable, adds its
own, and posts the single review described under "The verdict", naming the agents used. The thread does not choose
which findings stand or write the `Verdict:` line. The gate reads only that posted review.

If the agent types above cannot be launched (a thread running as a subagent cannot start them), one solo review
subagent that follows the checklist below is enough, and it posts the verdict. Batch the fixes for a review's findings
into one commit, made before `test:pr` runs on the final head.

Give each reviewer the PR number, head SHA, the checklist below (the CLAUDE.md rules are the review criteria) and the
rule to leave the checkout as it is, with the command under "Opening the pictures". Tell the one that posts the verdict
to post it itself with `tools/review-pr.sh post`, as "How to post it" says.

### After fixes

A verdict is about the commit it names. When the patch changes after a review, a reviewer (not the author) reviews the
delta and posts a new verdict on the new head, briefed to post it itself as above. The author never writes or edits a
verdict, and never carries one over to commits the reviewer has not seen. A head that needs no new review (see "Ground
rules", docs/agent-pull-requests.md, and the flag flip in docs/agent-workflow.md) keeps the verdict already posted;
nothing is posted again.

## Start only on a green T0 check

The "T0" check (`.github/workflows/t0.yml`: format, lint, type-checks, unit tests, build on a free GitHub runner)
runs on every pull request. Start the review only once it is green for the head you review, so no review tokens go
to a head that does not build: `gh api 'repos/{owner}/{repo}/commits/<head>/check-runs?check_name=T0' --jq '.check_runs[].conclusion'`
must print `success`. While it is `null` or missing, wait for it (it takes 2 to 6 minutes); if it is `failure`, the
author fixes the head first. Documentation-only and agent-rules pull requests, which need no review, are exempt.
While jobs named "T0 part (…)" run, T0 is running: GitHub
lists `T0` itself only after them. If neither appears (the pull request conflicts with its base, or its stack predates T0 running on stacked
pull requests), run `sh tools/check.sh` on its head in your own worktree instead.

## Steps

```sh
tools/review-pr.sh handoff <number> --repo <owner>/<repo>
```

The handoff chooses full-review scope initially. For a later push it names the previous reviewed commit and
prints the delta command. Pass `--previous-reviewed-sha <sha>` when a specific review round should be resumed.

1. **Correctness.** Read every changed line with enough of its surroundings to understand it. Look for wrong
   conditions, state that is never reset, missed cases (touch, low graphics, indoors, riding, driving,
   multiplayer, a player joining late, reconnects), and per-frame work or allocations in hot paths.
2. **The rules in `CLAUDE.md`.** In particular:
   - the wire protocol still works with the previous client and the previous server, and the server validates
     everything a client can send;
   - ids in world data are appended, never renumbered;
   - nothing unfinished is reachable with its flag off, and no other feature's flag is flipped;
   - parody names only, CC0 assets only with their source stated, no secrets, no new costs, no stored voice;
   - `game/public/privacy.html` is still true, sentence by sentence, when the diff touches what the Worker stores, `game/src/telemetry`,
     `game/src/voice` or the list in `game/tests/privacystore-unit.mjs`;
   - no new HUD panels, toasts or Help rows, and a touch route exists for anything reachable by key.
3. **Tests.** Does a test cover the new behaviour? Were tests weakened, deleted or given retries and sleeps
   to pass? Do the tests the summary lists exist? For a change to a rule, does the pull request say what the author broke
   and which unit test failed ([agent-testing.md](../../../docs/agent-testing.md)), and does that test check what a player gets?
4. **Read, do not rerun.** Review comes before the PR's full T0/T1 run, so the run may not exist yet: do not wait for it or rerun tests. If a run is recorded, verify
   that a full-PR `npm run test:pr` ran the `test:affected` selection plus smoke, or that a review follow-up
   used `npm run test:fix -- <previous-reviewed-sha>` for only the fix delta. Missing evidence is not a finding before the review is clean; stale evidence on a PR marked ready is. Also check that new tests press the real input (keys, touch, prompt) and do not call feature code directly.
5. **The summary.** Is "Not verified" honest and complete given what you now know? Are screenshots present
   for visible changes? A change to looks needs both sheets of `look-pairs.mjs`, or a reason why not; missing ones are a blocking finding.
   Open the sheets ("Opening the pictures" below) and look at every row: a changed place that the summary does not explain is a finding. Do the release-note lines match what the change does?

### Opening the pictures

The pictures lie on the `pr-assets` branch. Download each into a folder of your own, without `git`, then open the file:

```sh
dir=$(mktemp -d)
# <path>: what stands between "blob/pr-assets/" and "?raw=true" in the picture's link; <name>: its file name
gh api -H 'Accept: application/vnd.github.raw' 'repos/{owner}/{repo}/contents/<path>?ref=pr-assets' > "$dir/<name>"
```

## The verdict

Post **one pull request review** with the findings attached to the lines they are about, and a short summary.
Not a plain comment, and not several reviews.

### Findings go on the code

Each finding is an inline comment on the line (or range) where the problem is, on the changed side of the diff:

- Start with **Blocking:** or **Non-blocking:**.
- Then say it in **one or two sentences**: what is wrong and the situation that
  triggers it. The reader is looking at the code, so do not describe the code back to them, do not explain
  how you found it, and do not list what you ruled out.
- A fix is optional and one line. If it is a small change to the commented lines, give it as a GitHub
  suggestion block so it can be applied with a click.
- One finding per comment. Do not repeat it in the summary.

Too long:

> **Non-blocking:** The receiver's range is fixed at both radii plus 2.5 m, but the sender is drawn late by
> its render delay, which can be anywhere from 110 to 700 ms, so a fast sender is shown too far back. At
> 12 m/s with a 250 ms delay that is about 3.9 m, so a real bump is silently refused. I suggest adding…

Right:

> **Non-blocking:** A fast sender is drawn up to ~4 m behind its real position, outside this fixed range,
> so a real bump at speed is refused. Add speed × render delay to the margin.

A finding that has no line (a missing server check, a missing test, a claim in the description that the diff
does not support) goes in the summary instead, as one bullet. If the line you need is not part of the diff,
comment on the nearest changed line and name the real location.

### The summary is short

```markdown
## Independent review of <short commit hash>

Verdict: blocking findings | no blocking findings
Independent agent review: <who reviewed>, with no part in writing this change.
**Scope:** full PR | delta from `<previous short hash>`
<N> blocking, <M> non-blocking, inline.

**Not tied to a line**
- …            (leave the heading out if there are none)

**Checked:** <one or two sentences: what you read and what you ran>
**Not checked:** <one sentence: what you did not look at or run>
```

The merge gate reads the first two lines word for word: write `Verdict: no blocking findings` (or
`Verdict: blocking findings`) and `Independent agent review: …` exactly like this, each on its own line.
`tools/review-pr.sh post` refuses a review that lacks either line, so a refusal at merge time cannot come from them.
Keep the summary to the template above. The `Independent agent review:` line is required when the
review is posted from the same GitHub account as the pull request, which is how cloud agent sessions post: the
merge check counts such a review only with it. Name yourself as an agent, for example "a separate Claude
review agent"; it is not AI attribution. Do not list what you verified item by item; the reader wants
the verdict, the findings and the limits of the review.

### Mentions of code are links

Whenever a comment or the summary names code that is not the line the comment sits on (another file, the
function that should have checked something, the place a value comes from), make it a link that opens that
code, never a bare `path:line`:

```markdown
[`validSledBump`](https://github.com/<owner>/<repo>/blob/<full head commit hash>/game/src/sledhill/proto.ts#L41-L58)
```

- Use the full commit hash, not a branch name, so the link still points at the same lines after later pushes.
  For code on `main` that the pull request does not change, use the hash of `origin/main`.
- `#L41` for one line, `#L41-L58` for a range. Check the numbers against the file at that commit.
- The link text is the function or file name in backticks. Get the owner and repository from
  `gh api 'repos/{owner}/{repo}' --jq .full_name`.

### What counts

- **Blocking** means a bug a player or another developer would hit, a broken rule from `CLAUDE.md`, a test
  that does not test what it claims, or a description that misstates what was verified. Everything else is
  non-blocking.
- **Every non-blocking finding must be meaningful:** something a developer would choose to fix once told.
  There is no limit on how many. Leave out style, naming, long lines, commit-message quibbles and anything a
  formatter or linter would catch.
- A comment the diff adds that is not absolutely necessary (it restates code, narrates, or tags a feature) breaks the
  CLAUDE.md comment rule: flag it.
- Give each finding a concrete trigger. "Might be fragile" is not a finding; find the case or leave it out.
- If you found nothing, say so in one line. Do not pad.

### How to post it

The reviewer posts its own review: the text on the pull request is the reviewer's words about the head it read. The
author does not write it, reword it or merge findings into it. If `post` refuses the file, the reviewer corrects what it
names and posts again; when the head has moved, that means reviewing the delta first, never just changing the hash in
the heading. Only when the reviewer has no GitHub access does it return the file to
the author, who posts it unchanged; if the head has moved since, the reviewer reviews the delta first. If a permission
check denies the reviewer's post, do not post it in its place: tell the person you work for.

Write the review to a file in your own private folder (`dir=$(mktemp -d)`, never a shared `/tmp/review.json`:
two reviewers on one machine overwrote each other's body) with a quoted heredoc (`<<'EOF'`), so backticks in it are
never run by the shell, and post it with the tool. A summary with no findings on lines can be plain Markdown; the tool posts it on the
current head:

```sh
cat > "$dir/review.md" <<'EOF'
## Independent review of abc1234

Verdict: no blocking findings
Independent agent review: a separate Claude review agent, with no part in writing this change.
…
EOF
tools/review-pr.sh post <number> --repo <owner>/<repo> --review-file "$dir/review.md" --confirm
```

With findings on lines, write the JSON review instead. `line` is the line number in the file at the head
commit; `side` is `RIGHT`. For a range add `start_line` and `start_side`.

```sh
cat > "$dir/review.json" <<'EOF'
{
  "commit_id": "<full head commit hash>",
  "event": "COMMENT",
  "body": "## Independent review of abc1234\n\nVerdict: blocking findings\nIndependent agent review: …\n…",
  "comments": [
    { "path": "game/src/sledhill/index.ts", "line": 190, "side": "RIGHT",
      "body": "**Blocking:** …" }
  ]
}
EOF
tools/review-pr.sh post <number> --repo <owner>/<repo> --review-file "$dir/review.json" --confirm
```

- `post` needs `--repo`, `--review-file` and `--confirm`. It adds the heading
  `## Independent review of <hash>` when the review has none. A heading that is there must name
  the pull request's current head (7+ hex digits): the merge gate reads the **latest** review, so a review for an
  older commit posted late would override a newer clean one, and `post` refuses it, unless only `main` was merged into the branch since. If the head moved while you
  reviewed, handoff again and review the new head; `--force` skips the check only when the review really covers
  the head. A JSON review must carry `"event": "COMMENT"` and `"commit_id"` equal to the head.
- The event is always `COMMENT`. The verdict line in the body is what counts; do not use approve or request
  changes, which GitHub refuses on your own account's pull request.
- If the call is rejected because a line is not in the diff, move that finding to the nearest changed line or
  to the summary and send the whole review again. Never post half a review.
- A description's leading attribution comment and a "Requested by" line without a link are allowed and are no finding. A claude.ai
  link anywhere in the description, a comment or a commit is one (CLAUDE.md), also on that line; the "Generated by Claude Code"
  footer of a cloud session's proxy is not.
- No signature and no AI attribution in any comment. A cloud session's GitHub proxy adds a "Generated by Claude
  Code" footer; leave it, the merge takes it off.

Return the link to the posted review, the summary and the list of findings (path, line, text) as your final message.
