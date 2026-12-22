import { readFileSync } from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `import * as hooks from "./src/art/hooks.ts";`,
      `import { INKS } from "./src/art/kunta/inks.ts";`,
      `import { drawBody } from "./src/art/kunta/people.ts";`,
      `import { patchChunks } from "./src/art/kunta/patch.ts";`,
      `import { flattenBuilding, ROOF_SNOW_M } from "./src/art/kunta/buildings.ts";`,
      `import { squareExtras } from "./src/art/kunta/paperwork.ts";`,
      `let drawn;`,
      `hooks.useArtStyle({ setup: patchChunks, materials: { body: (m) => (drawBody(m), (drawn = m)) } });`,
      `await import("./src/render/flagSim.ts");`,
      `const { BodyMeshes, parseBody } = await import("./src/npc/body/mesh.ts");`,
      `const { ShaderLib } = await import("three");`,
<<<<<<< HEAD
      `export { BodyMeshes, INKS, ROOF_SNOW_M, ShaderLib, drawBody, flattenBuilding, parseBody, squareExtras };`,
=======
      `export * as air from "./src/art/kunta/air.ts";`,
      `export { AIR, Backdrop } from "./src/art/kunta/hour.ts";`,
      `export * as THREE from "three";`,
      `export { BodyMeshes, INKS, ShaderLib, drawBody, parseBody, squareExtras };`,
>>>>>>> 32ec37f6 (feat: draw sky, weather and night in the kunta art style)
      `export const body = () => drawn;`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const pen = new Proxy({}, { get: (t, k) => t[k] ?? (k === "measureText" ? () => ({ width: 300 }) : () => {}), set: (t, k, v) => ((t[k] = v), true) });
