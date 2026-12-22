import assert from "node:assert/strict";
import { touchesArtShaders } from "./helpers/artShaders.mjs";

const says = (file, text = "") => touchesArtShaders(file, () => text);

assert(says("game/src/art/painted/sky.ts"), "a style's own file");
assert(says("game/src/world/sky.ts", 'import { artOnSky } from "../art/hooks";'), "a file that asks the style");
assert(says("game/src/world/horizon.ts", "export const FELLS = `vec3 fell(vec3 d) { return d; }`;"), "shader text without a hook call");
assert(says("game/src/player/pee.ts", "varying float vA;"), "shader text without a vector");
assert(says("places/levi/content/intro/props.ts", 'from "../../../../game/src/art/hooks"'), "a place's file");
assert(says("game/package-lock.json"), "a new three.js");
assert(!says("game/src/art/README.md"), "the styles' guide");
assert(!says("game/src/art/painted/ui.css"), "a style's menus");
assert(!says("game/src/sim/physics.ts", "export const g = 9.81;"), "game logic");
assert(!says("game/tests/painted-unit.mjs", "vec3 "), "a unit test");
assert(!says("docs/how-to-build.md", "art/hooks"), "a document");

console.log("artshaders-unit: OK");
