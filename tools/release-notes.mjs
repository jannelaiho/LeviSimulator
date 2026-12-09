import fs from "node:fs";
import { pathToFileURL } from "node:url";

const categories = ["Features", "Fixes", "Technical improvements", "Known issues"];

const section = (body, heading) => {
  const lines = body.replaceAll("\\r\\n", "\n").replaceAll("\\n", "\n").split(/\r?\n/);
  const normalizedHeading = heading.toLowerCase();
  const start = lines.findIndex((line) => {
    const match = /^#{2,3}\s+(.+?)\s*$/.exec(line.trim());
    return match?.[1].replace(/:$/, "").trim().toLowerCase() === normalizedHeading;
  });
  if (start < 0) return [];
  const result = [];
  for (const line of lines.slice(start + 1)) {
    if (/^##\s/.test(line)) break;
    result.push(line);
  }
  return result;
};

const parsePullRequest = (pr, repo) => {
  const releaseLines = section(pr.body ?? "", "Release notes");
  const notes = Object.fromEntries(categories.map((category) => [category, []]));
  let category = "";
  for (const line of releaseLines) {
    const heading = /^\\*\\*(.+)\\*\\*$/.exec(line)?.[1]?.trim() ?? /^###\\s+(.+?)\\s*$/.exec(line)?.[1]?.trim();
    const matchedCategory = categories.find((item) => item.toLowerCase() === heading?.toLowerCase());
    if (matchedCategory) {
      category = matchedCategory;
      continue;
    }
    const note = /^\s*-\s+(.+?)\s*$/.exec(line)?.[1];
    if (category && note && !/^none\.?$/i.test(note)) notes[category].push(note);
  }
  if (!categories.some((item) => notes[item].length > 0)) {
    const fallback = (pr.title ?? "").trim() || "Merged change from PR #" + pr.number;
    notes["Technical improvements"].push(fallback);
    console.warn("release: PR #" + pr.number + " has no usable Release notes; using its title as a fallback");
  }

  const images = section(pr.body ?? "", "Screenshots").flatMap(
    (line) => line.match(/!\[[^\]]*\]\(https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/blob\/pr-assets\/[^)\s]+\)/g) ?? [],
  );
  const issues = new Map((pr.closingIssuesReferences ?? []).map((issue) => [issue.url, issue.number]));
  for (const match of (pr.body ?? "").matchAll(/(?:closes|fixes|resolves|related to|refs)\s+#(\d+)\b/gi)) {
    issues.set(`https://github.com/${repo}/issues/${match[1]}`, Number(match[1]));
  }
  const issueLinks = [...issues].map(([url, number]) => `[#${number}](${url})`).join(", ");
  return { notes, images, issueLinks };
};

export function buildReleaseNotes(pullRequests, commits, repo) {
  const commitOrder = new Map(commits.map((commit, index) => [commit, index]));
  const included = pullRequests
    .filter((pr) => commitOrder.has(pr.mergeCommit?.oid))
    .sort((a, b) => commitOrder.get(a.mergeCommit.oid) - commitOrder.get(b.mergeCommit.oid))
    .map((pr) => ({ number: pr.number, ...parsePullRequest(pr, repo) }));
  const sections = [];
  const screenshotsAdded = new Set();

  for (const category of categories) {
    const lines = [];
    for (const pr of included) {
      const notes = pr.notes[category];
      for (const [index, note] of notes.entries()) {
        lines.push(`- ${note}${pr.issueLinks ? ` (${pr.issueLinks})` : ""}`);
        if (!screenshotsAdded.has(pr.number) && index === notes.length - 1 && pr.images.length > 0) {
          lines.push("", ...pr.images);
          screenshotsAdded.add(pr.number);
        }
      }
    }
    if (lines.length > 0) sections.push(`## ${category}\n\n${lines.join("\n")}`);
  }

  return sections.join("\n\n") || "## Technical improvements\n\n- No player-visible changes in this release.";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [commitsPath, pullRequestsPath, repo] = process.argv.slice(2);
  if (!commitsPath || !pullRequestsPath || !repo) {
    throw new Error("Usage: node tools/release-notes.mjs <commits-file> <pull-requests-file> <owner/repo>");
  }
  const commits = fs.readFileSync(commitsPath, "utf8").trim().split(/\s+/).filter(Boolean);
  const pullRequests = JSON.parse(fs.readFileSync(pullRequestsPath, "utf8"));
  process.stdout.write(`${buildReleaseNotes(pullRequests, commits, repo)}\n`);
}
