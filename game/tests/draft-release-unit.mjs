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
    printf '%s\\n' '[{"id":42,"draft":true,"tag_name":"v2026.12.07.1","created_at":"2026-12-07T00:00:00Z"},{"draft":false,"prerelease":false,"tag_name":"v2026.12.06.12","published_at":"2026-12-06T18:24:46Z"}]'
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
  rev-list) printf '%s\\n' 'deadbeef' ;;
  ls-remote)
    if [ "$3" = refs/heads/main ]; then
      printf '%s\\t%s\\n' "$MAIN_SHA" "$3"
    elif [ -n "$TAG_SHA" ]; then
      printf '%s\\t%s\\n' "$TAG_SHA" "$3"
    fi
    ;;
  push)
    if [ "$PUBLISH_ON_PUSH" = true ]; then printf false > "$DRAFT_STATUS"; fi
    ;;
  *) echo "unexpected git call: $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
);

const run = ({ tagSha = "", mainSha = "deadbeef", publishOnPush = false } = {}) => {
  const log = path.join(dir, `calls-${Math.random()}`);
  const draftStatus = path.join(dir, `draft-${Math.random()}`);
  const notesCapture = path.join(dir, `notes-${Math.random()}`);
  fs.writeFileSync(draftStatus, "true");
  const result = spawnSync("sh", [script], {
    encoding: "utf8",
    cwd: root,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      GITHUB_REPOSITORY: "owner/repo",
      GITHUB_SHA: "deadbeef",
      CALL_LOG: log,
      DRAFT_STATUS: draftStatus,
      NOTES_CAPTURE: notesCapture,
      TAG_SHA: tagSha,
      MAIN_SHA: mainSha,
      PUBLISH_ON_PUSH: String(publishOnPush),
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
      { number: 3, mergeCommit: { oid: "outside-range" }, body: "No release notes section." },
    ],
    ["one", "two"],
    "owner/repo",
  );
  check(
    formatted.indexOf("## Features") < formatted.indexOf("## Fixes") &&
      formatted.includes("- One issue. ([#10](https://github.com/owner/repo/issues/10), [#20](https://github.com/other/repo/issues/20))") &&
      formatted.includes("pr/feat/example/feature.png") &&
      formatted.includes("pr/fix/example/fix.png") &&
      !formatted.includes("outside-range"),
    "release notes and screenshots are grouped in the published category order and limited to this commit range",
  );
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
  check(missingTag.calls.includes("git push origin deadbeef:refs/tags/v2026.12.07.1"), "a missing draft tag is created without force");
  check(
    (missingTag.calls.match(/gh api repos\/owner\/repo\/releases\/42 --jq \.draft/g) ?? []).length === 2,
    "draft status is checked by release ID before and after the tag push",
  );
  check(!missingTag.calls.includes("releases/tags/"), "the draft is not looked up by tag");
  check(
    missingTag.notes.includes("- A player-facing feature. ([#42](https://github.com/owner/repo/issues/42))") &&
      missingTag.notes.includes("blob/pr-assets/pr/feat/example/feature.png") &&
      missingTag.calls.includes("--json body,closingIssuesReferences,mergeCommit,number"),
    "release notes, issue links and pr-assets screenshots are copied from merged PRs",
  );
  check(
    missingTag.calls.includes("gh release edit v2026.12.07.1 --repo owner/repo --target deadbeef --title v2026.12.07.1"),
    "editing the draft does not force it back to draft status",
  );

  const existingTag = run({ tagSha: "oldsha" });
  check(existingTag.status === 0, `an existing draft tag is updated successfully${resultDetail(existingTag)}`);
  check(
    existingTag.calls.includes("git push --force-with-lease=refs/tags/v2026.12.07.1:oldsha origin deadbeef:refs/tags/v2026.12.07.1"),
    "an existing tag is moved only with its observed value as the lease",
  );

  const publishedDuringPush = run({ publishOnPush: true });
  check(publishedDuringPush.status === 1, "a draft published during the tag push aborts the update");
  check(!publishedDuringPush.calls.includes("gh release edit"), "a published release is not edited afterward");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? "SOME FAILED" : "ALL OK");
process.exit(failures ? 1 : 0);
