import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { makeVehicleModel } from "../drive/models";
import { lampGlow } from "../drive/vehicleLook";
import { Beacons } from "../events/beacons";
import { Aurora, Sprites, Storm } from "../events/fx";
import { EventProps } from "../events/props";
import { Breath } from "../fx/breath";
import { SkiSpray } from "../fx/skiSpray";
import { SnowPuffs } from "../fx/snowPuff";
import { Spindrift } from "../fx/spindrift";
import { Tracks } from "../fx/tracks";
import { AngelMarks } from "../snowangel/marks";
import { buildHelicopter } from "../heli/model";
import { AvantoWater } from "../interiors/avantoWater";
import { buildInterior } from "../interiors/build";
import { makeLayout } from "../interiors/layout";
import { newGait } from "../npc/anim";
import { makeLook } from "../npc/look";
import { CharacterBatch, newPose } from "../npc/rig";
import { Rng } from "../npc/rng";
import { Vehicles } from "../npc/vehicles";
import { Costumes, MASK } from "../nuutti/costume";
import { Graphics } from "../render";
import { quality } from "../render/quality";
import { FireworksShow } from "../season/fireworks";
import { treeLightMaterial } from "../season/treeLights";
import { makeUfo } from "../ufo/model";
import { loadWorld } from "../world";
import { panoramaMaterial } from "../world/tuikkuView";
import { showBeasts } from "./beastShow";

type World = Awaited<ReturnType<typeof loadWorld>>;

async function thingsAt(x: number, y: number, z: number): Promise<THREE.Group> {
  const things = new THREE.Group();
  things.position.set(x, y, z);
  await showBeasts(things, new URLSearchParams("kind=reindeer"));
  const people = new CharacterBatch(1, "shader-check");
  people.begin();
  people.add(0, 0, 0, 0, newPose(), makeLook(new Rng(7), "ski"), 0);
  people.end();
  const goats = new Costumes();
  goats.begin();
  goats.put(MASK.bark, 0, 0, 0, 0, newPose(), null);
  goats.end(true);
  things.add(goats.group, people.group, makeVehicleModel("car", "#b02a2a").root, buildHelicopter().group, makeUfo().root);
  return things;
}

function addEffects(scene: THREE.Scene, world: World): void {
  const heightAt = (x: number, z: number) => world.heightAt(x, z);
  const { hf, detailTex } = world.ground;
  const traffic = new Vehicles(world, 7);
  lampGlow.flush();
  new Breath(scene);
  new SkiSpray(scene, heightAt);
  new SnowPuffs(scene, heightAt);
  new Tracks({ scene, world, npcs: null as never, remotes: () => [], gait: () => newGait(), size: () => 1 });
  new AngelMarks(scene, world.ground, () => 0).add(0, 0, 0, 1);
  scene.add(
    traffic.group,
    new Spindrift(
      detailTex,
      (x, z) => hf.heightAt(x, z),
      () => 0,
    ).mesh,
    new Beacons().group,
    new Sprites(1, true, "flames").points,
    new Sprites(1, false, "puffs").points,
    new FireworksShow(heightAt, false).group,
    new Aurora().mesh,
    new Storm(scene).veil,
    new EventProps().group,
    // A dream needs the whole game; its light is a plain sprite.
    new THREE.Sprite(artMaterial("guidingLight", new THREE.SpriteMaterial({ map: new THREE.Texture(), transparent: true }))),
    new THREE.Points(new THREE.BufferGeometry(), treeLightMaterial()),
    // The season's own snow and breath need the whole game; they are plain points like these.
    new THREE.Points(new THREE.BufferGeometry(), artMaterial("waterDrops", new THREE.PointsMaterial({ map: new THREE.Texture(), transparent: true }))),
    new THREE.Points(new THREE.BufferGeometry(), artMaterial("looseSnow", new THREE.PointsMaterial({ transparent: true }))),
    new THREE.Points(new THREE.BufferGeometry(), artMaterial("sparks", new THREE.PointsMaterial({ transparent: true, vertexColors: true }))),
    new THREE.Points(new THREE.BufferGeometry(), artMaterial("coldBreath", new THREE.PointsMaterial({ transparent: true }))),
  );
}

