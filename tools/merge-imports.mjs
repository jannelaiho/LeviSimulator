#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const USAGE = `Join the import lines of two commits that clash nowhere else.

Usage:
  tools/merge-imports.mjs REPO_DIR BASE MAIN BRANCH [--write | --same-as TREE] FILE...

FILE... are the files in which git cannot merge BRANCH into MAIN, whose common ancestor is BASE. In each, the names that either side added to
the imports at the top are kept, main's first, and those that either side removed are left out. Everything below the imports must merge in git by itself.
Without an option it only says whether that works. --write puts the result into the files of REPO_DIR. --same-as asks whether TREE
holds exactly this result, or the same with the branch's names first, which is how tools/merge-pr.sh knows that nothing else was
changed in a merge.
Exit codes: 0 yes, 1 a clash in any other line (or TREE differs), 2 it could not be tried.
Nothing of either commit is run. The type-checks and lint judge the result: a kept name may no longer exist or be used.`;

const WIDTH = 160;
const MARKER = 60;

const nameText = (n) => `${n.type ? "type " : ""}${n.imported === n.local ? n.local : `${n.imported} as ${n.local}`}`;
const nameOf = (text) => {
  const m = /^(type )?([\w$]+)(?: as ([\w$]+))?$/.exec(text);
  return m && { type: Boolean(m[1]), imported: m[2], local: m[3] ?? m[2] };
};
const oneLine = (s) => {
  const what = [s.byDefault, s.whole && `* as ${s.whole}`, s.names.length && `{ ${s.names.map(nameText).join(", ")} }`].filter(Boolean).join(", ");
  return `import ${s.type ? "type " : ""}${what ? `${what} from ` : ""}"${s.from}";`;
};
const formatted = (s) => {
  const line = oneLine(s);
  if (line.length <= WIDTH || s.names.length < 2) return line;
  return `${line.slice(0, line.indexOf("{") + 1)}\n${s.names.map((n) => `  ${nameText(n)},\n`).join("")}} from "${s.from}";`;
};

/** The import statement on one line, or null for anything that would not be printed back the same. */
export function parseImport(line) {
  const m = /^import (type )?(?:([\w$]+)(?:, )?)?(?:\* as ([\w$]+)|\{ ([^{}]*) \})?(?: from )?"([^"\\]+)";$/.exec(line);
  if (!m) return null;
  const names = m[4] ? m[4].split(", ").map(nameOf) : [];
  if (names.includes(null) || (m[2] && m[3])) return null;
  const s = { type: Boolean(m[1]), byDefault: m[2], whole: m[3], names, from: m[5] };
  return oneLine(s) === line ? s : null;
}

/** The lines of a file with each import statement at its top on one line, and how many lines that top has. */
function flatten(lines, isFormatted) {
  const out = [];
  let i = 0;
  let top = 0;
  while (i < lines.length) {
    const line = lines[i];
    let end = i;
    if (line.startsWith("import ")) {
      if (line.endsWith("{")) while (end < lines.length && !lines[end].startsWith("}")) end++;
      const raw = lines.slice(i, end + 1);
      const s = parseImport(end === i ? line : `${line} ${raw.slice(1, -1).join(" ").replace(/ +/g, " ").trim().replace(/,$/, "")} ${raw.at(-1)}`);
      if (!s || (isFormatted && formatted(s) !== raw.join("\n"))) break;
      out.push(oneLine(s));
      top = out.length;
    } else {
      if (line.startsWith("/*")) while (end < lines.length && !lines[end].includes("*/")) end++;
      else if (line !== "" && !line.startsWith("//") && !(i === 0 && line.startsWith("#!"))) break;
      if (end > i ? !lines[end]?.endsWith("*/") : line.startsWith("/*") && !line.endsWith("*/")) break;
      out.push(...lines.slice(i, end + 1));
    }
    i = end + 1;
  }
  const scanned = out.length;
  return { lines: [...out, ...lines.slice(i)], top, scanned };
}

const isWhole = (s) => Boolean(s.whole) || (!s.byDefault && !s.names.length);
const keyOf = (s) => JSON.stringify([s.from, s.type, isWhole(s), s.whole ?? null]);

/** What main has without what the branch removed since `base`, then what the branch added. */
const joinLists = (base, main, branch, id = (x) => x) => {
  const has = (list, x) => list.some((y) => id(y) === id(x));
  return [...main.filter((x) => has(branch, x) || !has(base, x)), ...branch.filter((x) => !has(main, x) && !has(base, x))];
};

/** The import statements of both sides, joined name by name; null when a side has two of a kind from one module or both changed the default name. */
export function joinImports(base, main, branch) {
  const sides = [base, main, branch];
  const [old, ours, theirs] = sides.map((side) => new Map(side.map((s) => [keyOf(s), s])));
  if ([old, ours, theirs].some((side, i) => side.size !== sides[i].length)) return null;
  const order = [...ours.keys()];
  const branchOrder = [...theirs.keys()];
  branchOrder.forEach((key, i) => {
    if (order.includes(key)) return;
    let at = i ? order.indexOf(branchOrder[i - 1]) + 1 : 0;
    while (at < order.length && !theirs.has(order[at])) at++;
    order.splice(at, 0, key);
  });
  const joined = [];
  for (const key of order) {
    const versions = [old, ours, theirs].map((side) => side.get(key));
    const s = versions[1] ?? versions[2];
    if (isWhole(s)) {
      if (joinLists(...versions.map((v) => (v ? [key] : []))).length) joined.push(s);
      continue;
    }
    const byDefault = joinLists(...versions.map((v) => (v?.byDefault ? [v.byDefault] : [])));
    const names = joinLists(...versions.map((v) => v?.names ?? []), nameText);
    if (byDefault.length > 1) return null;
    if (byDefault.length || names.length) joined.push({ ...s, byDefault: byDefault[0], names });
  }
  return joined;
}

/** The merged text, or null when the sides clash in anything but the imports at the top. `byGit` is git's own merge, with its conflict markers. */
export function mergeImports(base, main, branch, byGit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "merge-imports-"));
  let merged;
  try {
    const files = [main, base, branch].map((text, i) => {
      const file = path.join(dir, String(i));
      fs.writeFileSync(file, flatten(text.split("\n"), true).lines.join("\n"));
      return file;
    });
    const r = spawnSync("git", ["merge-file", "-p", "--diff3", `--marker-size=${MARKER}`, ...files], { encoding: "utf8", maxBuffer: 1 << 28 });
    if (r.error || r.status === null || r.status > 127) throw r.error ?? new Error(`git merge-file: ${r.stderr}`);
    merged = r.stdout.split("\n");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const isMark = (line, c) => line?.startsWith(c.repeat(MARKER));
  const out = [];
  for (let i = 0; i < merged.length; i++) {
    if (!isMark(merged[i], "<")) {
      out.push(merged[i]);
      continue;
    }
    if (flatten(out, false).scanned !== out.length) return null;
    const side = (until) => {
      const found = [];
      while (!isMark(merged[++i], until)) found.push(parseImport(merged[i]));
      return found;
    };
    const [ours, old, theirs] = [side("|"), side("="), side(">")];
    const joined = [ours, old, theirs].some((s) => s.includes(null)) ? null : joinImports(old, ours, theirs);
    if (!joined) return null;
    out.push(...joined.map(oneLine));
  }
  const { lines, top } = flatten(out, false);
  const below = lines.slice(top).join("\n");
  const imports = lines.slice(0, top).map((line) => parseImport(line) ?? line);
  const locals = imports.flatMap((s) => (typeof s === "string" ? [] : [s.byDefault, s.whole, ...s.names.map((n) => n.local)].filter(Boolean)));
  if (new Set(locals).size !== locals.length || !byGit.endsWith(`\n${below}`)) return null;
  return [...imports.map((s) => (typeof s === "string" ? s : formatted(s))), below].join("\n");
}

function main([dir, base, mainSide, branch, ...rest]) {
  const write = rest[0] === "--write";
  const tree = rest[0] === "--same-as" ? rest[1] : null;
  const files = rest.slice(write ? 1 : tree ? 2 : 0);
  if (!files.length || files.some((f) => f.startsWith("--"))) throw new Error(USAGE);
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { maxBuffer: 1 << 28 });
  const read = (commit, file) => {
    const [mode, , blob] = git("--literal-pathspecs", "ls-tree", "--full-tree", commit, "--", file).toString().split(/\s/);
    if (mode !== "100644") return null;
    const bytes = git("cat-file", "blob", blob);
    const text = bytes.toString();
    return Buffer.from(text).equals(bytes) ? text : null;
  };
  const tried = spawnSync("git", ["-C", dir, "merge-tree", "--write-tree", "--name-only", "--no-messages", `--merge-base=${base}`, mainSide, branch], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (tried.status !== 0 && tried.status !== 1) throw new Error(`git could not try the merge: ${tried.stderr}`);
  const byGit = tried.stdout.split("\n")[0];
  const results = new Map();
  for (const file of files) {
    if (!/\.(ts|mjs|js)$/.test(file)) return 1;
    const sides = [base, mainSide, branch, byGit].map((commit) => read(commit, file));
    if (sides.includes(null)) return 1;
    const [old, ours, theirs, clash] = sides;
    const result = mergeImports(old, ours, theirs, clash);
    if (result === null) return 1;
    if (tree && ![result, mergeImports(old, theirs, ours, clash)].includes(read(tree, file))) return 1;
    results.set(file, result);
  }
  if (write) for (const [file, result] of results) fs.writeFileSync(path.join(dir, file), result);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  if (["-h", "--help"].includes(process.argv[2])) console.log(USAGE);
  else
    try {
      process.exitCode = main(process.argv.slice(2));
    } catch (e) {
      console.error(`merge-imports: ${e.message}`);
      process.exitCode = 2;
    }
}