Object.assign(globalThis, {
  localStorage: { getItem: () => null, setItem() {} },
  location: { search: "", hash: "", href: "http://x/" },
  document: { createElement: () => ({ getContext: () => pen }) },
});
<<<<<<< HEAD
const { BodyMeshes, INKS, ROOF_SNOW_M, ShaderLib, body, drawBody, flattenBuilding, parseBody, squareExtras } = await import(
=======
const { AIR, Backdrop, BodyMeshes, INKS, ShaderLib, THREE, air, body, drawBody, parseBody, squareExtras } = await import(
>>>>>>> 32ec37f6 (feat: draw sky, weather and night in the kunta art style)
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

ok(new Set(Object.values(INKS)).size === 15, "the strip has fifteen different inks");

const house = flattenBuilding(
  [
    [0, 0],
    [10, 0],
    [10, 8],
    [0, 8],
  ],
  200,
  205,
);
for (const y of [200, 205, 205.4, 207, 212]) {
  const at = [5, y, 4];
  house.move(at, 0);
  ok(at[1] <= y && y - at[1] < ROOF_SNOW_M, `a roof at ${y} m stays within its snow, so a climber does not stand on air (${at[1]})`);
}

const square = (stand) => ({
  tree: [0, 0],
  sculpture: [20, 0],
  fires: [[6, 0]],
  benches: [
    [0, 7],
    [0, -7],
  ],
  snowmen: [[12, 5]],
  stand,
});
const posts = [];
const signs = squareExtras(
  square((x, z) => {
    posts.push([x, z]);
    return 200;
  }),
);
ok(posts.length === 5, `tree, fire, bench, sculpture and snowman get one sign each, not ${posts.length}`);
ok(signs.children.length === 2, "all signs together are two draws");
ok(squareExtras(square(() => null)).children.length === 0, "no sign is put where something already stands");
let asked = 0;
const second = squareExtras(square(() => (asked++ ? 200 : null)));
ok(asked === 6 && second.children.length === 2, "a sign whose first spot is taken tries the next one");

const file = readFileSync("src/npc/body/character.bin");
new BodyMeshes(1, "test", parseBody(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)), { glow: { value: 0 }, time: { value: 0 } });
const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
body().onBeforeCompile(shader, null);
ok(shader.vertexShader.includes("KSHOULDER = "), "people get the strip's shape");
ok(shader.fragmentShader.includes("drawPerson(diffuseColor.rgb);"), "people get a drawn face");
ok(/if \(kSkin\) gl_FragColor/.test(shader.fragmentShader), "skin keeps its own colour instead of the nearest ink");
let refused = false;
const strange = { onBeforeCompile() {} };
drawBody(strange);
try {
  strange.onBeforeCompile({ vertexShader: "", fragmentShader: "" }, null);
} catch {
  refused = true;
}
ok(refused, "a changed character shader is reported, not drawn wrong");

const biggest = (from, to) => Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y), Math.abs(from.z - to.z));
const still = (cloth, night, seconds) => {
  for (let i = 0; i < seconds * 30; i++) cloth.update(1 / 30, night, true);
};
const cloth = new Backdrop();
Object.assign(AIR, { hours: 10.3, cloud: 0, snow: 0, storm: 0, aurora: 0, fogFar: 5000 });
still(cloth, 0, 10);
const flash = (what, change) => {
  let most = 0;
  const start = cloth.sky.clone();
  change();
  for (let i = 0; i < 300; i++) {
    const last = cloth.sky.clone();
    cloth.update(1 / 30, AIR.night ?? 0, true);
    most = Math.max(most, biggest(last, cloth.sky));
  }
  ok(biggest(start, cloth.sky) > 0.02, `${what} changes the backdrop`);
  ok(most < 0.03, `${what} does not flash: ${most.toFixed(3)} in one frame`);
};
flash("noon", () => (AIR.hours = 12));
flash("overcast", () => (AIR.cloud = 1));
flash("snowfall", () => (AIR.snow = 0.6));
ok(cloth.reach > 1 / 5500, "snowfall hides what is far away");
flash("a storm", () => Object.assign(AIR, { storm: 1, fogFar: 70 }));
flash("nightfall", () => (AIR.night = 1));
Object.assign(AIR, { cloud: 1, snow: 0, storm: 0, aurora: 1, fogFar: 5000 });
still(cloth, 1, 30);
ok(cloth.curtain < 0.01, "no aurora is drawn under a lid of cloud");
AIR.cloud = 0;
still(cloth, 1, 30);
ok(cloth.curtain > 0.95 && cloth.lid < 0.01, "a clear sky draws the aurora");
AIR.aurora = 0;
still(cloth, 1, 30);
ok(cloth.curtain < 0.01, "the aurora leaves when the game's own does");
ok(cloth.reach < 1e-6, "clear air hides nothing");
const deep = cloth.sky.clone();
for (let i = 0; i < 90; i++) cloth.update(1 / 30, 0.5 + 0.04 * (i % 2 ? 1 : -1), true);
ok(biggest(deep, cloth.sky) < 1e-3, "a light level near the edge does not switch between day and night");
cloth.update(1 / 30, 1, false);
ok(biggest(cloth.sky, new THREE.Vector3(147 / 255, 181 / 255, 155 / 255)) < 1e-3, "going indoors is a cut, not a fade");

const flake = new THREE.PointsMaterial();
air.inTheAir.looseSnow(flake);
const plain = new THREE.PointsMaterial();
const scene = new THREE.Scene();
const group = new THREE.Group();
const parent = new THREE.Points(new THREE.BufferGeometry(), flake);
const child = new THREE.Points(new THREE.BufferGeometry(), flake);
const other = new THREE.Points(new THREE.BufferGeometry(), plain);
scene.add(group.add(parent.add(child), other));
const camera = new THREE.PerspectiveCamera();
let cast = [];
let eyes = 0;
const renderer = {
  setRenderTarget() {},
  clear() {},
  render(stage, cam) {
    cast = [...stage.children];
    eyes = cam.layers.mask;
  },
};
const plate = new air.Air(new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) }));
ok(!flake.visible, "snow is kept out of the game's own picture until it is found");
ok(plate.render(renderer, scene, camera, 0.1, 0, 0) && cast.length === 1 && cast[0] === parent, "only what is in the air is drawn on the air's plate, once");
ok(!camera.layers.test(parent.layers) && other.layers.test(camera.layers), "the game's own picture leaves out the snow and keeps the rest");
ok(eyes === parent.layers.mask, "the air's plate shows the snow");
group.visible = false;
ok(!plate.render(renderer, scene, camera, 0.1, 0, 0), "snow in a hidden group is not drawn");

console.log(bad ? `kunta: ${bad} failed` : "kunta: ok");
process.exit(bad ? 1 : 0);
