#!/usr/bin/env node
// Reads the game's statistics and says which faults are new; with --file it opens one issue about them.
//   STATS_KEY=… node tools/fault-watch.mjs [--url https://…] [--file --repo OWNER/REPO]
// The issue is public and anyone can send the game a made-up report, so nothing free-form from a report goes in it, a place in the
// code or a release included: only the kind, from a fixed list, the count and the fault's number. The rest is on the statistics page.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const MARKER = "<!-- fault watch -->";
const ENOUGH = 3;
const WEEK_BACK = 6;
const KINDS = {
  error: "an error stops something",
  reject: "a step fails",
  gl: "graphics are lost",
  loop: "the page reloads over and over",
  start: "the game does not start",
  shader: "a shader does not build",
  room: "no room is found",
  died: "the page dies",
};

const daysBefore = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** Faults first seen in the last seven days that came at least three times today; `known` holds the numbers already in an issue. */
export function newFaults(stats, today, known = new Set()) {
  const rows = stats.faultsNow;
  if (!Array.isArray(rows) || rows.some((e) => !Number.isFinite(e?.today) || !/^\d{4}-\d{2}-\d{2}$/.test(e.first)))
    throw new Error("the statistics came without today's faults");
  return rows
    .filter((e) => Object.hasOwn(KINDS, e.k) && /^[0-9a-f]{8}$/.test(e.h) && e.today >= ENOUGH && e.first >= daysBefore(today, WEEK_BACK) && !known.has(e.h))
    .sort((x, y) => y.today - x.today)
    .map((e) => ({ kind: KINDS[e.k], hash: e.h, today: Math.floor(e.today), first: e.first }));
}

export const knownIn = (issues) => new Set(issues.flatMap((i) => [...(i.body ?? "").matchAll(/\bfault ([0-9a-f]{8})\b/g)].map((m) => m[1])));

export function issueText(faults) {
  const rows = faults.map((f) => `- **${f.kind}**: ${f.today} times today, first seen ${f.first} (fault ${f.hash})`);
  return {
    title: `Players meet a new fault: ${faults[0].kind}`,
    body: `${MARKER}\n## Problem\n\nThe game reported faults that are new this week:\n\n${rows.join("\n")}\n\nThe messages, releases and places in the code are on the statistics page, under the same numbers. Reports can be made up by anyone, so check that the fault is real before changing anything.\n\n## Spec\n\n- **Goal:** the fault no longer happens, or it is known to be harmless.\n- **Done when:** the cause is fixed and released, or this issue says why nothing needs to change. While this issue is open no other is filed.\n`,
  };
}

async function main(args) {
  const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const url = value("--url") ?? "https://levi-simulator.rotsi.workers.dev";
  if (!process.env.STATS_KEY) throw new Error("STATS_KEY is not set");
  const res = await fetch(new URL("/api/stats", url), { headers: { authorization: `Bearer ${process.env.STATS_KEY}` }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`the statistics answered ${res.status}`);
  const stats = await res.json();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki", year: "numeric", month: "2-digit", day: "2-digit" }).format(stats.t);
  const repo = value("--repo");
  const file = args.includes("--file");
  if (file && !/^[\w.-]+\/[\w.-]+$/.test(repo ?? "")) throw new Error("--file needs --repo OWNER/REPO");
  const gh = (...a) => JSON.parse(execFileSync("gh", ["api", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }));
  let known = new Set();
  if (file) {
    const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
    const mine = [];
    for (let page = 1; ; page++) {
      const list = gh(`repos/${repo}/issues?state=all&creator=app%2Fgithub-actions&since=${since}&per_page=100&page=${page}`);
      mine.push(...list.filter((i) => i.body?.startsWith(MARKER)));
      if (list.length < 100) break;
    }
    const open = mine.find((i) => i.state === "open");
    if (open) return console.log(`fault-watch: issue ${open.html_url} is still open`);
    known = knownIn(mine);
  }
  const faults = newFaults(stats, today, known);
  if (!faults.length) return console.log("fault-watch: nothing new");
  const { title, body } = issueText(faults);
  if (!file) return console.log(`${title}\n\n${body}`);
  console.log(`fault-watch: filed ${gh(`repos/${repo}/issues`, "-f", `title=${title}`, "-f", `body=${body}`).html_url}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main(process.argv.slice(2)).catch((e) => {
    console.error(`fault-watch: ${e.message}`);
    process.exit(1);
  });
