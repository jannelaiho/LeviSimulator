import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { leftMainAt } from "./e2e/helpers/leftMain.mjs";

const dir = mkdtempSync(path.join(tmpdir(), "leftmain-"));
const git = (...args) =>
  execFileSync("git", ["-C", dir, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  }).trim();
const commit = (text) => {
  git("commit", "-q", "--allow-empty", "--no-verify", "-m", text);
  return git("rev-parse", "HEAD");
};
try {
  git("init", "-q", "-b", "main");
  const old = commit("old");
  const newer = commit("somebody else's change");
  const work = commit("the branch's own change");
  assert.throws(() => leftMainAt(dir, "HEAD", "owner/game"), /no remote has a main/);

  git("remote", "add", "origin", "https://github.com/owner/game");
  git("update-ref", "refs/remotes/origin/main", old);
  assert.equal(leftMainAt(dir, "HEAD", "owner/game"), old);

  git("remote", "add", "github", "git@github.com:Owner/game.git");
  git("update-ref", "refs/remotes/github/main", newer);
  assert.equal(leftMainAt(dir, "HEAD", "owner/game"), newer, "a stale origin does not count");
  git("update-ref", "refs/remotes/origin/main", newer);
  git("update-ref", "refs/remotes/github/main", old);
  assert.equal(leftMainAt(dir, "HEAD", "owner/game"), newer, "whichever remote is the stale one");

  git("remote", "add", "fork", "https://github.com/somebody/game.git");
  git("update-ref", "refs/remotes/fork/main", work);
  assert.equal(leftMainAt(dir, "HEAD", "owner/game"), newer, "a fork's main is not main");
  assert.equal(leftMainAt(dir, "HEAD", null), work, "without a name every remote is asked");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log("leftmain-unit: OK");
