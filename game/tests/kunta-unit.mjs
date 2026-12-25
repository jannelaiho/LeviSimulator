import { readFileSync } from "node:fs";
import { installBody } from "./helpers/body.mjs";
import { buildArt } from "./helpers/art.mjs";

const out = await buildArt({
  contents: [
    `import * as hooks from "./src/art/hooks.ts";`,
    `import { glsl, INKS } from "./src/art/kunta/inks.ts";`,
    `import { DYES, drawBody, drawCrowd, PRINTED, printParts, snowMaster } from "./src/art/kunta/people.ts";`,
    `import { patchChunks } from "./src/art/kunta/patch.ts";`,
    `import { flattenBuilding, ROOF_SNOW_M } from "./src/art/kunta/buildings.ts";`,
    `import { inTheAir as airPaint } from "./src/art/kunta/air.ts";`,
    `let drawn, parts;`,
    `hooks.useArtStyle({ setup: patchChunks, materials: { ...airPaint, body: (m) => (drawBody(m), (drawn = m)) }, values: { peopleParts: (p) => (parts = printParts(p)) } });`,
    `export const { flagSimGroup, setFlagSimMaterial } = await import("./src/render/flagSim.ts");`,
    `const { BodyMeshes, installBody, parseBody } = await import("./src/npc/body/mesh.ts");`,
    `const { ShaderLib } = await import("three");`,
    `export * as air from "./src/art/kunta/air.ts";`,
    `export { Heavens } from "./src/world/heavens.ts";`,
    `export { AIR, Backdrop } from "./src/art/kunta/hour.ts";`,
    `export * as THREE from "three";`,
    `export { BodyMeshes, CharacterBatch, DYES, INKS, PART, PRINTED, ROOF_SNOW_M, Rng, crowdMaterial, drawCrowd, lookToWire, makeLook, newPose, ownJacket, snowMaster, ShaderLib, drawBody, flattenBuilding, glsl, installBody, parseBody };`,
    `const { Snowfall } = await import("./src/world/snowfall.ts");`,
    `const { Plumes } = await import("./src/world/plumes.ts");`,
    `const { Spindrift } = await import("./src/fx/spindrift.ts");`,
    `const { Breath } = await import("./src/fx/breath.ts");`,
    `const { SkiSpray } = await import("./src/fx/skiSpray.ts");`,
    `const { SnowPuffs } = await import("./src/fx/snowPuff.ts");`,
    `const { Sprites } = await import("./src/events/fx.ts");`,
    `const { haloPoints } = await import("./src/world/lights.ts");`,
    `export const { Graphics } = await import("./src/render/index.ts");`,
    `export const { Splats } = await import("./src/snowball/splats.ts");`,
    `export { Breath, Plumes, SkiSpray, SnowPuffs, Snowfall, Spindrift, Sprites, haloPoints };`,
    `const { CharacterBatch, crowdMaterial, newPose, PART } = await import("./src/npc/rig.ts");`,
    `const { ownJacket } = await import("./src/npc/body/cast.ts");`,
    `const { makeLook } = await import("./src/npc/look.ts");`,
    `const { lookToWire } = await import("./src/npcshare/wire.ts");`,
    `const { Rng } = await import("./src/npc/rng.ts");`,
    `export const body = () => drawn;`,
    `export const people = () => parts;`,
  ].join("\n"),
  define: { "import.meta.env": '{"DEV":false}' },
});
const pen = new Proxy(
  {},
  { get: (t, k) => t[k] ?? (k === "measureText" ? () => ({ width: 300 }) : () => ({ addColorStop() {} })), set: (t, k, v) => ((t[k] = v), true) },
);
Object.assign(globalThis, {
  localStorage: { getItem: () => null, setItem() {} },
  location: { search: "", hash: "", href: "http://x/" },
  document: { createElement: () => ({ getContext: () => pen }) },
});
const K = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBody(K);
const { AIR, Backdrop, BodyMeshes, DYES, INKS, PART, PRINTED, ROOF_SNOW_M, ShaderLib, THREE, air, body, drawBody, flattenBuilding, glsl, parseBody } = K;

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
  true,
);
for (const y of [200, 205, 205.4, 207, 212]) {
  const at = [5, y, 4];
  house.move(at, 0);
  ok(at[1] <= y && y - at[1] < ROOF_SNOW_M, `a roof at ${y} m stays within its snow, so a climber does not stand on air (${at[1]})`);
}

