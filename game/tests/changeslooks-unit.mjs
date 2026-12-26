import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inWords } from "./e2e/helpers/comparePictures.mjs";
import { changedLooks, changesLook, fileThatChangesLooks, touchesRooms } from "./helpers/changesLooks.mjs";

for (const file of ["game/src/interiors/band.ts", "places/levi/content/interiors/band.ts", "game/src/art/kunta/rooms.ts", "game/src/art/painted/room.ts"])
  assert(touchesRooms(file), file);
for (const file of ["game/src/net/room.ts", "game/tests/kunta-rooms-unit.mjs", "game/src/art/painted/light.ts"]) assert(!touchesRooms(file), file);
assert(changesLook("game/src/art/painted/light.ts", "  const lift = 0.3;"), "any code of a style");
assert(changesLook("game/src/drive/models.ts", '  coat: new THREE.MeshLambertMaterial({ color: "#3a4436" }),'), "a material");
assert(changesLook("game/src/world/xcTracks.ts", '  const snow = artMaterial("tracks", base);'), "a question to the style");
assert(changesLook("places/levi/content/interiors/band.ts", 'const DRUMS = "#AA3322";'), "a colour of a place");
for (const line of ["this.dir.intensity = 0.4;", "emissiveIntensity: 0.25,", "opacity: 0.75,", "this.fireMat.color.setRGB(1, 0.6, 0.2);", 'c.set("#555");'])
  assert(changesLook("game/src/world/sky.ts", line), line);
assert(changesLook("game/package-lock.json", '      "resolved": "https://registry.npmjs.org/three/-/three-0.185.0.tgz",'), "another three.js");
assert(!changesLook("game/package-lock.json", '      "version": "2.1.0",'), "another package");
assert(changesLook("game/src/art/painted/light.ts", 'import { LIFT } from "./tones";'), "an import of a style, until the built code says it binds the same");
assert(!changesLook("game/src/drive/index.ts", 'import { LIFT } from "./tones";'), "an import that paints nothing");
assert(!changesLook("game/src/drive/index.ts", "  if (speed > 4) this.brake(dt);"), "driving");
assert(!changesLook("game/src/ui/map.ts", '  g.fillStyle = "#ffffff";'), "the map, which look-menus pictures");
assert(!changesLook("game/src/art/painted/ui.css", "color: #ffffff;"), "a style's menus");
assert(!changesLook("game/tests/painted-unit.mjs", "new THREE.Color()"), "a unit test");

const diff = (file, lines, { gone = false } = {}) =>
  `diff --git a/${file} b/${file}\n--- a/${file}\n+++ ${gone ? "/dev/null" : `b/${file}`}\n@@ -1 +1 @@\n${lines.join("\n")}\n`;
const driving = diff("game/src/drive/index.ts", ["-  a();", "+  b();"]);
assert.equal(fileThatChangesLooks(driving), undefined);
assert.equal(fileThatChangesLooks(driving + diff("game/src/render/index.ts", ["+  b();"])), "game/src/render/index.ts");
assert.equal(fileThatChangesLooks(diff("game/src/art/kunta/air.ts", ["-  b();"], { gone: true })), "game/src/art/kunta/air.ts", "a deleted file");
assert.equal(
  fileThatChangesLooks(diff("game/src/art/kunta/air.ts", ["--- a/game/src/sim/x.ts"])),
  "game/src/art/kunta/air.ts",
  "a removed line that reads like a heading",
);
assert.equal(fileThatChangesLooks(""), undefined);
const both = diff("game/src/render/budget.ts", ["+  clamp,"]) + diff("game/src/art/kunta/air.ts", ["+  b();"]);
assert.equal(
  fileThatChangesLooks(both, (file) => file === "game/src/render/budget.ts"),
  "game/src/art/kunta/air.ts",
  "a cleared file does not clear the next",
);

const repo = mkdtempSync(path.join(tmpdir(), "changeslooks-"));
const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args], { encoding: "utf8" });
const commit = (files) => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), text);
  }
  git("add", "-A");
  git("commit", "-qm", "x");
  return git("rev-parse", "HEAD").trim();
};
try {
  git("init", "-qb", "main");
  const FILE = "game/src/render/budget.ts";
  const code = "\nexport const near = (x: number) => a(x, b, c, n.d);\n";
  const imports = ['import c from "./c";', 'import * as n from "./n";', 'import { a, b } from "./a";'];
  const before = `${imports.join("\n")}\n${code}`;
  const base = commit({ [FILE]: before });
  const rewritten = 'import {\n  b,\n} from "./a";\nimport * as n from "./n";\nimport {\n  a,\n} from "./a";\nimport c from "./c";\n\n// how near\n';
  commit({ [FILE]: `${rewritten}export const near = (x: number) =>\n  a(x, b, c, n.d); // half\n` });
  assert.equal(changedLooks(repo, base), undefined, "imports rewritten, moved and split, and comments, draw nothing");
  for (const [from, to, what] of [
    ["  b,\n", "  dark as b,\n", "another thing under the same name"],
    ['} from "./a";', '} from "./kunta";', "another file under the same name"],
    ["a(x, b, c, n.d)", "a(x, c, b, n.d)", "drawing code"],
  ]) {
    const text = `import {\n  a,\n  b,\n} from "./a";\nimport c from "./c";\nimport * as n from "./n";\n${code}`;
    const start = commit({ [FILE]: text });
    const changed = text.replace(from, to);
    assert.notEqual(changed, text, what);
    commit({ [FILE]: changed });
    assert.equal(changedLooks(repo, start), FILE, what);
  }
  for (const [from, to, what] of [
    ["{ a, b }", "{ a, dark as b }", "another thing under the same name, on one line"],
    ['"./a";', '"./kunta";', "another file under the same name, on one line"],
  ]) {
    const start = commit({ [FILE]: before });
    commit({ [FILE]: before.replace(from, to) });
    assert.equal(changedLooks(repo, start), FILE, what);
  }
  const ordered = commit({ [FILE]: before });
  commit({ [FILE]: `${[imports[2].replace("a, b", "b, a"), imports[0], imports[1]].join("\n")}\n${code}` });
  assert.equal(changedLooks(repo, ordered), undefined, "one-line imports in another order draw nothing");
  const both = commit({ [FILE]: `import b, { ab } from "./a";\nexport const n = [ab, b];\n` });
  commit({ [FILE]: `import {\n  b,\n  ab,\n} from "./a";\nexport const n = [ab, b];\n` });
  assert.equal(changedLooks(repo, both), FILE, "a default import is not the named one, though its name is part of another's");
  const last = commit({ [FILE]: before });
  commit({ "game/src/render/new.ts": "export const n = 1;\n" });
  assert.equal(changedLooks(repo, last), "game/src/render/new.ts", "a new file");
} finally {
  rmSync(repo, { recursive: true, force: true });
}

assert.equal(inWords({ changed: 0, little: 0 }), "the same");
assert.equal(inWords({ changed: 0, little: 85 }), "85.0 % of the picture changed a little", "a faint change of the whole picture is not the same");
assert.equal(inWords({ changed: 2.84, little: 40 }), "2.8 % of the picture changed, and 40.0 % a little");
assert.equal(inWords({ changed: 0.02, little: 1 }), "under 0.1 % of the picture changed");

console.log("changeslooks-unit: OK");