function rooms(): THREE.Scene {
  const scene = new THREE.Scene();
  for (const name of ["Bunker", "Disco"]) scene.add(buildInterior(makeLayout({ id: "shader-check", kind: "club", name, area: 0 })).root);
  new AvantoWater(scene, 0, 0, 1, 1, new THREE.Vector3(1, 1, 1));
  const view = panoramaMaterial();
  if (view) scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), view.mat));
  return scene;
}

const isCompiled = (renderer: THREE.WebGLRenderer, m: THREE.Material): boolean => !!(renderer.properties.get(m) as { currentProgram?: unknown }).currentProgram;

function holderFor(m: THREE.Material): THREE.Object3D {
  if (m instanceof THREE.PointsMaterial) return new THREE.Points(new THREE.BufferGeometry(), m);
  if (m instanceof THREE.SpriteMaterial) return new THREE.Sprite(m);
  return new THREE.Mesh(new THREE.BufferGeometry(), m);
}

function checkPrograms(renderer: THREE.WebGLRenderer): void {
  const gl = renderer.getContext();
  for (const program of renderer.info.programs ?? []) {
    // Three reports a shader error only when the program is first used.
    program.getUniforms();
    if (gl.getProgramParameter(program.program as WebGLProgram, gl.LINK_STATUS) !== true) console.error(`a shader program did not link: ${program.name}`);
  }
  if (gl.isContextLost()) throw new Error("the graphics context was lost, so nothing was checked");
}

const pageRenderer = () => new THREE.WebGLRenderer({ canvas: document.getElementById("c") as HTMLCanvasElement, antialias: true });

/** Compiles what the game draws, in the style that is on, and returns the number of shader programs. */
export async function compileAll(given: ReadonlyMap<string, THREE.Material[]>, renderer = pageRenderer()): Promise<number> {
  renderer.setSize(innerWidth, innerHeight);
  const scene = new THREE.Scene();
  const world = await loadWorld(scene, renderer);
  const gfx = new Graphics(renderer, scene);
  const { x, z } = world.features.spawns[0];
  const y = world.heightAt(x, z);
  scene.add(await thingsAt(x, y, z));
  addEffects(scene, world);
  const indoors = rooms();

  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 8000);
  camera.position.set(x, y + 3, z + 9);
  camera.lookAt(x, y + 1, z);
  scene.updateMatrixWorld();
  camera.updateMatrixWorld();

  const undrawn = new THREE.Group();
  for (const tier of ["high", "low"] as const) {
    quality.set(tier);
    for (const hour of [12, 23]) {
      world.setTimeOfDay(hour);
      world.update(1 / 60, camera);
      gfx.setHour(hour);
      gfx.update(1, camera.position);
      renderer.compile(scene, camera);
      // Drawing the whole village without a graphics card takes far longer than compiling its shaders.
      world.root.visible = false;
      gfx.render(scene, camera, true);
      world.root.visible = true;
      checkPrograms(renderer);
    }
    renderer.compile(indoors, camera);
    gfx.render(indoors, camera, false);
    checkPrograms(renderer);
    for (const m of new Set([...given.values()].flat())) if (!isCompiled(renderer, m)) undrawn.add(holderFor(m));
    renderer.compile(undrawn, camera, scene);
    checkPrograms(renderer);
  }
  const missed = [...given].filter(([, materials]) => !materials.length || !materials.every((m) => isCompiled(renderer, m))).map(([slot]) => slot);
  if (missed.length) console.error(`src/debug/shaderWorld.ts never builds these hooks, so their shaders were not checked: ${missed.join(", ")}`);
  return renderer.info.programs?.length ?? 0;
}