const plan = [
  [0, 0],
  [10, 0],
  [10, 8],
  [0, 8],
];
const levelRoof = flattenBuilding(plan, 200, 205, true);
levelRoof.split({}, 0, 205 + 0.25 + ROOF_SNOW_M);
const lowered = (roof, y) => {
  const at = [5, y, 4];
  roof.move(at, 0);
  return at[1];
};
const [snow, parapet] = [lowered(levelRoof, 205 + 0.25 + ROOF_SNOW_M), lowered(levelRoof, 205.55)];
ok(snow > 205 && snow < parapet, `the snow on a level roof lies inside its parapet (${snow}, ${parapet})`);
const gable = flattenBuilding(plan, 200, 205, true);
gable.split({}, 0, 208);
ok(lowered(gable, 207) === lowered(house, 207), "a pitched roof with a ladder keeps its pitch");

const file = readFileSync("src/npc/body/character.bin");
new BodyMeshes(1, "test", parseBody(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)), { glow: { value: 0 }, time: { value: 0 } });
const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
body().onBeforeCompile(shader, null);
ok(shader.vertexShader.includes("KSHOULDER = "), "people get the strip's shape");
ok(shader.fragmentShader.includes("drawPerson(diffuseColor.rgb, kAcross);"), "people get a drawn face");
ok(/if \(kSkin\) gl_FragColor/.test(shader.fragmentShader), "skin keeps its own colour instead of the nearest ink");
ok(
  new Set([...Object.values(INKS), ...Object.values(DYES)]).size === Object.keys(INKS).length + Object.keys(DYES).length,
  "no two inks or dyes are the same colour",
);
ok(
  Object.entries(DYES).every(([name, dye]) => name === "soot" || shader.fragmentShader.includes(glsl(dye))),
  "every coloured dye is in the shader that prints clothes",
);

const crowd = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
const crowdPaint = K.crowdMaterial({ value: 0 });
K.drawCrowd(crowdPaint);
crowdPaint.onBeforeCompile(crowd, null);
ok(crowd.fragmentShader.includes("vec4(kuntaDye(vColor.rgb), 1.0)"), "what people carry is printed like their clothes");

ok(PRINTED.shovel === PART.Shovel && PRINTED.farFigure === PART.LowFull, "the style names the same parts as the rig");
new K.CharacterBatch(1, "test");
const tones = (part) => {
  const [at, color] = ["position", "color"].map((name) => K.people()[part].getAttribute(name));
  return Array.from({ length: at.count }, (_, i) => ({ y: at.getY(i), red: color.getX(i), blue: color.getZ(i) }));
};
const far = tones(PRINTED.farFigure);
ok(
  far.some((v) => v.y > 1.62 && v.y <= 1.81 && v.red > v.blue + 0.1),
  "somebody far away still has a face",
);
const shaft = tones(PRINTED.shovel).filter((v) => v.red !== 1);
const [low, high] = [Math.min(...shaft.map((v) => v.y)), Math.max(...shaft.map((v) => v.y))];
ok(Math.abs(high - low - 1.15) < 0.01, `the banded shovel shaft is as long as the painted one (${high - low})`);
ok(new Set(shaft.map((v) => v.red.toFixed(3))).size === 2, "the shovel shaft has two colours");

const rolled = K.makeLook(new K.Rng(5), "local");
const before = JSON.stringify(rolled);
const master = K.snowMaster(rolled);
ok(K.ownJacket(master.cast, master) && master.cast.hem > 2, "the snow master wears the long coat");
ok(JSON.stringify(rolled) === before && master.skin === rolled.skin && master.scale === rolled.scale, "the snow master is still the same person underneath");

