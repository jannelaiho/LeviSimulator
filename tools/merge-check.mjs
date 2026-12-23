#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const USAGE = `Check that a branch still works once it is merged with the newest main.

Usage:
  tools/merge-check.mjs MAIN_SHA HEAD_SHA [--since MAIN_SHA [--near]]

Git can merge two changes without a conflict and still leave main broken. In a temporary worktree this merges HEAD_SHA with
MAIN_SHA, then runs the type-checks, lint, the place id check and the unit and tools tests that depend on files changed on both sides:
by the branch and by main since the branch left it (or since the main named by --since, already checked with this branch).
--near is for what main gained during a check that passed: it leaves out the unit tests that reach the two sides only by
separate ways, and names how many. A file changed on both sides, or one that uses a file the other side changed, still has
its tests run, as do tests that read whole folders and all types, lint and tools tests; Check main runs the rest after the merge.
A test or check that also fails on MAIN_SHA alone is not the branch's fault: it is named and does not count, unless the
branch changes the dependencies (main alone is then not tried, and every failure counts).
Nothing runs when the branch holds MAIN_SHA already, or when either side changed only documents.
Exit codes: 0 fine, 3 the merge conflicts or would break main (the output names the files), 4 it conflicts only in import lines, which
tools/open-pr.sh --merge-main joins, 2 it could not be checked.
Both commits must be in this checkout. The branch's code runs here, so never give it a fork's commit.`;

const DOCUMENT = /\.md$|^docs\/|^\.claude\/skills\//;
const GAME = /^(game|places)\//;
const UNIT = /^game\/tests\/[^/]+-unit\.mjs$/;
const TOOLS_TEST = /^tools\/tests\/[^/]+_test\.sh$/;
const SHOWN = 25;

const importsOf = (text) =>
  [...text.replace(/^\s*(?:import|export) type [^;]*;/gm, "").matchAll(/(?:\bfrom|\bimport|\bURL)\s*\(?\s*["'`]([^"'`\n]+)["'`]/g)].map((m) => m[1]);
const passedOnBy = (text) => {
  const exported = [...text.matchAll(/^\s*export\s*\{([^}]*)\}(?!\s*from)/gm)].flatMap((m) =>
    [...m[1].matchAll(/(?:^|,)\s*(?!type\s)(\w+)/g)].map((n) => n[1]),
  );
  const imported = [...text.matchAll(/^\s*import\s+(?!type\s)([^;"']*?)\s*from\s*["']([^"'\n]+)["']/gm)];
  return [
    ...[...text.matchAll(/^\s*export\s+(?:\*|\{[^}]*\})[^;"']*from\s*["']([^"'\n]+)["']/gm)].map((m) => m[1]),
    ...imported.filter((m) => exported.some((name) => (m[1].match(/\w+/g) ?? []).includes(name))).map((m) => m[2]),
  ];
};
const quotedIn = (text) => [...text.matchAll(/["'`}]([\w@./-]+)["'`]/g)].map((m) => m[1]);
const namesIn = (text) =>
  [...text.replace(/^\s*#.*$/gm, "").matchAll(/(?:\$\{?\w+\}?\/)?([\w.-]+(?:\/[\w.-]+)*\.(?:sh|mjs|py|yml|json|txt|md))\b/g)].map((m) => m[1]);
const scriptsRunBy = (text) =>
  [...text.matchAll(/(?:\$\w+|\$\{\w+\}|\)"?|\b(?:sh|bash|node|python3) )\/?((?:[\w.-]+\/)*[\w.-]+\.(?:sh|mjs|py))\b/g)].map((m) => m[1]);
const modulesIn = (text) => [...text.matchAll(/^\s*(?:from|import) (\w+)/gm)].map((m) => `${m[1]}.py`);
const readerOf = (file) => {
  if (file.startsWith("game/tests/")) return quotedIn;
  if (file.startsWith("tools/tests/")) return (text) => [...namesIn(text), ...modulesIn(text)];
  if (file.endsWith(".py")) return modulesIn;
  return file.endsWith(".sh") ? scriptsRunBy : importsOf;
};

const FOR_ALL_CODE =
  /^\.nvmrc$|^game\/public\/|^(?:game\/src|places)\/(?!.*\.(?:ts|css|md)$)|^game\/(?:worker\/|places\/)?(?:tsconfig[\w.]*|package|package-lock|biome)\.json$|^game\/[^/]+\.(?:jsonc|ts|mjs)$|^game\/tests\/(?:unit|helpers\/(?:shortStacks|ordinaryDay|villageRun|fingerprint))\.mjs$/;
const TESTING = /^game\/tests\//;

/**
 * The tests that depend on a file changed on both sides. `files` lists the merged tree and `read` returns the text of one.
 * `near` leaves out the unit tests that reach the two sides only by separate ways. It keeps those that reach a place where the
 * sides meet (a file both changed, or one that uses a file the other side changed), use both sides themselves or through their
 * helpers, read whole folders or were changed (or a helper of theirs was), and all of them when a side changed what all code depends on.
 */
export function testsForBoth(files, read, ours, theirs, near = false) {
  const known = new Set([...files, ...ours, ...theirs]);
  const present = new Set(files);
  const resolve = (from, name) => {
    for (const dir of [path.posix.dirname(from), "game", "", "tools", "game/src", "game/public/world"]) {
      const base = path.posix.join(dir, name);
      for (const end of ["", ".ts", ".mjs", "/index.ts"]) if (known.has(base + end)) return base + end;
    }
    return null;
  };
  const cache = new Map();
  const uses = (file) => {
    if (!cache.has(file)) {
      const names = present.has(file) && /\.(ts|mjs|js|sh|py)$/.test(file) ? readerOf(file)(read(file)) : [];
      cache.set(
        file,
        names.map((n) => resolve(file, n)).filter((f) => f !== null && !(file.startsWith("tools/") && GAME.test(f))),
      );
    }
    return cache.get(file);
  };
  const passedOn = new Map();
  const follow = (seen, next) => {
    for (const f of seen) for (const n of next(f)) seen.add(n);
    return seen;
  };
  // A file that passes on what it imports does not hide who uses it.
  const passes = (file) => {
    if (!passedOn.has(file)) {
      const names = present.has(file) && file.endsWith(".ts") ? passedOnBy(read(file)) : [];
      passedOn.set(file, names.map((n) => resolve(file, n)).filter(Boolean));
    }
    return passedOn.get(file);
  };
  const usesThrough = (file) => follow(new Set(uses(file)), passes);
  const changed = [...ours, ...theirs];
  const all = !near || changed.some((f) => FOR_ALL_CODE.test(f));
  const meeting = (side, other) => side.filter((f) => other.includes(f) || other.some((o) => usesThrough(f).has(o)));
  const meetings = all ? [] : [...meeting(ours, theirs), ...meeting(theirs, ours)];
  return files
    .filter((f) => UNIT.test(f) || TOOLS_TEST.test(f))
    .filter((test) => {
      const seen = follow(new Set([test]), uses);
      const readsFolders = [...seen].some((f) => f.startsWith("game/tests/") && present.has(f) && read(f).includes("readdirSync"));
      const touched = (side, by = seen) => side.some((f) => by.has(f) || (readsFolders && GAME.test(f)));
      if (!touched(ours) || !touched(theirs)) return false;
      if (all || TOOLS_TEST.test(test) || meetings.some((f) => seen.has(f))) return true;
      const own = follow(new Set([test]), (f) => (TESTING.test(f) ? usesThrough(f) : []));
      return changed.some((f) => TESTING.test(f) && seen.has(f)) || (touched(ours, own) && touched(theirs, own));
    });
}

const lines = (s) => s.split("\n").filter(Boolean);

class Unchecked extends Error {}

async function main(argv) {
  const [mainSha, headSha, ...rest] = argv;
  if (!mainSha || !headSha || !(rest.length === 0 || (rest[0] === "--since" && (rest.length === 2 || (rest.length === 3 && rest[2] === "--near")))))
    throw new Unchecked(USAGE);
  const started = Date.now();
  const say = (s) => console.log(`merge-check: ${s}`);
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
  const root = git("rev-parse", "--show-toplevel");
  process.chdir(root);
  const base = git("merge-base", mainSha, headSha);
  if (base === git("rev-parse", mainSha)) {
    say("the branch already holds the newest main; nothing to check");
    return 0;
  }

  let tree;
  try {
    tree = git("-c", "core.quotePath=false", "merge-tree", "--write-tree", "--name-only", "--no-messages", mainSha, headSha);
  } catch (e) {
    if (e.status !== 1) throw e;
    const files = [...new Set(lines(e.stdout).slice(1))];
    const { status } = spawnSync(process.execPath, [path.join(import.meta.dirname, "merge-imports.mjs"), root, base, mainSha, headSha, ...files], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    say(`the branch conflicts with the newest main${status === 0 ? ", only in import lines," : ""} in:\n${files.map((f) => `  ${f}`).join("\n")}`);
    return status === 0 ? 4 : 3;
  }
  const changed = (from, to) => lines(git("-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", from, to));
  const ours = changed(base, headSha);
  const theirs = changed(rest[1] ?? base, mainSha);
  if (ours.every((f) => DOCUMENT.test(f)) || theirs.every((f) => DOCUMENT.test(f))) {
    say("one side changed only documents; nothing to check");
    return 0;
  }

  const who = ["-c", "user.name=merge-check", "-c", "user.email=merge-check@localhost"];
  const merged = git(...who, "commit-tree", tree, "-p", mainSha, "-p", headSha, "-m", "merge-check");
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "merge-check-")));
  const work = path.join(temp, "tree");
  const modules = path.join(work, "game/node_modules");
  const children = new Set();
  const stopChildren = (signal) => {
    for (const c of children)
      try {
        process.kill(-c.pid, signal);
      } catch {}
  };
  const cleanUp = () => {
    stopChildren("SIGKILL");
    if (fs.lstatSync(modules, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(modules);
    if (fs.existsSync(work)) git("worktree", "remove", "--force", work);
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  };
  for (const [signal, code] of [
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
  ])
    process.on(signal, () => {
      cleanUp();
      process.exit(code);
    });

  const run = (command, args, cwd = path.join(work, "game")) =>
    new Promise((done, reject) => {
      const child = spawn(command, args, { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"] });
      children.add(child);
      let out = "";
      child.stdout.setEncoding("utf8").on("data", (d) => (out += d));
      child.stderr.setEncoding("utf8").on("data", (d) => (out += d));
      child.on("error", reject);
      child.on("close", (code) => {
        children.delete(child);
        done({ code, out });
      });
    });
  const must = async (what, ...command) => {
    const { code, out } = await run(...command);
    if (code !== 0) throw new Unchecked(`could not ${what} (exit ${code}):\n${out.trimEnd().split("\n").slice(-SHOWN).join("\n")}`);
  };

  // Each check answers with what failed as { name: detail }, where the name is the same whichever commit it ran on.
  const typeCheck = (project) => async () => {
    const { code, out } = await run(path.join(modules, ".bin/tsc"), ["--noEmit", "--pretty", "false", "-p", project]);
    const found = {};
    for (const l of lines(out)) {
      const at = /^(\S.*?)\(\d+,\d+\): (error TS.*)$/.exec(l);
      if (at) found[`${path.posix.join("game", at[1])}: ${at[2]}`] = l;
    }
    return code === 0 || Object.keys(found).length ? found : { [`type-check of ${project}`]: out };
  };
  const plain = (name, command, args, cwd) => async () => {
    const { code, out } = await run(command, args, cwd);
    return code === 0 ? {} : { [name]: out };
  };
  const unitTests = (tests) => async () => {
    const { code, out } = await run(process.execPath, ["tests/unit.mjs", ...tests.map((t) => path.posix.basename(t))]);
    if (code === 0) return {};
    const failed = [...out.matchAll(/^UNIT FAILED: (.*)$/gm)].map((m) => m[1]);
    const output = (f) => out.split(/^--- /m).find((part) => part.startsWith(`${f} `)) ?? "";
    const why = (f) => lines(output(f)).filter((l) => l.startsWith("FAIL"));
    return failed.length ? Object.fromEntries(failed.map((f) => [`game/tests/${f}`, why(f).join("\n") || output(f)])) : { "unit tests": out };
  };
  // as tools/tests/run.sh sets
  const NO_GIT_CLEANUP = ["GIT_CONFIG_COUNT=1", "GIT_CONFIG_KEY_0=gc.auto", "GIT_CONFIG_VALUE_0=0"];
  const toolsTests = (tests) => async () => {
    const found = {};
    const queue = [...tests];
    const worker = async () => {
      for (let t = queue.shift(); t; t = queue.shift()) {
        const { code, out } = await run("env", [...NO_GIT_CLEANUP, "bash", t], work);
        if (code !== 0) found[t] = out;
      }
    };
    await Promise.all(Array.from({ length: os.availableParallelism() }, worker));
    return found;
  };

  try {
    git("worktree", "add", "-q", "--detach", work, merged);
    const files = lines(git("-C", work, "ls-files"));
    const read = (f) => fs.readFileSync(path.join(work, f), "utf8");
    const tests = testsForBoth(files, read, ours, theirs, rest[2] === "--near");
    const leftOut = rest[2] === "--near" ? testsForBoth(files, read, ours, theirs).length - tests.length : 0;
    const lock = "game/package-lock.json";
    if (fs.readFileSync(path.join(work, lock), "utf8") === fs.readFileSync(path.join(root, lock), "utf8")) {
      await must("install the game's dependencies", "sh", [path.join(root, "tools/ensure-game-deps.sh")], root);
      fs.symlinkSync(path.join(root, "game/node_modules"), modules);
    } else await must("install the merge's dependencies", "npm", ["ci", "--no-audit", "--no-fund"]);

    const units = tests.filter((t) => UNIT.test(t));
    const tools = tests.filter((t) => TOOLS_TEST.test(t));
    const quick = [
      typeCheck("."),
      typeCheck("worker"),
      plain("lint and format (npm run check)", "npm", ["run", "--silent", "check"]),
      plain("tools/check-place-ids.mjs", process.execPath, ["tools/check-place-ids.mjs"], work),
    ];
    const runAll = async (checks) => Object.assign({}, ...(await Promise.all(checks.map((c) => c()))));
    const onMain = new Set(lines(git("ls-tree", "-r", "--name-only", mainSha)));
    const sameModules = git("rev-parse", `${mainSha}:${lock}`) === git("rev-parse", `${merged}:${lock}`);
    // `failed` without what fails on main alone too; `again` runs the same checks there.
    const branchsFault = async (failed, again) => {
      if (!Object.keys(failed).length || !sameModules) return failed;
      git("-C", work, "checkout", "-q", "--detach", mainSha);
      const alone = await again();
      git("-C", work, "checkout", "-q", "--detach", merged);
      const old = Object.keys(failed).filter((name) => name in alone);
      if (old.length) say(`warning: main fails these without the branch, so they do not count: ${old.join("; ")}`);
      return Object.fromEntries(Object.entries(failed).filter(([name]) => !(name in alone)));
    };
    say(
      `checking the merge with ${mainSha.slice(0, 9)}: types, lint, ${units.length} unit and ${tools.length} tools tests${leftOut ? `; ${leftOut} that main and the branch reach only by separate ways are left to Check main` : ""}`,
    );
    let failed = await branchsFault(await runAll(quick), () => runAll(quick));
    if (!Object.keys(failed).length)
      for (const [some, checks] of [
        [units, unitTests],
        [tools, toolsTests],
      ]) {
        const found = some.length ? await checks(some)() : {};
        const redo = Object.keys(found).filter((t) => onMain.has(t));
        failed = { ...failed, ...(await branchsFault(found, redo.length ? checks(redo) : async () => ({}))) };
      }
    const names = Object.keys(failed);
    if (names.length) {
      const details = names.map((n) => `${n}\n${lines(failed[n]).slice(-SHOWN).join("\n").replace(/^/gm, "    ")}`);
      say(`merging would break main; these pass on main alone:\n${details.slice(0, SHOWN).join("\n")}`);
      if (names.length > SHOWN) say(`and ${names.length - SHOWN} more`);
      return 3;
    }
    say(`the merge is fine (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    return 0;
  } finally {
    cleanUp();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  if (["-h", "--help"].includes(process.argv[2])) console.log(USAGE);
  else
    main(process.argv.slice(2)).then(
      (code) => {
        process.exitCode = code;
      },
      (e) => {
        console.error(`merge-check: ${e instanceof Unchecked ? e.message : `could not check the merge: ${e.stderr || e.stack}`}`);
        process.exitCode = 2;
      },
    );
}
