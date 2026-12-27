#!/usr/bin/env node
// Reads the game's statistics and says which faults are new; with --file it opens one issue about them.
// It also opens one when the talking villager's language model fails more often than it answers.
//   STATS_KEY=… node tools/fault-watch.mjs [--url https://…] [--file --repo OWNER/REPO]
// The issue is public and anyone can send the game a made-up report, so nothing free-form from a report goes in it, a place in the
// code or a release included: only the kind, from a fixed list, the count and the fault's number. The rest is on the statistics page.
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export const MARKER = "<!-- fault watch -->";
const ENOUGH = 3;
// The server keeps 14 days back: a fault seen every day looks first seen that long ago, so one day less can still be called new.
const DAYS_BACK = 13;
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

export const MODEL_MARKER = "<!-- model watch -->";
const MODEL_HOURS = 24;
// A fix closes the issue when it merges and goes live some 15 minutes later.
const RELEASE_MS = 3_600_000;

const daysBefore = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** Faults first seen lately that came at least three times since yesterday; `known` holds the numbers already in an issue. */
export function newFaults(stats, today, known = new Set()) {
  const rows = stats.faultsNow;
  if (!Array.isArray(rows) || rows.some((e) => !Number.isFinite(e?.lately) || !/^\d{4}-\d{2}-\d{2}$/.test(e.first)))
    throw new Error("the statistics came without the latest faults");
  return rows
    .filter((e) => Object.hasOwn(KINDS, e.k) && /^[0-9a-f]{8}$/.test(e.h) && e.lately >= ENOUGH && e.first >= daysBefore(today, DAYS_BACK) && !known.has(e.h))
    .sort((x, y) => y.lately - x.lately)
    .map((e) => ({ kind: KINDS[e.k], hash: e.h, times: Math.floor(e.lately), first: e.first }));
}

export const knownIn = (issues) => new Set(issues.flatMap((i) => [...(i.body ?? "").matchAll(/\bfault ([0-9a-f]{8})\b/g)].map((m) => m[1])));

export function issueText(faults) {
  const rows = faults.map((f) => `- **${f.kind}**: ${f.times} times since yesterday, first seen ${f.first} (fault ${f.hash})`);
  return {
    title: `Players meet a new fault: ${faults[0].kind}`,
    body: `${MARKER}\n## Problem\n\nThe game reported new faults:\n\n${rows.join("\n")}\n\nThe messages, releases and places in the code are on the statistics page, under the same numbers. Reports can be made up by anyone, so check that the fault is real before changing anything.\n\n## Spec\n\n- **Goal:** the fault no longer happens, or it is known to be harmless.\n- **Done when:** the cause is fixed and released, or this issue says why nothing needs to change. While this issue is open no other is filed.\n`,
  };
}

/** Set when the model failed at least three times and more often than it answered, in the last day and since `since`. */
export function silentModel(stats, since = 0) {
  if (!Array.isArray(stats.hours) || !Number.isFinite(stats.t)) throw new Error("the statistics came without the hours");
  const from = Math.max(stats.t - MODEL_HOURS * 3_600_000, since);
  const count = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  let answers = 0;
  let faults = 0;
  for (const h of stats.hours) {
    if (!(h?.t > from)) continue;
    answers += count(h.f?.["villager:answer"]);
    faults += count(h.f?.["villager:fault"]);
  }
  return faults >= ENOUGH && faults > answers ? { answers, faults } : null;
}

export function modelIssueText({ answers, faults }) {
  return {
    title: "Lift-Lauri's language model has stopped answering",
    body: `${MODEL_MARKER}\n## Problem\n\nIn the last ${MODEL_HOURS} hours the talking villager's language model, or the day's counter that it waits for, failed ${faults} times and answered ${answers} times. Players who talk to him get only his written lines.\n\nThe statistics page counts each reason for no answer, and the Worker's log says why under \`[villager]\`. The free daily amount of the model starts over at 00:00 UTC, and previews use the same amount.\n\n## Spec\n\n- **Goal:** he answers again, or he is switched off (\`TALKING_VILLAGER_ENABLED\` in \`game/src/flags.ts\`).\n- **Done when:** the cause is fixed and released, or this issue says why nothing needs to change. While this issue is open no other is filed about the model.\n`,
  };
}

function fileIssue(repo, title, body) {
  const post = (...more) =>
    JSON.parse(
      execFileSync("gh", ["api", `repos/${repo}/issues`, "-f", `title=${title}`, "-f", `body=${body}`, ...more], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
    );
  let issue;
  try {
    issue = post("-f", "type=Bug");
  } catch (e) {
    // The workflow token may not be allowed to set a type; an issue without one still tells people.
    if (!/HTTP (403|422)/.test(e.stderr)) throw e;
    issue = post();
  }
  try {
    const script = fileURLToPath(new URL("set_priority.sh", import.meta.url));
    execFileSync("bash", [script, "--confirm", String(issue.number), "high"], { env: { ...process.env, GH_REPO: repo }, stdio: "inherit" });
  } catch {
    console.error(`fault-watch: could not set the priority of issue #${issue.number}`);
  }
  return issue.html_url;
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
  const mine = [];
  if (file) {
    // Every earlier issue, however old: a fault that skips the one day the server keeps longest looks new again.
    for (let page = 1; ; page++) {
      const list = gh(`repos/${repo}/issues?state=all&creator=app%2Fgithub-actions&per_page=100&page=${page}`);
      mine.push(...list.filter((i) => i.body?.startsWith(MARKER) || i.body?.startsWith(MODEL_MARKER)));
      if (list.length < 100) break;
    }
  }
  const openWith = (marker) => mine.find((i) => i.state === "open" && i.body.startsWith(marker));
  const tellModel = () => {
    // Hours before the last such issue was closed were told of already.
    const closed = Math.max(0, ...mine.filter((i) => i.body.startsWith(MODEL_MARKER)).map((i) => Date.parse(i.closed_at) + RELEASE_MS || 0));
    const silent = silentModel(stats, closed);
    if (!silent) return;
    const { title, body } = modelIssueText(silent);
    if (!file) return console.log(`${title}\n\n${body}`);
    if (openWith(MODEL_MARKER)) return console.log(`fault-watch: issue ${openWith(MODEL_MARKER).html_url} is still open`);
    console.log(`fault-watch: filed ${fileIssue(repo, title, body)}`);
  };
  const tellFaults = () => {
    if (openWith(MARKER)) return console.log(`fault-watch: issue ${openWith(MARKER).html_url} is still open`);
    const faults = newFaults(stats, today, knownIn(mine));
    if (!faults.length) return console.log("fault-watch: nothing new");
    const { title, body } = issueText(faults);
    if (!file) return console.log(`${title}\n\n${body}`);
    console.log(`fault-watch: filed ${fileIssue(repo, title, body)}`);
  };
  const failed = [];
  for (const tell of [tellModel, tellFaults]) {
    try {
      tell();
    } catch (e) {
      failed.push(e);
    }
  }
  if (failed.length) throw failed[0];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main(process.argv.slice(2)).catch((e) => {
    console.error(`fault-watch: ${e.message}`);
    process.exit(1);
  });
