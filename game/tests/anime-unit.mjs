import { readFile } from "node:fs/promises";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const bin = await readFile(new URL("../src/npc/body/character.bin", import.meta.url));
const body = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);

async function load(style) {
  const out = await buildArt({
    contents: `import "./use-style"; import * as THREE from "three"; import "./src/render/atmosphere.ts"; import { StylePass } from "./src/render/style.ts";
        import { weather } from "./src/render/weather.ts"; import { VILLAGE_LIGHT_GLSL } from "./src/world/villageLight.ts"; import { Snowfall } from "./src/world/snowfall.ts"; import { Breath } from "./src/fx/breath.ts"; import { Plumes } from "./src/world/plumes.ts"; import { Spindrift } from "./src/fx/spindrift.ts"; import { SkiSpray } from "./src/fx/skiSpray.ts"; import { Sprites, Fireworks } from "./src/events/fx.ts";
        export { weather, VILLAGE_LIGHT_GLSL, Snowfall, Breath, Plumes, Spindrift, SkiSpray, Sprites, Fireworks, artOnFrame };
        import { finishColor } from "./src/render/lowGrade.ts"; import { artMaterial, artOnFrame } from "./src/art/hooks.ts"; import { surfacePatch } from "./src/npc/body/shader.ts";
        import { parseBody } from "./src/npc/body/mesh.ts"; import { Sky } from "./src/world/sky.ts"; import { buildTerrain } from "./src/world/terrain.ts"; import { Aurora } from "./src/render/aurora.ts"; import { Aurora as EventAurora } from "./src/events/fx.ts";
        import { streaks } from "./src/art/anime/streaks.ts"; import { beastMaterial } from "./src/npc/beast/material.ts"; import { makeLayout } from "./src/interiors/layout.ts"; import { buildInterior, mats } from "./src/interiors/build.ts";
        export { THREE, StylePass, finishColor, artMaterial, surfacePatch, parseBody, buildTerrain, Sky, Aurora, EventAurora, makeLayout, buildInterior, mats, beastMaterial, streaks };`,
    plugins: [
      {
        name: "use-style",
        setup(b) {
          b.onResolve({ filter: /^\.\/use-style$/ }, () => ({ path: "use-style", namespace: "test" }));
          b.onLoad({ filter: /.*/, namespace: "test" }, () => ({
            contents: style ? `import { useArtStyle } from "./src/art/hooks.ts"; import style from "./src/art/${style}/index.ts"; useArtStyle(style);` : "",
            resolveDir: new URL("..", import.meta.url).pathname,
          }));
        },
      },
    ],
  });
  const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
  const person = {
    uniforms: {},
    vertexShader: "#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>",
    fragmentShader: "void main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n}",
  };
  const cloth = new m.THREE.MeshStandardMaterial();
  cloth.onBeforeCompile = (shader) => m.surfacePatch(shader, {}, m.parseBody(body).joints);
  m.artMaterial("body", cloth);
  cloth.onBeforeCompile(person);
  return { ...m, person: person.fragmentShader };
}

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const today = await load(null);
const anime = await load("anime");

ok(!Object.values(today.THREE.ShaderChunk).some((c) => /anime/i.test(c)) && !/anime/i.test(today.person), "today's look carries no anime code");
ok(new today.EventAurora().mesh.material.visible, "today's look keeps the aurora event's own aurora");

{
  const out = await buildArt({
    contents: `import "./probe"; import "./src/world/sky.ts"; export { palette } from "./probe"; export { animePalette } from "./src/art/anime/palette.ts";`,
    plugins: [
      {
        name: "probe",
        setup(b) {
          b.onResolve({ filter: /^\.\/probe$/ }, () => ({ path: "probe", namespace: "test" }));
          b.onLoad({ filter: /.*/, namespace: "test" }, () => ({
            contents: `import { useArtStyle } from "./src/art/hooks.ts"; export let palette; useArtStyle({ paintSky: (p) => { palette = p; } });`,
            resolveDir: new URL("..", import.meta.url).pathname,
          }));
        },
      },
    ],
  });
  const { palette, animePalette } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
  const before = Object.fromEntries(Object.entries(palette).map(([k, v]) => [k, JSON.stringify(v)]));
  animePalette(palette);
  // The glow and dusk tints fit the style as they are; animeCloudTones paints the clouds every frame.
  const kept = ["MID_TWI", "GLOW_AM", "GLOW_PM", "GLOW_DUSK", "CLOUD_LIT_NIGHT", "CLOUD_LIT_TWI", "CLOUD_LIT_SUN", "CLOUD_LIT_GREY"];
  const missed = Object.keys(palette).filter((k) => JSON.stringify(palette[k]) === before[k] && !kept.includes(k));
  ok(missed.length === 0, `every sky colour is repainted or kept on purpose${missed.length ? `: ${missed} is neither` : ""}`);
}
const coat = (m) => {
  const { vertexShader, fragmentShader } = m.THREE.ShaderLib.lambert;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  m.beastMaterial({ value: null }, { value: 0 }).onBeforeCompile(shader);
  return shader.fragmentShader;
};
ok(/furGrain\(vCoat\)/.test(coat(today)) && /\*= animeCoat\(\)/.test(coat(anime)), "animals get flat coats in the anime look only");