const seen = [new K.CharacterBatch(1, "own"), new K.CharacterBatch(1, "styled"), new K.CharacterBatch(1, "master")];
[rolled, { ...rolled, drawnAs: master }, master].forEach((look, i) => {
  seen[i].begin();
  seen[i].add(0, 0, 0, 0, K.newPose(), look, 2);
  seen[i].end();
});
const jacket = (batch) => {
  const found = [];
  batch.group.traverse((o) => o.instanceColor && o.count && found.push(...o.instanceColor.array.slice(0, 3)));
  return found.join();
};
ok(jacket(seen[1]) === jacket(seen[2]) && jacket(seen[1]) !== jacket(seen[0]), "a style's look is what gets drawn");
const sent = (look) => {
  const wire = [];
  K.lookToWire(look, wire);
  return wire.join();
};
ok(sent({ ...rolled, drawnAs: master }) === sent(rolled) && sent(master) !== sent(rolled), "friends are told of the person's own clothes, not the style's");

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
const skyAt = (hours, night) => {
  AIR.hours = hours;
  still(cloth, night, 10);
  return cloth.sky.clone();
};
const duskSky = skyAt(15, 0.3);
ok(cloth.night < 0.01 && biggest(skyAt(15, 0), duskSky) > 0.05, "the evening sky turns while the snow is still white");
ok(biggest(skyAt(15, 1), duskSky) > 0.1 && cloth.night > 0.99, "and night comes after it");
const dawnSky = skyAt(9, 0.3);
ok(biggest(skyAt(9, 0), dawnSky) > 0.05 && biggest(duskSky, dawnSky) > 0.1, "the morning has a sky of its own");
skyAt(12, 0);
flash("overcast", () => (AIR.cloud = 1));
flash("snowfall", () => (AIR.snow = 0.6));
ok(cloth.reach > 1 / 5500, "snowfall hides what is far away");
flash("a storm", () => Object.assign(AIR, { storm: 1, fogFar: 70 }));
flash("nightfall", () => (AIR.night = 1));
Object.assign(AIR, { cloud: 1, snow: 0, storm: 0, aurora: 1, fogFar: 5000 });
still(cloth, 1, 30);
const northern = cloth.lights.uniforms.uLights.value;
ok(northern.x < 0.01 && northern.y < 0.01, "no aurora is drawn under a lid of cloud");
AIR.cloud = 0;
still(cloth, 1, 30);
ok(northern.x > 0.95 && northern.y > 0.95 && cloth.lid < 0.01, "a clear sky draws the aurora");
AIR.aurora = 0;
still(cloth, 1, 30);
ok(northern.x < 0.01 && northern.y < 0.01, "the aurora leaves when the game's own does");
ok(cloth.reach < 1e-6, "clear air hides nothing");
const heavens = new K.Heavens();
const WEATHERS = {
  clear: { cloud: 0, snow: 0, wind: 1, blizzard: 0 },
  "plain cloud": { cloud: 0.48, snow: 0, wind: 1, blizzard: 0 },
  "light snow": { cloud: 0.66, snow: 0.24, wind: 1, blizzard: 0 },
  "heavy snow": { cloud: 0.97, snow: 0.88, wind: 2.5, blizzard: 0 },
  storm: { cloud: 1, snow: 1, wind: 12, blizzard: 1 },
  whiteout: { cloud: 1, snow: 1, wind: 10.3, blizzard: 0 },
};
for (const night of [0, 1]) {
  const seen = Object.entries(WEATHERS).map(([name, w]) => {
    air.readSky({ hours: 12, aurora: 0, heavens, ...w });
    still(cloth, night, 20);
    return { name, reach: cloth.reach, sky: cloth.sky.clone() };
  });
  const when = night ? "night" : "day";
  ok(
    seen.every((s, i) => !i || s.reach > 1.4 * seen[i - 1].reach),
    `by ${when} each worse weather hides more: ${seen.map((s) => `${s.name} ${Math.round(1 / Math.max(s.reach, 1e-5))} m`).join(", ")}`,
  );
  const [, , , heavy, storm, whiteout] = seen;
  ok(biggest(storm.sky, whiteout.sky) > 0.1 && biggest(storm.sky, heavy.sky) > 0.04, `by ${when} a whiteout is pale and a storm dark`);
}
air.readSky({ hours: 12, aurora: 0, heavens, ...WEATHERS.storm, wind: 8, blizzard: 0 });
ok(AIR.storm > 0.45 && AIR.whiteout === 0, "a real gale with snow is a storm, not a whiteout");
{
  const m = new K.Snowfall(10).points.material;
  ok(m.uniforms.uFall?.value.y > 0.5 && !m.vertexShader.includes("uSnowStyle"), "the wind drives the flakes on every graphics tier");
}
air.readSky({ hours: 12, aurora: 0, heavens, ...WEATHERS.clear });
still(cloth, 1, 30);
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
let built = [];
let lamps = 0;
const renderer = {
  setRenderTarget() {},
  clear() {},
  render(stage, cam) {
    cast = [...stage.children];
    eyes = cam.layers.mask;
  },
  compileAsync(stage) {
    built = [...stage.children];
    stage.traverse((o) => o.isLight && lamps++);
    return Promise.resolve(stage);
  },
};
const plate = new air.Air(new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) }));
ok(!flake.visible, "snow is kept out of the game's own picture until it is found");
ok(plate.render(renderer, scene, camera, 0.1, 0, 0) && cast.length === 1 && cast[0] === parent, "only what is in the air is drawn on the air's plate, once");
ok(!camera.layers.test(parent.layers) && other.layers.test(camera.layers), "the game's own picture leaves out the snow and keeps the rest");
ok(eyes === parent.layers.mask, "the air's plate shows the snow");
group.visible = false;
ok(!plate.render(renderer, scene, camera, 0.1, 0, 0), "snow in a hidden group is not drawn");
scene.add(new THREE.PointLight());
await plate.warm(renderer, scene, camera);
ok(built.length === 1 && built[0] === parent, "the shader of snow that is still hidden is built ahead of time");
ok(lamps === 0, "it is built for the plate, which has no lamps");
ok(!plate.render(renderer, scene, camera, 0.1, 0, 0), "building shaders shows nothing");

