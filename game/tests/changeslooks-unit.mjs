import assert from "node:assert/strict";
import { inWords } from "./e2e/helpers/comparePictures.mjs";
import { changesLook, fileThatChangesLooks, touchesRooms } from "./helpers/changesLooks.mjs";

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

assert.equal(inWords({ changed: 0, little: 0 }), "the same");
assert.equal(inWords({ changed: 0, little: 85 }), "85.0 % of the picture changed a little", "a faint change of the whole picture is not the same");
assert.equal(inWords({ changed: 2.84, little: 40 }), "2.8 % of the picture changed, and 40.0 % a little");
assert.equal(inWords({ changed: 0.02, little: 1 }), "under 0.1 % of the picture changed");

console.log("changeslooks-unit: OK");
