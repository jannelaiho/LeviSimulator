import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await buildArt({
  contents: `import { useArtStyle } from "./src/art/hooks.ts"; import manga from "./src/art/manga/index.ts"; useArtStyle(manga);
      export * as THREE from "three"; export { manga }; export { AIR, airUniforms, setAir, stockAt } from "./src/art/manga/stocks.ts"; export { INK_PASS, PAGE } from "./src/art/manga/page.ts"; export { INK_CLOUD, INK_NIGHT } from "./src/art/manga/ground.ts";
      export const load = () => Promise.all([import("./src/world/snowfall.ts"), import("./src/world/plumes.ts"), import("./src/world/lights.ts"), import("./src/events/fx.ts"), import("./src/fx/spindrift.ts"), import("./src/season/treeLights.ts")]);`,
});
const { THREE, manga, INK_PASS, INK_CLOUD, INK_NIGHT, AIR, airUniforms, setAir, stockAt, PAGE, load } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);
const [{ Snowfall }, { Plumes }, { haloPoints }, { Aurora, Storm }, { Spindrift }, { treeLightMaterial }] = await load();

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const isMark = (name, mat, paper) => {
  ok(mat.blending === THREE.NoBlending && !mat.fragmentShader.includes("fog_linear_fragment"), `${name} is laid on without blending or fog`);
  ok(mat.fragmentShader.includes(paper) && mat.fragmentShader.includes("discard"), `${name} writes a mark`);
  ok(!mat.fragmentShader.includes("tonemapping_fragment"), `${name} keeps the mark's exact values`);
};
const drift = new Spindrift(
  new THREE.Texture(),
  () => 0,
  () => 0,
).mesh.material;
isMark("blowing snow", drift, "gl_FragColor = vec4( inside, 1.0, inside, 0.0 );");
let lamps;
const PAPER = "gl_FragColor = vec4( 1.0, 1.0, 1.0, 0.0 );";
const declared = (name, mat, names) => {
  for (const n of names) ok(new RegExp(`(float|vec[23]) (\\w+, )*${n}\\b`).test(mat.fragmentShader), `${name} still declares ${n}, which the ink text uses`);
};
declared("blowing snow", drift, ["alpha"]);
const snow = new Snowfall(8);
const near = snow.points.children[0];
isMark("falling snow", snow.points.material, PAPER);
isMark("the near flakes", near.material, PAPER);
for (const m of [snow.points.material, near.material])
  ok(
    m.vertexShader.includes("vSeed = seed;") && !/gl_PointSize = clamp\((flakeSize|uScale)/.test(m.vertexShader),
    "flakes get the ink look's own size and shape",
  );

isMark("a bulb on a small Christmas tree", treeLightMaterial(), PAPER);
{
  const m = new THREE.PointsMaterial({ size: 0.42 });
  manga.materials.fairyLights(m);
  const sh = { uniforms: {}, fragmentShader: THREE.ShaderLib.points.fragmentShader };
  m.onBeforeCompile(sh);
  ok(m.blending === THREE.NoBlending && sh.fragmentShader.includes(PAPER), "a bulb on the big tree is a dot of paper");
}

const plumes = new Plumes([0, 5, 0], [0, 1, 0, 1, 0]);
isMark("chimney smoke", plumes.group.getObjectByName("chimney-smoke").material, "gl_FragColor = vec4( 1.0 - ink, 1.0, 1.0 - ink, 0.0 );");
declared("chimney smoke", plumes.group.getObjectByName("chimney-smoke").material, ["r", "n", "c", "noise", "vSun", "vA", "vSeed"]);
isMark("snow cannons", plumes.group.getObjectByName("cannon-spray").material, PAPER);
{
  const m = haloPoints([0, 0, 0], "#fff", 1).material;
  const sh = { uniforms: {}, fragmentShader: THREE.ShaderLib.points.fragmentShader };
  m.onBeforeCompile(sh);
  ok(sh.fragmentShader.includes(PAPER), "a lamp's halo is a disc of paper");
  ok(sh.uniforms.uInkPass === INK_PASS && /uInkPass \) discard;/.test(sh.fragmentShader), "portraits and video get no paper discs");
  lamps = sh.uniforms.uLampsUp;
  ok(m.fog && sh.fragmentShader.includes("vFogDepth > fogFar"), "falling snow hides far lamps");
  const big = haloPoints([0, 0, 0], "#fff", 10).material;
  const bigSh = { uniforms: {}, fragmentShader: THREE.ShaderLib.points.fragmentShader };
  big.onBeforeCompile(bigSh);
  ok(sh.fragmentShader.includes("max( 0.2000,") && bigSh.fragmentShader.includes("max( 0.0400,"), "a wide glow does not become a wide disc");
  ok(m.customProgramCacheKey() !== big.customProgramCacheKey(), "each size has its own program");
  const loose = new THREE.PointsMaterial();
  manga.materials.looseSnow(loose);
  const looseSh = { uniforms: {}, fragmentShader: THREE.ShaderLib.points.fragmentShader };
  loose.onBeforeCompile(looseSh);
  ok(loose.blending === THREE.NoBlending && looseSh.fragmentShader.includes(PAPER), "snow blown along the ground is dots of paper");
  manga.materials.signHalo(big);
  ok(!big.visible, "no disc covers a venue sign");
}

