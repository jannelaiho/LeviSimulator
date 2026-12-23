import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { looksMark, noteShadersPassed, shadersMark, shadersPassed, sheetName, sheetsMissing } from "./helpers/doneFor.mjs";

const repo = mkdtempSync(path.join(tmpdir(), "donefor-"));
const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args], { encoding: "utf8" }).trim();
const write = (file, text) => {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  writeFileSync(path.join(repo, file), text);
};
const commit = () => {
  git("add", "-A");
  git("commit", "-qm", "x");
  return git("rev-parse", "HEAD");
};

try {
  git("init", "-qb", "main");
  const lines = Array.from({ length: 40 }, (_, i) => `const l${i} = ${i};\n`);
  write("game/src/world/sky.ts", lines.join(""));
  const base = commit();
  git("checkout", "-qb", "work");
  assert.equal(looksMark(repo, base), "", "nothing changed");

  write("game/src/world/sky.ts", lines.join("").replace("l30 = 30", "l30 = 31"));
  write("game/src/world/new.ts", "export const a = 1;\n");
  const status = git("status", "--porcelain");
  const looks = looksMark(repo, base);
  const shaders = shadersMark(repo, base);
  assert.match(looks, /^[0-9a-f]{12}$/);
  assert.equal(git("status", "--porcelain"), status, "asking leaves the index alone");
  commit();
  assert.equal(looksMark(repo, base, "HEAD"), looks, "committing what was pictured, a new file too");
  assert.equal(shadersMark(repo, base, "HEAD"), shaders);

  write("game/tests/x-unit.mjs", "1;\n");
  write("game/src/net/x.ts", "export const n = 1;\n");
  write("docs/x.md", "x\n");
  commit();
  assert.equal(looksMark(repo, base, "HEAD"), looks, "tests, messages and documents draw nothing");
  assert.equal(shadersMark(repo, base, "HEAD"), shaders);

  git("checkout", "-q", "main");
  write("game/src/world/sky.ts", `const first = 0;\n${lines.join("")}`);
  write("game/src/world/other.ts", "export const o = 1;\n");
  const newer = commit();
  git("checkout", "-q", "work");
  git("merge", "-q", "--no-edit", "main");
  assert.equal(looksMark(repo, newer, "HEAD"), looks, "main was merged in, which moved the lines");
  assert.equal(shadersMark(repo, newer, "HEAD"), shaders);

  write("game/src/ui/plate.ts", "export const g = `vec3 a;`;\n");
  assert.equal(looksMark(repo, newer), looks, "a menu");
  assert.notEqual(shadersMark(repo, newer), shaders, "shader text in a menu");
  rmSync(path.join(repo, "game/src/ui/plate.ts"));

  for (const [file, content] of [
    ["game/src/world/new.ts", "export const a = 2;\n"],
    ["game/public/models/deer.bin", Buffer.from([0, 1, 2])],
    ["places/levi/content/house.ts", "export const w = 3;\n"],
  ]) {
    const before = looksMark(repo, newer);
    write(file, content);
    assert.notEqual(looksMark(repo, newer), before, `${file} changed after the pictures`);
  }
  const model = looksMark(repo, newer);
  write("game/public/models/deer.bin", Buffer.from([0, 1, 3]));
  assert.notEqual(looksMark(repo, newer), model, "the bytes of a model count");
  rmSync(path.join(repo, "game/src/world/new.ts"));
  assert.match(looksMark(repo, newer), /^[0-9a-f]{12}$/, "a file was deleted");

  assert(!shadersPassed(repo, shaders), "no check was noted yet");
  noteShadersPassed(repo, shaders);
  assert(shadersPassed(repo, shaders));
  assert(!shadersPassed(repo, "0123456789ab"), "a check of another state");
  assert(!shadersPassed(repo, ""), "no mark is never a passed check");
} finally {
  rmSync(repo, { recursive: true, force: true });
}

const M = "0123456789ab";
const link = (style, mark) => `![s](https://github.com/o/r/blob/pr-assets/pr/x/${sheetName(style, mark).replace(".jpg", "-d30028ccf8.jpg")}?raw=true)\n`;
assert.equal(sheetsMissing(link("painted", M) + link("kunta", M), M), "");
assert.equal(sheetsMissing("", M), "none");
assert.equal(sheetsMissing(link("painted", M), M), "none", "one look is not both");
assert.equal(sheetsMissing(link("painted", M) + link("kunta", "ba9876543210"), M), "old");
assert.equal(sheetsMissing(link("painted", "") + link("kunta", ""), M), "old", "sheets that do not say what they show");
assert.equal(sheetsMissing(`<!-- ${link("painted", M)}${link("kunta", M)} -->`, M), "none", "hidden in a comment");
assert.equal(sheetsMissing(`sheet-painted-of-${M}-1.jpg sheet-kunta-of-${M}-1.jpg`, M), "none", "names without pictures");

console.log("donefor-unit: OK");
