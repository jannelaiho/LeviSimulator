import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const TRAILER_PATTERN = /^([A-Za-z0-9-]+):[ \t]*(.+)$/;
const GENERATED_FOOTER_PATTERN = /^\s*(?:\u{1f916}\s*)?(?:generated|created|written|assisted)\s+(?:with|by)\b/iu;
const AGENT_PATTERN =
  /\b(?:copilot|claude|codex|chatgpt|openai|gemini|cursor|aider|devin|windsurf|agent|assistant|bot|artificial intelligence|ai)\b/i;
const DISALLOWED_KEYS = new Set(["co-authored-by", "co-created-by", "authored-by", "generated-by", "generated-with"]);

export function disallowedCommitTrailers(message) {
  const matches = [];
  const lines = message.replace(/\r\n?/g, "\n").split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trailer = TRAILER_PATTERN.exec(line);
    if (trailer) {
      const key = trailer[1].toLowerCase();
      if (DISALLOWED_KEYS.has(key) || (index > 0 && AGENT_PATTERN.test(trailer[2]))) {
        matches.push({ line: index + 1, text: line.trim() });
      }
    } else if (GENERATED_FOOTER_PATTERN.test(line) && index > 0) {
      matches.push({ line: index + 1, text: line.trim() });
    }
  }
  return matches;
}

function checkMessage(label, message) {
  const matches = disallowedCommitTrailers(message);
  if (matches.length === 0) return [];
  return matches.map((match) => `${label}:${match.line}: disallowed agent attribution: ${match.text}`);
}

function messagesInRange(range) {
  const output = execFileSync("git", ["rev-list", range], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  return output
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((hash) => ({
      hash,
      message: execFileSync("git", ["show", "-s", "--format=%B", hash], {
        encoding: "utf8",
        maxBuffer: 1024 * 1024,
      }),
    }));
}

function main() {
  const [mode, value] = process.argv.slice(2);
  let errors = [];
  if (mode === "--file" && value) {
    errors = checkMessage(value, readFileSync(value, "utf8"));
  } else if (mode === "--range" && value) {
    for (const commit of messagesInRange(value)) {
      errors.push(...checkMessage(commit.hash, commit.message));
    }
  } else {
    console.error("usage: node tools/checkCommitTrailers.mjs (--file <message-file> | --range <git-revision-range>)");
    process.exit(2);
  }

  if (errors.length > 0) {
    console.error("Commit messages must not contain AI or agent attribution trailers.");
    for (const error of errors) console.error(error);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
