import * as THREE from "three";
import { activeStyle } from "../art/styles";
import { makeVehicleModel } from "../drive/models";
import { buildHelicopter } from "../heli/model";
import { makeLook } from "../npc/look";
import { CharacterBatch, newPose } from "../npc/rig";
import { Rng } from "../npc/rng";
import { Graphics } from "../render";
import { quality } from "../render/quality";
import { loadWorld } from "../world";
import { showBeasts } from "./beastShow";

const asked = new URLSearchParams(location.search).get("style") ?? "today";
if (activeStyle() !== asked) throw new Error(`the "${asked}" style did not start`);

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById("c") as HTMLCanvasElement, antialias: true });
renderer.setSize(innerWidth, innerHeight);
const scene = new THREE.Scene();
const world = await loadWorld(scene, renderer);
const gfx = new Graphics(renderer, scene);
const { x, z } = world.features.spawns[0];
const y = world.heightAt(x, z);

const things = new THREE.Group();
things.position.set(x, y, z);
await showBeasts(things, new URLSearchParams("kind=reindeer"));
const people = new CharacterBatch(1, "shader-check");
people.begin();
people.add(0, 0, 0, 0, newPose(), makeLook(new Rng(7), "ski"), 0);
people.end();
things.add(people.group, makeVehicleModel("car", "#b02a2a").root, buildHelicopter().group);
scene.add(things);

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 8000);
camera.position.set(x, y + 3, z + 9);
camera.lookAt(x, y + 1, z);
camera.updateMatrixWorld();

for (const tier of ["high", "low"] as const) {
  quality.set(tier);
  for (const hour of [12, 23]) {
    world.setTimeOfDay(hour);
    world.update(1 / 60, camera);
    gfx.setHour(hour);
    gfx.update(1 / 60, camera.position, false);
    renderer.compile(scene, camera);
    // Drawing the whole village without a graphics card takes far longer than compiling its shaders.
    world.root.visible = false;
    gfx.render(scene, camera, true);
    world.root.visible = true;
    // Three reports a shader error only when the program is first used.
    for (const program of renderer.info.programs ?? []) program.getUniforms();
  }
}
document.body.dataset.programs = String(renderer.info.programs?.length ?? 0);
document.body.dataset.ready = "1";
