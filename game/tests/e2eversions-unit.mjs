import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildFile, checkoutState } from "./e2e/helpers/versions.mjs";

const root = mkdtempSync(path.join(tmpdir(), "levi-versions-unit-"));
const dist = path.join(root, "dist");
mkdirSync(path.join(dist, "assets"), { recursive: true });
for (const file of ["index.html", "assets/main-Ab1.js", "assets/å b.json"]) writeFileSync(path.join(dist, file), "");
writeFileSync(path.join(root, "secret"), "");

assert.equal(buildFile(dist, "/"), path.join(dist, "index.html"));
assert.equal(buildFile(dist, "/assets/main-Ab1.js"), path.join(dist, "assets/main-Ab1.js"));
assert.equal(buildFile(dist, "/assets/%C3%A5%20b.json"), path.join(dist, "assets/å b.json"));
assert.equal(buildFile(dist, "/assets/main-Old.js"), null, "a file of another build is missing");
assert.equal(buildFile(dist, "/assets"), null, "a folder is not a file");
assert.equal(buildFile(dist, "/%2e%2e/secret"), null, "nothing outside the build is served");
assert.equal(buildFile(dist, "/%zz"), null, "a broken address is missing, not an error");

const repo = path.join(root, "repo");
mkdirSync(repo);
const git = (...args) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
git("init", "-q");
writeFileSync(path.join(repo, "a.ts"), "1");
git("add", ".");
git("commit", "-qm", "a");
const head = git("rev-parse", "--short=8", "HEAD").trim();
assert.equal(checkoutState(repo), `${head}, nothing uncommitted`);
writeFileSync(path.join(repo, "a.ts"), "2");
mkdirSync(path.join(repo, "new"));
writeFileSync(path.join(repo, "new/b.ts"), "");
assert.equal(checkoutState(repo), `${head} with uncommitted changes:\n M a.ts\n?? new/b.ts`);

rmSync(root, { recursive: true });
console.log("e2e versions unit: ALL OK");
