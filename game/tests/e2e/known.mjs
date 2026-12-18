// Known failures on main (known-failures.txt): `match <list> <test> <log>`, `unseen <list> <out> <test>…`, `check <list>`.
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const V = /^(\[[0-9.]+s\] )?/; // log lines carry an elapsed-time prefix
// as tests/e2e/lib.mjs decides it: Chromium draws WebGL in software off macOS unless E2E_RENDER=gpu
const SOFTWARE = (process.env.E2E_RENDER ?? (process.platform === "darwin" ? "gpu" : "software")) === "software";

export function parseKnown(text, software = SOFTWARE) {
  const entries = [];
  for (const [i, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(\S+)\s+#(\d+)\s+(?:(software)\s+)?(.+)$/.exec(line);
    if (!m) throw new Error(`known-failures.txt:${i + 1}: expected "<test> #<issue> [software] <regex>", got: ${line}`);
    const check = new RegExp(m[4]);
    if (m[3] && !software) continue;
    entries.push({ test: m[1], issue: Number(m[2]), check, source: m[4] });
  }
  return entries;
}

export function failLines(log) {
  const out = [];
  for (const line of log.split("\n")) {
    const rest = line.replace(V, "");
    if (rest.startsWith("FAIL ")) out.push(rest.slice(5));
  }
  return out;
}

export function knownIssues(entries, test, log) {
  const mine = entries.filter((e) => e.test === test);
  const fails = failLines(log);
  if (fails.length === 0 || mine.length === 0) return null;
  const issues = new Set();
  for (const f of fails) {
    const e = mine.find((k) => k.check.test(f));
    if (!e) return null;
    issues.add(e.issue);
  }
  return [...issues].sort((a, b) => a - b);
}

export function unseen(entries, test, log) {
  // a skipped test, or one that never got going, says nothing about its checks
  const ran = log.split("\n").map((l) => l.replace(V, ""));
  if (ran.some((l) => l.startsWith("SKIP ")) || !ran.some((l) => l.startsWith("PASS ") || l.startsWith("FAIL "))) return [];
  const fails = failLines(log);
  return entries.filter((e) => e.test === test && !fails.some((f) => e.check.test(f)));
}

const read = (file) => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, list, ...rest] = process.argv.slice(2);
  let entries;
  try {
    entries = parseKnown(read(list));
  } catch (e) {
    console.error(String(e.message));
    process.exit(2);
  }
  if (mode === "check") {
  } else if (mode === "match") {
    const [test, log] = rest;
    const issues = knownIssues(entries, test, read(log));
    if (!issues) process.exit(1);
    console.log(issues.map((n) => `#${n}`).join(" "));
  } else if (mode === "unseen") {
    const [out, ...tests] = rest;
    for (const t of tests) {
      for (const e of unseen(entries, t, read(`${out}/${t}.log`))) {
        console.log(`known failure did not occur: ${t}: /${e.source}/ (#${e.issue})`);
      }
    }
  } else {
    console.error("usage: node known.mjs match <list> <test> <log> | unseen <list> <out> <test>... | check <list>");
    process.exit(2);
  }
}
