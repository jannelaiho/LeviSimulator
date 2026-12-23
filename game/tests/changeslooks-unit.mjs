import assert from "node:assert/strict";
import { changesLook, fileThatChangesLooks } from "./helpers/changesLooks.mjs";

assert(changesLook("game/src/art/painted/light.ts", "  const lift = 0.3;"), "any code of a style");
assert(changesLook("game/src/drive/models.ts", '  coat: new THREE.MeshLambertMaterial({ color: "#3a4436" }),'), "a material");
assert(changesLook("game/src/world/xcTracks.ts", '  const snow = artMaterial("tracks", base);'), "a question to the style");
assert(changesLook("places/levi/content/interiors/band.ts", 'const DRUMS = "#AA3322";'), "a colour of a place");
assert(!changesLook("game/src/art/painted/light.ts", 'import { LIFT } from "./tones";'), "an import");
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

console.log("changeslooks-unit: OK");
