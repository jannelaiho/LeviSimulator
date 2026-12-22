import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildReleaseNotes } from "../../tools/release-notes.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const script = path.join(root, "tools/update-draft-release.sh");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "levi-draft-release-"));
const bin = path.join(dir, "bin");
fs.mkdirSync(bin);

fs.writeFileSync(
  path.join(bin, "gh"),
  `#!/bin/sh
printf 'gh %s\\n' "$*" >> "$CALL_LOG"
case "$*" in
  *"releases?per_page=100"*)
    printf '%s\\n' "$RELEASES"
    ;;
  *"releases/42"*) cat "$DRAFT_STATUS" ;;
  *"releases/tags/"*) echo 'looked up draft by tag' >&2; exit 1 ;;
  "pr list"*) printf '%s\\n' '[{"number":9,"mergeCommit":{"oid":"deadbeef"},"closingIssuesReferences":[{"number":42,"url":"https://github.com/owner/repo/issues/42"}],"body":"Closes #42\\n\\n## Release notes\\n\\n**Features**\\n\\n- A player-facing feature.\\n\\n## Screenshots\\n\\n![Feature](https://github.com/owner/repo/blob/pr-assets/pr/feat/example/feature.png?raw=true)"}]' ;;
  "release edit"*)
    while [ "$#" -gt 0 ]; do
      if [ "$1" = --notes-file ]; then shift; cat "$1" > "$NOTES_CAPTURE"; fi
      shift
    done
    ;;
  "release create"*)
    while [ "$#" -gt 0 ]; do
      if [ "$1" = --notes-file ]; then shift; cat "$1" > "$NOTES_CAPTURE"; fi
      shift
    done
    ;;
  *) echo "unexpected gh call: $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
);

fs.writeFileSync(
  path.join(bin, "git"),
  `#!/bin/sh
printf 'git %s\\n' "$*" >> "$CALL_LOG"
case "$1" in
  show) printf '{"version":"0.1.0"}\\n' ;;
  rev-list) printf '%s\\n' 'deadbeef' ;;
  ls-remote)
    ref=\${4:-$3}
    if [ "$ref" = refs/heads/main ]; then
      printf '%s\\t%s\\n' "$MAIN_SHA" "$3"
    elif [ -n "$TAG_SHA" ]; then
      if [ -z "$TAG_NAME" ] || [ "$ref" = "refs/tags/$TAG_NAME" ]; then
        printf '%s\\t%s\\n' "$TAG_SHA" "$ref"
      else
        exit 2
      fi
    else
      exit 2
    fi
    ;;
  push)
    case "$*" in *" :refs/tags/"*) [ "$KEEP_TAGS" != true ] || { echo "remote: Cannot delete this tag" >&2; exit 1; } ;; esac
    if [ "$PUBLISH_ON_PUSH" = true ]; then printf false > "$DRAFT_STATUS"; fi
    ;;
  *) echo "unexpected git call: $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
);

const calendarDraft =
  '[{"id":42,"draft":true,"tag_name":"v2026.12.07.1","created_at":"2026-12-07T00:00:00Z"},{"id":99,"draft":true,"tag_name":"notes-preview","created_at":"2026-12-08T00:00:00Z"},{"draft":false,"prerelease":false,"tag_name":"v2026.12.06.12","published_at":"2026-12-06T18:24:46Z"}]';
const run = ({ tagSha = "", tagName = "", mainSha = "deadbeef", publishOnPush = false, releaseSha = "", keepTags = false, releases = calendarDraft } = {}) => {
  const log = path.join(dir, `calls-${Math.random()}`);
  const draftStatus = path.join(dir, `draft-${Math.random()}`);
  const notesCapture = path.join(dir, `notes-${Math.random()}`);
  fs.writeFileSync(draftStatus, "true");
  const result = spawnSync("sh", [script], {
    encoding: "utf8",
    timeout: 10_000,
    cwd: root,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      GITHUB_REPOSITORY: "owner/repo",
      GITHUB_SHA: "deadbeef",
      RELEASE_SHA: releaseSha,
      KEEP_TAGS: String(keepTags),
      CALL_LOG: log,
      DRAFT_STATUS: draftStatus,
      NOTES_CAPTURE: notesCapture,
      TAG_SHA: tagSha,
      MAIN_SHA: mainSha,
      PUBLISH_ON_PUSH: String(publishOnPush),
      RELEASES: releases,
      TAG_NAME: tagName,
    },
  });
  const calls = fs.readFileSync(log, "utf8");
  const notes = fs.existsSync(notesCapture) ? fs.readFileSync(notesCapture, "utf8") : "";
  fs.rmSync(log, { force: true });
  fs.rmSync(draftStatus, { force: true });
  fs.rmSync(notesCapture, { force: true });
  return { ...result, calls, notes };
};

