import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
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

const check = path.join(import.meta.dirname, "e2e/art-shaders.mjs");
const bin = mkdtempSync(path.join(tmpdir(), "artshaders-unit-"));
try {
  writeFileSync(path.join(bin, "sh"), '#!/bin/sh\nprintf "%s\\n" "$@" "gated=$ART_SHADERS_GATED"\nexit 7\n');
  chmodSync(path.join(bin, "sh"), 0o755);
  const { ART_SHADERS_GATED: _, ...env } = process.env;
  const run = spawnSync(process.execPath, [check, "--style", "painted"], { encoding: "utf8", env: { ...env, PATH: `${bin}${path.delimiter}${env.PATH}` } });
  const gate = path.join(import.meta.dirname, "e2e/gate.sh");
  assert.deepEqual(
    run.stdout.trim().split("\n"),
    [gate, process.execPath, check, "--style", "painted", "gated=1"],
    "it opens its browsers only through the gate",
  );
  assert.equal(run.status, 7, "its result is the one of the run behind the gate");
} finally {
  rmSync(bin, { recursive: true });
}

console.log("artshaders-unit: OK");