for (const name of ["chimney-smoke", "cannon-spray"]) {
  const m = plumes.group.getObjectByName(name).material;
  ok(m.fog && m.fragmentShader.includes("#include <fog_pars_fragment>") && m.fragmentShader.includes("vFogDepth > fogFar"), `falling snow hides far ${name}`);
}

const sky = {
  hours: 22,
  twilight: 0,
  sun: 0,
  cloud: 0.2,
  snow: 0,
  wind: 0,
  blizzard: 0,
  aurora: 0.1,
  uniforms: { uCloudOff: { value: new THREE.Vector2(3, 4) } },
  light: { position: new THREE.Vector3(1, 0, 0) },
  fog: { far: 2600 },
  group: { visible: true },
};
const aurora = new Aurora();
const storm = new Storm(new THREE.Scene());
aurora.mesh.material.uniforms.uAmt.value = 0.8;
manga.onSky(sky);
ok(AIR.night === 1 && AIR.aurora === 0.8 && !aurora.mesh.material.visible, "a northern lights event is drawn by the inked sky, not over it");
ok(lamps.value === 1, "lamps are up at night");
manga.onSky({ ...sky, sun: 1 });
ok(lamps.value === 0, "no lamp discs by day");
manga.onSky({ ...sky, sun: 0.6, cloud: 0.7 });
manga.onFrame({ outdoor: true });
ok(INK_NIGHT.value === AIR.night && Math.abs(INK_NIGHT.value - 0.4) < 1e-9 && INK_CLOUD.value === 0.7, "the ground follows dusk and cloud with the sky");
manga.onFrame({ outdoor: false });
ok(INK_NIGHT.value === 0, "no night ink indoors");
const cam = new THREE.Vector3();
for (let i = 0; i < 600; i++) storm.update(0.05, 1, cam, 0);
manga.onSky(sky);
ok(AIR.storm > 0.9 && !storm.veil.material.visible, "a snowstorm event is drawn by the inked sky, not by the veil");
for (let i = 0; i < 1200; i++) storm.update(0.05, 0, cam, 0);
manga.onSky(sky);
ok(AIR.storm === 0, "a snowstorm event leaves nothing behind in the sky");
manga.onSky({ ...sky, blizzard: 0.7 });
ok(AIR.storm === 0.7, "a blizzard tears the sky");
manga.onSky({ ...sky, snow: 1, wind: 12 });
ok(AIR.storm > 0.8, "heavy snow in a strong wind tears the sky");
manga.onSky({ ...sky, snow: 1 });
ok(AIR.storm === 0, "heavy snow without wind leaves the sky whole");

const u = airUniforms();
Object.assign(AIR, { snow: 0, storm: 0 });
setAir(u, true);
ok(u.uFog.value === 0, "a clear day hides nothing");
AIR.snow = 0.8;
sky.fog.far = 200;
setAir(u, true);
ok(Math.abs(u.uFog.value - 1 / 200) < 1e-9, "snowfall hides what is past the fog, also when an event moves the fog later");
setAir(u, false);
ok(u.uFog.value === 0 && u.uAir.value.length() === 0, "no weather indoors");

const read = (hour, night) => {
  PAGE.hour = hour;
  const s = stockAt(night, true);
  return [...s.paper.toArray(), ...s.tone.toArray(), ...s.ink.toArray()];
};
const jump = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
let worst = 0;
for (const night of [0, 0.5, 1]) for (let m = 0; m < 1440; m++) worst = Math.max(worst, jump(read(m / 60, night), read(((m + 1) % 1440) / 60, night)));
for (let n = 0; n < 100; n++) worst = Math.max(worst, jump(read(17, n / 100), read(17, (n + 1) / 100)));
ok(worst < 0.02, `paper and ink change without a jump (${worst.toFixed(3)})`);
ok(
  jump(read(9, 0), read(12, 0)) > 0.03 && jump(read(12, 0), read(15, 0)) > 0.05 && jump(read(15, 0), read(15, 1)) > 0.1,
  "morning, noon, afternoon and night have their own paper",
);

if (bad) process.exit(1);
console.log("manga sky: ok");