const lights = anime.THREE.ShaderChunk;
ok(
  /animeCut\( getShadow/.test(lights.lights_fragment_begin) && /animePool\( directLight/.test(lights.lights_fragment_begin),
  "sun shadows and lamps get hard edges",
);
ok(
  /animeShade\(/.test(lights.lights_fragment_end) && !/STYLE_RIM/.test(lights.lights_fragment_end),
  "every material gets the two-paint shadow and no rim light",
);
ok(/animeTone\(/.test(lights.tonemapping_fragment) && /vec3 animeTone\(/.test(lights.tonemapping_pars_fragment), "low graphics gets the anime tone curve");
ok(
  ["animeFace(col", "animeEye(col", "animeHair(col", "animeCloth(col"].every((call) => anime.person.includes(call)),
  "faces, eyes, hair and clothes go through the anime paint",
);
ok(!new anime.EventAurora().mesh.material.visible, "the aurora event does not add a second aurora");

ok(
  /animeLamp\( pointLight/.test(lights.lights_fragment_begin) && /animeLit\( reflectedLight/.test(lights.lights_fragment_end),
  "indoors a lamp cuts one hard pool and crossing pools stay one tone",
);
const lobby = { id: "v2", kind: "hotel", name: "Hullu Porsas", area: 0 };
const burning = (m) => m.buildInterior(m.makeLayout(lobby)).lights.filter((l) => l.base > 0);
ok(burning(today).length === 3 && burning(anime).length === 4, "the lobby bar gets a lamp of its own in the anime style only");
const techno = { id: "v18", kind: "club", name: "Taiga", area: 0 };
const overBar = (m) => {
  const lay = m.makeLayout(techno);
  const bar = lay.props.find((p) => p.t === "counter");
  const lights = m.buildInterior(lay).lights.filter((l) => l.base > 0);
  return [lights.length, lights.some((l) => l.light.position.x === bar.x && l.light.position.z === bar.z)];
};
ok(`${overBar(today)}` === "4,false" && `${overBar(anime)}` === "4,true", "the techno bar takes over a side lamp in the anime style only");
const wall = (m) => {
  const { vertexShader, fragmentShader } = m.THREE.ShaderLib.lambert;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  m.mats().solid.onBeforeCompile(shader);
  return shader;
};
ok(
  /vColor\.rgb \*= abs/.test(wall(anime).vertexShader) && !/vColor\.rgb \*= abs/.test(wall(today).vertexShader),
  "room walls get their own tones in the anime style only",
);
const finish = /relief|lampSheen/;
ok(finish.test(wall(today).fragmentShader) && !finish.test(wall(anime).fragmentShader), "rooms carry no surface texture or floor shine in the anime style");
ok(
  [0, 7.8, 9, 500].every((v) => anime.streaks(v / 50, 1 / 50) === 0) && anime.streaks(13 / 50, 1 / 50) === 0.5 && anime.streaks(18 / 50, 1 / 50) === 1,
  "paint streaks start at real speed, and a teleport has none",
);
ok(anime.streaks(340, 20) === 0, "a jump made while no picture was drawn has no paint streaks either");

const sky = new anime.Sky(new anime.THREE.Scene());
sky.setTimeOfDay(12);
ok(sky.hemi.intensity <= 1.01, `midwinter noon keeps the style's own dim shade light (${sky.hemi.intensity.toFixed(2)})`);
ok(sky.domeMat.fragmentShader.includes("vec3 bars(") && sky.domeMat.uniforms.uDay.value > 0.5, "the painted sky is drawn and knows it is day");
const noonLight = [sky.dir.intensity, sky.dir.color.r - sky.dir.color.b];
sky.setTimeOfDay(9);
ok(noonLight[0] > 2 * sky.dir.intensity && noonLight[1] > 0, "midwinter noon is bright and warm although the sun stays down");
sky.setTimeOfDay(12);
const flat = { n: 3, half: 1, cell: 1, h: new Float32Array(9), at: () => 0, normalAt: (_x, _z, out) => out.set(0, 1, 0) };
const ground = anime.buildTerrain(flat, new anime.THREE.Texture(), 1);
for (const [name, mesh] of [
  ["far", ground.mesh],
  ["near", ground.detail],
]) {
  const { vertexShader, fragmentShader } = anime.THREE.ShaderLib.lambert;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  mesh.material.onBeforeCompile(shader);
  ok(
    shader.fragmentShader.includes("snowM") &&
      shader.fragmentShader.includes("animeLines = max(") &&
      !shader.fragmentShader.includes("(1.0 - fr * 0.6) * 0.2;"),
    `the ${name} ground gets clean painted snow and drawn piste lines without the soft glow`,
  );
}
const event = new anime.EventAurora();
const always = new anime.Aurora(true);
event.mesh.material.uniforms.uAmt.value = 1;
sky.setTimeOfDay(23);
ok(always.mesh.material.uniforms.uEvent.value === 1, "the aurora event makes the one aurora stronger");
ok(/void main\(\) \{[\s\S]*col = fells\(col, d,/.test(sky.domeMat.fragmentShader), "the anime horizon shows the real fells");
ok(new anime.StylePass(0).compMat.fragmentShader.includes("float inkAt("), "the ink lines replace today's outlines");
const at = (hours, set) => {
  Object.assign(anime.weather, { snow: 0, cloud: 0, windX: 0.5, windZ: 0, wxKind: null, wxK: 0, visibility: 1, daylight: 1, sunElev: 0.04, activity: 1 }, set);
  sky.setTimeOfDay(hours);
  const u = sky.domeMat.uniforms;
  const lightness = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return {
    lid: u.uLid.value,
    band: u.uBand.value,
    noAurora: u.uNoAurora.value,
    horizon: u.uHorizon.value.getHex(),
    sky: lightness(u.uCloudDark.value),
    shade: lightness(sky.hemi.color),
    far: sky.fog.far,
    fill: sky.hemi.intensity,
    high: sky.dir.position.y / sky.dir.position.length(),
    stars: sky.starMat.uniforms.uAlpha.value,
    paint: [u.uHorizon.value, u.uMid.value, u.uZenith.value, u.uCloudLit.value, u.uCloudDark.value, sky.fog.color, sky.hemi.color, sky.dir.color].flatMap((c) =>
      c.toArray(),
    ),
    values: [...sky.fog.color.toArray(), ...sky.hemi.color.toArray(), ...sky.dir.color.toArray(), sky.dir.intensity, sky.fog.far, sky.fog.near],
  };
};
const covered = at(23, { cloud: 0.48 });
ok(covered.lid === 0 && covered.noAurora === 0, "the clouds slide away for an aurora event");
event.mesh.material.uniforms.uAmt.value = 0;
const blizzard = { snow: 1, cloud: 1, windX: 12, wxKind: "blizzard", wxK: 1 };
const clear = at(12, {});
const overcast = at(12, { cloud: 0.48 });
const light = at(12, { snow: 0.24, cloud: 0.66 });
const heavy = at(12, { snow: 0.88, cloud: 0.97 });
const storm = at(12, blizzard);
ok(clear.lid === 0 && overcast.lid === 1, "a clear sky has no cloud lid and overcast is covered");
ok(overcast.high > clear.high + 0.3, "light comes from above through the clouds, so shadows shrink");
ok(overcast.sky < light.sky && light.sky < heavy.sky && heavy.sky < storm.sky, "the sky pales from overcast to storm");
ok(clear.far > light.far && light.far > heavy.far && heavy.far > storm.far && storm.far < 100, "each heavier weather is seen less far through");
const stormInk = new anime.StylePass(0).compMat.uniforms.uStorm;
const lightSteps = new Float32Array(4);
const drawFrame = (outdoor) => {
  anime.artOnFrame()({ dt: 0, outdoor, night: 0, lightSteps, focus: new anime.THREE.Vector3(), bloom: null, picture: null });
  return lightSteps[3];
};
at(12, { cloud: 0.48 });
const keptColour = [drawFrame(true), drawFrame(false)];
at(12, {});
ok(`${[...keptColour, drawFrame(true)]}` === "1,0,0", "shadows keep some colour under clouds only");
at(12, blizzard);
drawFrame(true);
const stormOutside = stormInk.value;
drawFrame(false);
ok(stormOutside > 0.9 && stormInk.value === 0, "a storm hides far ink lines outdoors and leaves rooms alone");
at(12, {});
const night = at(23, {});
const cloudyNight = at(23, { cloud: 0.48 });
ok(night.noAurora === 0 && night.stars > 0.9, "a clear night shows the aurora and stars");
ok(cloudyNight.noAurora === 1 && cloudyNight.stars === 0, "clouds hide the aurora and stars");
const dawn = at(9, {});
const dusk = at(15.2, {});
ok(dawn.band > 0.3 && dusk.band > 0.3 && dawn.horizon !== dusk.horizon && dawn.shade > dusk.shade, "dawn and dusk are painted differently, dusk darker");
for (let h = 0; h < 24; h += 0.5)
  for (const set of [{}, { cloud: 0.3 }, { snow: 0.5, cloud: 0.9 }, blizzard]) {
    const { values } = at(h, set);
    if (values.some((v) => !Number.isFinite(v) || v < 0)) ok(false, `the light is a real colour at ${h}:00`);
  }

const SEASONS = {
  midwinter: { daylight: 0, sunElev: -0.03 },
  january: { daylight: 0.5, sunElev: 0.01 },
  may: { daylight: 1, sunElev: 0.66 },
};
for (const [season, set] of Object.entries(SEASONS)) {
  const fill = [9, 12, 15].map((h) => at(h, set).fill);
  ok(
    fill.every((v) => Math.abs(v - 1) < 0.01),
    `the shade keeps its strength through a ${season} day (${fill.map((v) => v.toFixed(2))})`,
  );
  let step = 0;
  let before = at(0, set);
  for (let i = 1; i <= 2400; i++) {
    const now = at((i / 100) % 24, set);
    step = Math.max(step, Math.abs(now.stars - before.stars), ...now.paint.map((v, k) => Math.abs(v - before.paint[k])));
    before = now;
  }
  ok(step < 0.03, `the sky never jumps through a ${season} day (largest step ${step.toFixed(3)})`);
}

const painted = (slot, material, lib) => {
  anime.artMaterial(slot, material);
  const shader = { uniforms: {}, fragmentShader: anime.THREE.ShaderLib[lib].fragmentShader };
  material.onBeforeCompile(shader);
  return shader.fragmentShader;
};
ok(
  /animeDisc\( gl_PointCoord/.test(painted("sparks", new anime.THREE.PointsMaterial(), "points")) &&
    !/animeDisc/.test(painted("sparks", new anime.THREE.MeshBasicMaterial(), "basic")) &&
    /animeDisc\( vMapUv/.test(painted("guidingLight", new anime.THREE.SpriteMaterial(), "sprite")),
  "point lamps and the light in a dream are flat discs, solid flames are left alone",
);
const flakes = new anime.Snowfall(8).points;
const breath = new anime.Breath(new anime.THREE.Scene()).points;
ok(
  [flakes, flakes.children[0], breath].every((p) => p.material.fragmentShader.includes("vec2 fleck(")),
  "falling snow and breath are drawn as flat shapes",
);
ok(!/fleck/.test(new today.Snowfall(8).points.material.fragmentShader), "today's look keeps its soft flakes");
ok(/spill = 0\.42/.test(anime.VILLAGE_LIGHT_GLSL) && !/spill = 0\.42/.test(today.VILLAGE_LIGHT_GLSL), "light from windows lands with a hard edge");

const noise = new anime.THREE.Texture();
const plumes = new anime.Plumes([0, 5, 0], [0, 5, 0, 1, 0]);
const inTheAir = [
  ...plumes.group.children.map((p) => p.material),
  new anime.Spindrift(
    noise,
    () => 0,
    () => 0,
  ).mesh.material,
  new anime.SkiSpray(new anime.THREE.Scene(), () => 0).points.material,
  new anime.Sprites(1, false, "p").points.material,
];
ok(
  inTheAir.length === 5 && inTheAir.every((m) => /fleck|stream/.test(m.fragmentShader) && m.uniforms.uFleckLit),
  "smoke, cannon spray, spindrift, ski spray and event puffs are painted",
);
ok(
  new anime.Sprites(1, true, "f").points.material.fragmentShader !== new today.Sprites(1, true, "f").points.material.fragmentShader &&
    new anime.Fireworks().points.material.fragmentShader !== new today.Fireworks().points.material.fragmentShader,
  "event flames and fireworks are painted",
);
for (const [slot, material, lib] of [
  ["snowPuffs", new anime.THREE.SpriteMaterial(), "sprite"],
  ["looseSnow", new anime.THREE.PointsMaterial(), "points"],
]) {
  anime.artMaterial(slot, material);
  const shader = { uniforms: {}, fragmentShader: anime.THREE.ShaderLib[lib].fragmentShader };
  material.onBeforeCompile(shader);
  ok(/fleck\(/.test(shader.fragmentShader) && shader.uniforms.uFleckLit, `${slot} is painted`);
}

const grey = anime.finishColor(new anime.THREE.Color().setRGB(0.4, 0.4, 0.4, anime.THREE.LinearSRGBColorSpace), 1, new anime.THREE.Color());
ok(Math.abs(grey.r - 0.4) < 1e-6, "fog on low graphics takes the same tone curve");

process.exit(bad ? 1 : 0);
