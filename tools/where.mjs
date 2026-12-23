#!/usr/bin/env node
// Finds the line of code behind an error on the statistics page.
//   node tools/where.mjs v1.0.120 'app-Ab12Cd34.js:3:1200<sim-Ef56Gh78.js:1:98'
// It builds that release (a tag or a commit) again with source maps in a temporary folder, which gives the same file names.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [release = "", ...rest] = process.argv.slice(2);
const where = rest
  .join(" ")
  .trim()
  .split(/[\s<]+/)
  .join("<");
if (!/^\w[\w.-]*$/.test(release) || !/^[\w.-]+:\d+:\d+(<[\w.-]+:\d+:\d+)*$/.test(where)) {
  console.error("Usage: node tools/where.mjs RELEASE 'FILE.js:LINE:COLUMN<FILE.js:LINE:COLUMN'");
  process.exit(2);
}
const repo = resolve(fileURLToPath(import.meta.url), "../..");
const git = (...a) =>
  execFileSync("git", ["-C", repo, ...a], { stdio: ["ignore", "pipe", "pipe"] })
    .toString()
    .trim();
const name = release.replace(/^(preview|branch)-/, "");
if (/^v\d/.test(release)) spawnSync("git", ["-C", repo, "-c", "gc.auto=0", "fetch", "-q", "origin", "tag", release, "--no-tags"], { stdio: "ignore" });
const found = spawnSync("git", ["-C", repo, "rev-parse", "--verify", "--quiet", `${name}^{commit}`]);
if (found.status !== 0) {
  console.error(`where: no release or commit "${name}" in this checkout; fetch it first (git fetch origin)`);
  process.exit(1);
}
const commit = found.stdout.toString().trim();
const dir = mkdtempSync(join(tmpdir(), "levi-where-"));
const tree = join(dir, "release");
let missing = 0;
try {
  git("worktree", "add", "-q", "--detach", tree, commit);
  // a link to the folder would change the paths that the file names are made from, so it is a copy: of links, or a clone on a Mac
  const [from, to] = [join(repo, "game/node_modules"), join(tree, "game/node_modules")];
  const copied = ["-al", "-Rc", "-R"].some((how) => {
    rmSync(to, { recursive: true, force: true });
    return spawnSync("cp", [how, from, to], { stdio: "ignore" }).status === 0;
  });
  if (!copied) throw new Error("could not copy node_modules");
  const version = name === release && !/^v\d/.test(release) ? "" : release.replace(/^(preview|branch)-/, "$1 ");
  execFileSync("node", ["node_modules/vite/bin/vite.js", "build", "--sourcemap", "hidden", "--logLevel", "error"], {
    cwd: join(tree, "game"),
    env: { ...process.env, VITE_RELEASE_VERSION: version },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (const at of where.split("<")) {
    const [file, line, column] = at.split(":");
    const map = join(tree, "game/dist/assets", `${file}.map`);
    if (!existsSync(map)) {
      missing++;
      console.log(`${at}  not in this release's build (were its packages the ones installed here?)`);
      continue;
    }
    const o = new SourceMap(JSON.parse(readFileSync(map, "utf8"))).findOrigin(Number(line), Number(column));
    const path = o.fileName ? resolve(tree, "game/dist/assets", o.fileName) : "";
    const text = path && existsSync(path) ? readFileSync(path, "utf8").split("\n")[o.lineNumber - 1].trim() : "";
    console.log(path ? `${path.slice(tree.length + 1)}:${o.lineNumber}  ${text.slice(0, 160)}` : `${at}  no source for this place`);
  }
} finally {
  spawnSync("git", ["-C", repo, "worktree", "remove", "--force", tree], { stdio: "ignore" });
  rmSync(dir, { recursive: true, force: true });
  spawnSync("git", ["-C", repo, "worktree", "prune"], { stdio: "ignore" });
}
process.exit(missing ? 1 : 0);
