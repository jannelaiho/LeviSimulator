import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { changedArtShader } from "./helpers/artShaders.mjs";
import {
  looksMark,
  looksMarkOfAllCode,
  looksMarksStillGood,
  noSheetsExplained,
  noteShadersPassed,
  shadersMark,
  shadersCheckHolds,
  shadersMarkOfAllCode,
  shadersPassed,
  sheetName,
  sheetsMissing,
} from "./helpers/doneFor.mjs";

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
  git("config", "gc.auto", "0");
  const lines = Array.from({ length: 40 }, (_, i) => (i ? `const l${i} = ${i};\n` : "const snow = 0xf4f7fb;\n"));
  write("game/src/world/sky.ts", lines.join(""));
  const base = commit();
  git("checkout", "-qb", "work");
  assert.equal(looksMark(repo, base), "", "nothing changed");

  write("game/src/world/sky.ts", lines.join("").replace("l30 = 30", "l30 = 31"));
  write("game/src/world/new.ts", "export const a = 0x000001;\n");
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

  const [allLooks, allShaders] = [looksMarkOfAllCode(repo, base, "HEAD"), shadersMarkOfAllCode(repo, base, "HEAD")];
  write("game/src/world/rules.ts", "export const open = (hour) => hour > 9;\n");
  commit();
  write("game/src/world/rules.ts", "export const open = (hour) => hour > 10;\n");
  commit();
  assert.equal(looksMark(repo, base, "HEAD"), looks, "rules beside drawn code draw nothing");
  assert.equal(shadersMark(repo, base, "HEAD"), shaders);
  assert.notEqual(looksMarkOfAllCode(repo, base, "HEAD"), allLooks, "the mark of all code is as it was made before");
  assert.notEqual(shadersMarkOfAllCode(repo, base, "HEAD"), allShaders);
  write("game/src/world/rules.ts", "// 0xffffff\nexport const open = (hour) => hour > 11;\n");
  assert.equal(looksMark(repo, base), looks, "a colour in a comment is not drawn");
  write("game/src/world/rules.ts", "export const open = (hour) => hour > 10;\nexport const door = 0x804020;\n");
  assert.notEqual(looksMark(repo, base), looks, "the rules now name a colour");
  assert.notEqual(shadersMark(repo, base), shaders);
  write("game/src/world/rules.ts", 'import { Group } from "three";\nexport const open = (hour) => hour > 10;\n');
  assert.notEqual(looksMark(repo, base), looks, "the rules now build with three.js");
  git("checkout", "-q", "--", "game/src/world/rules.ts");
  assert(looksMarksStillGood(repo, base).includes(looksMarkOfAllCode(repo, base, "HEAD")), "sheets named by the mark of all code still hold");
  assert(!shadersCheckHolds(repo, base));
  noteShadersPassed(repo, shadersMarkOfAllCode(repo, base, "HEAD"));
  assert(shadersCheckHolds(repo, base), "a check noted under the mark of all code still holds");
  git("rm", "-q", "game/src/world/sky.ts");
  assert.notEqual(looksMark(repo, base), looks, "a drawn file was deleted");
  git("reset", "-q", "--hard");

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
    ["game/src/world/new.ts", "export const a = 0x000002;\n"],
    ["game/public/models/deer.bin", Buffer.from([0, 1, 2])],
    ["places/levi/content/house.ts", "export const wall = new THREE.BoxGeometry(3, 3, 3);\n"],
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

  git("checkout", "-q", "-f", "main");
  git("clean", "-qfd");
  const lights = (sun, lamp) =>
    `function light() {\n  const sun = {\n    a: 1,\n    intensity: ${sun},\n  };\n  const lamp = {\n    a: 1,\n    intensity: ${lamp},\n  };\n}\n`;
  write("game/src/world/lights.ts", lights(1, 1));
  const unlit = commit();
  write("game/src/world/lights.ts", lights(9, 1));
  const [sunLooks, sunShaders] = [looksMark(repo, unlit), shadersMark(repo, unlit)];
  write("game/src/world/lights.ts", lights(1, 9));
  assert.notEqual(looksMark(repo, unlit), sunLooks, "the same line changed in another place");
  assert.notEqual(shadersMark(repo, unlit), sunShaders);

  git("add", "-A");
  git("commit", "-qm", "x");
  git("checkout", "-qb", "later");
  const fork = git("rev-parse", "HEAD");
  write("game/src/world/lights.ts", lights(5, 5));
  commit();
  const pictured = looksMark(repo, fork, "HEAD");
  assert.deepEqual(looksMarksStillGood(repo, fork), [pictured]);
  write("game/src/world/lights.ts", `// the lamps\n${lights(5, 5)}`);
  write("game/tests/y-unit.mjs", "2;\n");
  commit();
  assert.notEqual(looksMark(repo, fork, "HEAD"), pictured);
  assert(looksMarksStillGood(repo, fork).includes(pictured), "a comment keeps what was said of the change");
  write("game/src/world/lights.ts", lights(5, 6));
  commit();
  assert(!looksMarksStillGood(repo, fork).includes(pictured), "drawn code changed since");
  git("checkout", "-q", "main");

  const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  wait(1020 - (Date.now() % 1000));
  write("game/src/world/lights.ts", lights(2, 2));
  const lit = commit();
  write("game/src/world/lights.ts", lights(3, 3));
  wait(1100);
  assert.notEqual(looksMark(repo, lit), "", "an edit of the same length in the second of the commit");
  assert.equal(looksMark(repo, lit), looksMark(repo, lit, commit()));

  write("game/src/world/hook.ts", "export const patch = (m) => m.onBeforeCompile;\n");
  const hooked = commit();
  write("game/src/world/hook.ts", "export const patch = (m) => m;\n");
  assert.equal(looksMark(repo, hooked), "", "a shader hook is not a look");
  assert.match(shadersMark(repo, hooked), /^[0-9a-f]{12}$/, "a shader hook was taken out");
  assert.equal(changedArtShader(repo, hooked), "game/src/world/hook.ts", "which the reminder names");
  commit();

  const boom = (sound, glsl) =>
    `export function boom(audio, at, r) {\n  audio.play(\n    "${sound}",\n    at,\n    { pitch: r(8) },\n  );\n  return \`vec3 c = ${glsl};\`;\n}\n`;
  write("game/src/world/boom.ts", boom("bang", "a"));
  const quiet = commit();
  git("checkout", "-qb", "loud");
  write("game/src/world/boom.ts", boom("bang", "b"));
  commit();
  assert.equal(changedArtShader(repo, quiet), "game/src/world/boom.ts");
  assert(!shadersCheckHolds(repo, quiet));
  noteShadersPassed(repo, shadersMark(repo, quiet, "HEAD"));
  assert(shadersCheckHolds(repo, quiet));
  write("game/src/world/boom.ts", boom("crack", "b"));
  commit();
  assert(shadersCheckHolds(repo, quiet), "another sound keeps a passed check");
  assert.equal(looksMarksStillGood(repo, quiet).length, 1, "what was pictured is not kept: the sound draws a random number");
  write("game/src/world/boom.ts", boom("crack", "c"));
  commit();
  assert(!shadersCheckHolds(repo, quiet), "shader text changed since the check");
  git("checkout", "-q", "main");
  write("game/src/world/boom.ts", boom("crack", "a"));
  assert.equal(changedArtShader(repo, quiet), undefined, "only the sound of a file with shader text changed");
  write("game/src/world/boom.ts", boom("crack", "a").replace("    at,", "    (at.x = 0),"));
  assert.equal(changedArtShader(repo, quiet), "game/src/world/boom.ts", "a sound call whose argument does something else counts");
  for (const [what, changed] of [
    ["a player reached through a call", ["audio.play(", "patch(at).audio.play("]],
    ["a function among the arguments", ["    at,", "    () => at,"]],
    ["a template text among the arguments", ["    at,", "    `vec3 a`,"]],
  ]) {
    write("game/src/world/boom.ts", boom("crack", "a").replace(...changed));
    assert.equal(changedArtShader(repo, quiet), "game/src/world/boom.ts", what);
  }
  git("checkout", "-q", "--", "game/src/world/boom.ts");
  const hush = (sound, glsl) => boom(sound, glsl).replace("{ pitch: r(8) }", "{ pitch: 1 }");
  write("game/src/world/boom.ts", hush("bang", "a"));
  const still = commit();
  git("checkout", "-qb", "louder");
  write("game/src/world/boom.ts", hush("bang", "d"));
  commit();
  const shown = looksMark(repo, still, "HEAD");
  write("game/src/world/boom.ts", hush("crack", "d"));
  commit();
  assert.notEqual(looksMark(repo, still, "HEAD"), shown);
  assert(looksMarksStillGood(repo, still).includes(shown), "a sound that draws no random number keeps what was pictured");
  git("checkout", "-q", "main");

  for (const [file, marks] of [
    ["game/package-lock.json", [looksMark, shadersMark]],
    ["game/shaders.html", [shadersMark]],
  ]) {
    const start = git("rev-parse", "HEAD");
    write(file, "x\n");
    for (const mark of marks) assert.notEqual(mark(repo, start), "", `${file} counts`);
    commit();
  }

  assert(!shadersPassed(repo, shaders), "no check was noted yet");
  noteShadersPassed(repo, shaders);
  assert(shadersPassed(repo, shaders));
  noteShadersPassed(repo, sunShaders);
  assert(shadersPassed(repo, shaders), "an earlier check is kept");
  const beside = `${repo}-beside`;
  git("worktree", "add", "-q", "--detach", beside);
  assert(shadersPassed(beside, shaders), "a worktree of the same checkout knows it");
  rmSync(beside, { recursive: true, force: true });
  assert(!shadersPassed(repo, "0123456789ab"), "a check of another state");
  assert(!shadersPassed(repo, ""), "no mark is never a passed check");
} finally {
  rmSync(repo, { recursive: true, force: true });
}