const bunting = new THREE.MeshLambertMaterial();
K.setFlagSimMaterial("station", bunting);
const standIn = K.flagSimGroup.children.find((o) => o.material === bunting);
ok(standIn && !standIn.visible && standIn.geometry.hasAttribute("position"), "a flag's cloth is in the scene, unseen, before the first flag comes near");

const splats = new K.Splats(new THREE.Scene());
const [mark] = splats.group.children;
ok(mark?.material.isMeshLambertMaterial && !mark.visible, "a snowball's mark is in the scene, unseen, before the first throw");
splats.surface(0, 0, 0, new THREE.Vector3(0, 1, 0), 1, "wall");
ok(splats.group.children.length === 1 && splats.group.children[0] === mark && mark.visible, "the first snowball uses that mark");

const warmed = [];
const early = { getRenderTarget: () => null, setRenderTarget() {}, compileAsync: async () => warmed.push("game") };
await K.Graphics.prototype.warm.call({ renderer: early, artScreen: () => ({ warm: async () => warmed.push("style") }) }, scene, camera);
ok(warmed.join() === "game,style", "a style's own passes are built ahead of time, after the game's scene");

const world = new THREE.Scene();
const flat = () => 0;
new K.Breath(world);
new K.SkiSpray(world, flat);
new K.SnowPuffs(world, flat);
world.add(new K.Snowfall(10).points, new K.Plumes([0, 5, 0], [0, 1, 0, 1, 0]).group, new K.Spindrift(new THREE.Texture(), flat, flat).mesh);
world.add(new K.Sprites(4, true, "flames").points, new K.Sprites(4, false, "puffs").points, K.haloPoints([0, 4, 0], "#fff", 1.4));
let painted = 0;
world.traverse((o) => {
  const m = o.material;
  if (!m) return;
  const sh = { uniforms: { ...m.uniforms }, vertexShader: "", fragmentShader: "void main() {\n#include <opaque_fragment>\n}" };
  if (!m.isShaderMaterial) m.onBeforeCompile(sh, null);
  const text = m.isShaderMaterial ? m.fragmentShader : sh.fragmentShader;
  ok(text.includes("uReach / gl_FragCoord.w") && sh.uniforms.uReach, `${o.name || o.type} is flat ink and is lost in thick snow`);
  painted++;
});
ok(painted > 10, `everything loose in the air is painted, not only ${painted} things`);

console.log(bad ? `kunta: ${bad} failed` : "kunta: ok");
process.exit(bad ? 1 : 0);