const resultDetail = (result) => (result.status === 0 ? "" : ` (exit ${result.status}: ${result.stderr.trim()})`);

let failures = 0;
const check = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failures++;
};

try {
  const staleRun = run({ mainSha: "newer" });
  check(
    staleRun.status === 0 && !staleRun.calls.includes("gh api") && !staleRun.calls.includes("git push"),
    "an older queued workflow cannot move the draft backward",
  );

  const chosenRun = run({
    mainSha: "newer",
    releaseSha: "checked",
    tagSha: "bumped",
    tagName: "v0.3.0",
    keepTags: true,
    releases:
      '[{"id":42,"draft":true,"tag_name":"v0.3.0","created_at":"2"},{"draft":false,"prerelease":false,"tag_name":"v0.2.0","published_at":"2026-12-06T18:24:46Z"}]',
  });
  check(
    chosenRun.calls.includes("--target checked") && chosenRun.calls.includes("git show checked:game/package.json"),
    "a release may be made from a checked commit behind main",
  );
  check(
    chosenRun.status === 0 && chosenRun.calls.includes("--tag v0.2.1 "),
    `a release from an older commit does not take a version bumped after it, also when the old tag cannot be deleted${resultDetail(chosenRun)}`,
  );

  const formatted = buildReleaseNotes(
    [
      {
        number: 2,
        mergeCommit: { oid: "two" },
        body: "Related to #23\n\n## Release notes\n\n**Fixes**\n\n- A fix.\n\n## Screenshots\n\n![Fix](https://github.com/owner/repo/blob/pr-assets/pr/fix/example/fix.png?raw=true)",
      },
      {
        number: 1,
        mergeCommit: { oid: "one" },
        closingIssuesReferences: [
          { number: 10, url: "https://github.com/owner/repo/issues/10" },
          { number: 20, url: "https://github.com/other/repo/issues/20" },
        ],
        body: "Closes #10\n\n## Release notes\n\n**Features**\n\n- A feature.\n\n**Known issues**\n\n- One issue.\n\n## Screenshots\n\n![Feature](https://github.com/owner/repo/blob/pr-assets/pr/feat/example/feature.png?raw=true)",
      },
      { number: 3, mergeCommit: { oid: "outside-range" }, title: "Out of range PR", body: "No release notes section." },
      {
        number: 4,
        mergeCommit: { oid: "four" },
        title: "Keep the creator usable without a live preview",
        body: "## What changed\n\n- Keep creator controls available.\n",
      },
      { number: 5, mergeCommit: { oid: "five" }, title: "Improve loading reliability", body: "## Release notes\n\nNo categorized bullets were supplied." },
    ],
    ["one", "two", "four", "five"],
    "owner/repo",
  );
  check(
    formatted.indexOf("## Features") >= 0 && formatted.indexOf("## Features") < formatted.indexOf("## Fixes"),
    "release note categories are emitted in configured order",
  );
  check(
    formatted.includes("- One issue. ([#10](https://github.com/owner/repo/issues/10), [#20](https://github.com/other/repo/issues/20))"),
    "multiple closing issue references are attached to a note",
  );
  check(formatted.includes("pr/feat/example/feature.png") && formatted.includes("pr/fix/example/fix.png"), "screenshots are retained for each pull request");
  check(!formatted.includes("outside-range"), "pull requests outside the commit range are excluded");
  check(formatted.includes("- Keep the creator usable without a live preview"), "a missing Release notes section falls back to the PR title");
  check(formatted.includes("- Improve loading reliability"), "an empty or uncategorized Release notes section falls back to the PR title");
  check(
    formatted.includes("- A fix. ([#23](https://github.com/owner/repo/issues/23))") && (formatted.match(/\[#10\]/g) ?? []).length === 2,
    "closing and related issue links are included once per note, including across categories",
  );

  const escapedNewlines = buildReleaseNotes(
    [
      {
        number: 191,
        mergeCommit: { oid: "escaped" },
        body: "## Checks\\n\\n- Passed\\n\\n## Release notes\\r\\n\\r\\n**Fixes**\\n\\n- A fix with escaped separators.",
      },
    ],
    ["escaped"],
    "owner/repo",
  );
  check(escapedNewlines.includes("- A fix with escaped separators."), "literal newline escapes in pull request bodies do not hide release notes");

  const missingTag = run();
  check(missingTag.status === 0, `an untagged draft is updated successfully${resultDetail(missingTag)}`);
  check(missingTag.calls.includes("git push origin deadbeef:refs/tags/v0.1.0"), "a calendar draft migrates to the first semantic version");
  check(
    (missingTag.calls.match(/gh api repos\/owner\/repo\/releases\/42 --jq \.draft/g) ?? []).length === 2,
    "draft status is checked by release ID before and after the tag push",
  );
  check(!missingTag.calls.includes("releases/tags/"), "the draft is not looked up by tag");
  check(
    missingTag.notes.includes("- A player-facing feature. ([#42](https://github.com/owner/repo/issues/42))") &&
      missingTag.notes.includes("blob/pr-assets/pr/feat/example/feature.png") &&
      missingTag.calls.includes("--json body,title,closingIssuesReferences,mergeCommit,number") &&
      missingTag.calls.includes("git rev-list --reverse v2026.12.06.12..deadbeef"),
    "release notes, issue links and pr-assets screenshots are copied from merged PRs",
  );
  check(
    missingTag.calls.includes("gh release edit v2026.12.07.1 --repo owner/repo --tag v0.1.0 --target deadbeef --title v0.1.0"),
    "the calendar release draft is retagged while an unrelated newer draft is ignored",
  );
  check(
    !missingTag.calls.includes("git push") || !missingTag.calls.includes(":refs/tags/v2026.12.07.1"),
    "a missing legacy draft tag does not cause a failing deletion push",
  );

  const taggedLegacy = run({ tagSha: "oldlegacy", tagName: "v2026.12.07.1" });
  check(
    taggedLegacy.calls.includes("git push --force-with-lease=refs/tags/v2026.12.07.1:oldlegacy origin :refs/tags/v2026.12.07.1"),
    "an existing legacy draft tag is deleted with an observed-value lease",
  );

  const semanticDraft = JSON.stringify([
    {
      id: 42,
      draft: true,
      tag_name: "v0.1.1",
      created_at: "2026-12-08T00:00:00Z",
    },
    {
      draft: false,
      prerelease: false,
      tag_name: "v0.1.0",
      published_at: "2026-12-07T18:24:46Z",
    },
  ]);
  const existingTag = run({ tagSha: "oldsha", tagName: "v0.1.1", releases: semanticDraft });
  check(existingTag.status === 0, `an existing draft tag is updated successfully${resultDetail(existingTag)}`);
  check(
    existingTag.calls.includes("git push --force-with-lease=refs/tags/v0.1.1:oldsha origin deadbeef:refs/tags/v0.1.1"),
    "an existing tag is moved only with its observed value as the lease",
  );
  check(!existingTag.calls.includes("--tag v"), "an existing semantic draft keeps its version while its commit moves");

  const staleSemanticDraft = JSON.stringify([
    {
      id: 42,
      draft: true,
      tag_name: "v0.1.0",
      created_at: "2026-12-08T00:00:00Z",
    },
    {
      draft: false,
      prerelease: false,
      tag_name: "v0.1.0",
      published_at: "2026-12-07T18:24:46Z",
    },
  ]);
  const advancedDraft = run({ releases: staleSemanticDraft });
  check(
    advancedDraft.calls.includes("gh release edit v0.1.0 --repo owner/repo --tag v0.1.1 --target deadbeef --title v0.1.1"),
    "a semantic draft is advanced when the calculated next version is higher",
  );

  const publishedVersions = JSON.stringify([
    {
      draft: false,
      prerelease: false,
      tag_name: "v0.2.0",
      published_at: "2026-12-08T18:24:46Z",
    },
    {
      draft: false,
      prerelease: false,
      tag_name: "v0.1.9",
      published_at: "2026-12-08T19:24:46Z",
    },
    {
      draft: false,
      prerelease: false,
      tag_name: "v2026.12.08.2",
      published_at: "2026-12-08T20:24:46Z",
    },
  ]);
  const nextPatch = run({ releases: publishedVersions });
  check(nextPatch.calls.includes("gh release create v0.2.1"), "a new draft increments the highest semantic patch version and ignores calendar tags");

  const publishedDuringPush = run({ publishOnPush: true });
  check(publishedDuringPush.status === 1, "a draft published during the tag push aborts the update");
  check(!publishedDuringPush.calls.includes("gh release edit"), "a published release is not edited afterward");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? "SOME FAILED" : "ALL OK");
process.exit(failures ? 1 : 0);