const M = "0123456789ab";
const link = (style, mark) => `![s](https://github.com/o/r/blob/pr-assets/pr/x/${sheetName(style, mark).replace(".jpg", "-d30028ccf8.jpg")}?raw=true)\n`;
assert.equal(sheetsMissing(link("painted", M) + link("kunta", M), M), "");
const plain = (style, mark) => `![sheet-${style}-of-${mark}](https://github.com/o/r/blob/pr-assets/pr/x/sheet-${style}-d30028ccf8.jpg?raw=true)\n`;
assert.equal(sheetsMissing(plain("painted", M) + plain("kunta", M), M), "", "the mark is in the link's text");
assert.equal(sheetsMissing(plain("painted", M) + plain("kunta", "ba9876543210"), M), "old");
assert.equal(sheetsMissing(plain("painted", M) + plain("painted", M), M), "none", "one look twice is not both");
assert.equal(sheetsMissing("", M), "none");
assert.equal(sheetsMissing(link("painted", M), M), "none", "one look is not both");
assert.equal(sheetsMissing(link("painted", M) + link("kunta", "ba9876543210"), M), "old");
assert.equal(sheetsMissing(link("painted", "") + link("kunta", ""), M), "old", "sheets that do not say what they show");
assert.equal(sheetsMissing(`<!-- ${link("painted", M)}${link("kunta", M)} -->`, M), "none", "hidden in a comment");
assert.equal(sheetsMissing(`sheet-painted-of-${M}-1.jpg sheet-kunta-of-${M}-1.jpg`, M), "none", "names without pictures");

assert(noSheetsExplained(`## Screenshots\n\nNo sheets of ${M}: only the frame rate changes.\n`, M));
for (const line of [`- No sheets of ${M}: why`, `> **No sheets of ${M}:** why`, `\`No sheets of ${M}: why\``]) assert(noSheetsExplained(line, M), line);
assert(!noSheetsExplained(`**No sheets of ${M}:**`, M), "bold and no reason");
assert(!noSheetsExplained(`\`No sheets of ${M}: <why>\``, M), "the reminder's line in backticks, not filled in");
assert(!noSheetsExplained(`No sheets of ba9876543210: only the frame rate changes.`, M), "said of the change as it was before");
assert(!noSheetsExplained("No sheets: only the frame rate changes.", M), "does not say which state it is about");
assert(!noSheetsExplained(`No sheets of ${M}:\n\nNothing else.`, M), "no reason on the line");
assert(!noSheetsExplained(`No sheets of ${M}: <why>`, M), "the reminder's own line, not filled in");
assert(!noSheetsExplained(`<!--\nNo sheets of ${M}: hidden\n-->`, M), "hidden in a comment");

console.log("donefor-unit: OK");
