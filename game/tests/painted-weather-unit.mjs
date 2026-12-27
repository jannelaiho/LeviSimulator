import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const root = new URL("..", import.meta.url).pathname;

async function load(style) {
  const start = style ? `import { useArtStyle } from "./src/art/hooks.ts"; import style from "./src/art/painted/index.ts"; useArtStyle(style);` : "";
  const out = await buildArt({
    contents: `import "./use-style"; import * as THREE from "three"; import { Sky } from "./src/world/sky.ts"; import { Snowfall } from "./src/world/snowfall.ts"; import { Plumes } from "./src/world/plumes.ts";
        import { Breath } from "./src/fx/breath.ts"; import { SkiSpray } from "./src/fx/skiSpray.ts"; import { Aurora, Sprites, Storm } from "./src/events/fx.ts"; import { weather } from "./src/render/weather.ts";
        import { SnowPuffs } from "./src/fx/snowPuff.ts"; import { Spindrift } from "./src/fx/spindrift.ts"; import { artMaterial, artOnFrame, artValue } from "./src/art/hooks.ts";
        import { uLampNight } from "./src/art/painted/light";
        import { BRUSH_FS } from "./src/art/painted/brush";
        export { uLampNight, artOnFrame, SnowPuffs, Spindrift, artMaterial, artValue, THREE, Sky, Snowfall, Plumes, Breath, SkiSpray, Aurora, Sprites, Storm, weather, BRUSH_FS };`,
    platform: "neutral",
    external: ["cloudflare:*"],
    loader: { ".glb": "binary", ".png": "dataurl", ".svg": "text" },
    mainFields: ["module", "main"],
    plugins: [
      {
        name: "use-style",
        setup(b) {
          b.onResolve({ filter: /^\.\/use-style$/ }, () => ({ path: "use-style", namespace: "test" }));
          b.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: start, resolveDir: root }));
        },
      },
    ],
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const today = await load(false);
const painted = await load(true);
const T = painted.THREE;

const FEBRUARY = { sunElev: 0.185, sunNoon: 12.58, sunHalf: 4.16, daylight: 0.7 };
const DECEMBER = { sunElev: -0.022, sunNoon: 12.35, sunHalf: 0, daylight: 0 };
const CALM = { snow: 0, cloud: 0, windX: 0.5, windZ: 0.2, visibility: 1, activity: 0, wxKind: null, wxK: 0 };
const STORM = { snow: 1, cloud: 1, windX: 10, windZ: 5, visibility: 0.1, wxKind: "blizzard", wxK: 1 };
const WHITEOUT = { ...STORM, windX: 9, windZ: 5, wxKind: null, wxK: 0 };

const sky = new painted.Sky(new T.Scene());
const u = sky.domeMat.uniforms;
const at = (hour, change, season = FEBRUARY) => {
  Object.assign(painted.weather, CALM, season, change);
  sky.setTimeOfDay(hour);
  const [zenith, horizon] = [u.uZenith.value.clone(), u.uHorizon.value.clone()];
  return {
    zenith,
    horizon,
    fog: sky.fog.far,
    sun: sky.dir.intensity,
    lid: u.uLid.value,
    snow: sky.hemi.color
      .clone()
      .multiplyScalar(sky.hemi.intensity)
      .add(sky.dir.color.clone().multiplyScalar(sky.dir.intensity * 0.4)),
  };
};
const skies = {
  clear: at(12, {}),
  overcast: at(12, { cloud: 0.48 }),
  "light snow": at(12, { cloud: 0.66, snow: 0.24, visibility: 0.84 }),
  "heavy snow": at(12, { cloud: 0.97, snow: 0.88, visibility: 0.23 }),
  storm: at(12, STORM),
  whiteout: at(12, WHITEOUT),
  dawn: at(8, {}),
  "polar dusk": at(14.5, {}, DECEMBER),
  night: at(23, {}),
  "snowy night": at(23, { cloud: 0.97, snow: 0.88, visibility: 0.23 }),
  "stormy night": at(23, STORM),
};
const far = (a, b) => Math.max(...["zenith", "horizon", "snow"].map((k) => Math.hypot(a[k].r - b[k].r, a[k].g - b[k].g, a[k].b - b[k].b)));
const names = Object.keys(skies);
const alike = names.flatMap((a, i) => names.slice(i + 1).map((b) => [far(skies[a], skies[b]), skies[a].fog / skies[b].fog, `${a} / ${b}`]));
ok(!alike.some(([d, fog]) => d < 0.025 && fog > 0.6 && fog < 1.6), `no two skies are the same (closest: ${alike.sort((a, b) => a[0] - b[0])[0][2]})`);
const violet = names.filter((n) => ["zenith", "horizon", "snow"].some((k) => skies[n][k].g < Math.min(skies[n][k].r, skies[n][k].b)));
ok(!violet.length, `nothing leans to violet ${violet.join()}`);
ok(skies.clear.lid === 0 && skies.overcast.lid > 0.99 && skies.overcast.sun < 0.3 * skies.clear.sun, "cloud closes the sky and takes the shadows away");
ok(
  skies.storm.fog < 90 && skies["heavy snow"].fog < 400 && skies["heavy snow"].fog > 3 * skies.storm.fog && skies["light snow"].fog > 2000,
  "a storm hides more than heavy snow, and light snow hides little",
);
ok(skies.whiteout.fog < skies.storm.fog && skies.whiteout.horizon.g > 1.5 * skies.storm.horizon.g, "a whiteout is paler and closer than a storm");
at(12, { ...STORM, windX: 8, windZ: 0, wxKind: null, wxK: 0 });
ok(u.uDrive.value > 0.45 && sky.fog.far > 1.2 * skies.whiteout.fog, "a real gale with snow is a storm, not a whiteout");
{
  const m = new painted.Snowfall(10).mat;
  ok(m.uniforms.uFall?.value.y > 0.5 && !m.vertexShader.includes("uSnowStyle"), "the wind drives the flakes on every graphics tier");
  at(12, {});
  ok(m.uniforms.uFall.value.y === 0, "and stops when the wind does");
}
const count = painted.artValue("flakeCount", (amount, most) => amount * most);
ok(
  count(1, 6000) === 6000 && count(1, 30000) === 16000 && count(0.24, 6000) > 2000 && count(0, 6000) === 0,
  "light snow is seen, and heavy snow is not a wall on High",
);
ok(painted.artValue("signLightWarmth", 0.5) > 0.8 && today.artValue("signLightWarmth", 0.5) === 0.5, "a shop's sign does not colour the snow in front of it");
ok(
  ["night", "snowy night", "stormy night"].every((n) => skies[n].snow.g > 0.18),
  "no night is too dark to walk in",
);
const same = at(12, { daylight: 0.38 });
ok(far(same, skies.clear) < 1e-6, "a clear forenoon has one light, whatever the season's daylight says");
let jump = 0;
for (const season of [FEBRUARY, DECEMBER]) {
  let last = at(0, {}, season);
  for (let h = 0.02; h <= 24; h += 0.02) {
    const next = at(h, {}, season);
    jump = Math.max(jump, far(last, next));
    last = next;
  }
}
ok(jump < 0.04, `the day never jumps from one colour to another (${jump.toFixed(3)})`);

const aurora = new painted.Aurora();
aurora.mat.uniforms.uAmt.value = 1;
sky.setTimeOfDay(22);
for (let i = 0; i < 900; i++) painted.artOnFrame()({ dt: 1 / 30, lightSteps: [0, 0, 0, 0], outdoor: true, night: 1 });
ok(!aurora.mat.visible && u.uLights.value.y > 0.95, "an aurora event only feeds the lights of the sky");
aurora.mat.uniforms.uAmt.value = 0;

const parts = (m) => {
  const scene = new m.THREE.Scene();
  const snow = new m.Snowfall(100);
  const plumes = new m.Plumes([0, 0, 0], [0, 0, 0, 1, 0]).group.children;
  return {
    flakes: snow.mat,
    "near flakes": snow.near.mat,
    smoke: plumes[0].material,
    "snow cannon": plumes[1].material,
    breath: new m.Breath(scene).mat,
    "ski spray": new m.SkiSpray(scene, () => 0).mat,
    puffs: new m.Sprites(4, false, "a").mat,
  };
};
const mine = parts(painted);
const mark = (m, a, behind) => {
  const f = { [T.ConstantAlphaFactor]: m.blendAlpha, [T.OneMinusSrcAlphaFactor]: 1 - a, [T.ZeroFactor]: 0, [T.OneFactor]: 1 };
  return a * f[m.blendSrcAlpha] + behind * f[m.blendDstAlpha];
};
const THINNEST = 0.22;
const drawnOver = (mark_, behind) => behind !== 0.5 && mark_ >= 0.38 && mark_ <= 0.62;
const thickness = Array.from({ length: 79 }, (_, i) => THINNEST + i / 100);
const marksAir = (m) => [0.25, 0.5, 1].every((behind) => mark(m, 0.84, behind) > 1.6 && thickness.every((a) => !drawnOver(mark(m, a, behind), behind)));
const keepsMark = (m) => [0.3, 1].every((a) => mark(m, a, 0.5) === 0.5);
const NEAR_ONE = Number(/abs\(c0\.a - 1\.0\) > ([\d.]+)\)/.exec(painted.BRUSH_FS)?.[1] ?? 9);
const lends = (behind) => thickness.filter((a) => Math.abs(mark(mine.flakes, a, behind) - 1) <= NEAR_ONE).length;
ok(
  lends(1) === 0 && lends(0.25) <= 1 && lends(0.5) <= 1,
  "a sky stroke takes no colour from the thin edge of a flake, also in front of a hidden tree or person",
);
const plain = parts(today);
for (const [name, m] of Object.entries(mine)) {
  const wash = name === "breath" || name === "snow cannon";
  ok(
    (wash
      ? keepsMark(m)
      : /\b(dab|puff)\(/.test(m.fragmentShader.split("void main")[1]) && m.fragmentShader.includes(`if (a < ${THINNEST}) discard;`) && marksAir(m)) &&
      m.uniforms.uAirLit === mine.flakes.uniforms.uAirLit,
    `${name}: painted in the light of the hour, ${wash ? "and what stands behind keeps its mark" : "marked as air"}`,
  );
  ok(plain[name].blending === today.THREE.NormalBlending && !plain[name].fragmentShader.includes("uAirLit"), `${name}: today's stay`);
}
const filled = (m, zoom) => {
  const [, born, grows] = /float size = ([\d.]+) \+ life \* ([\d.]+);/.exec(m.vertexShader).map(Number);
  const most = Number(/float maxPx = ([\d.]+);/.exec(m.vertexShader)[1]);
  return Array.from({ length: 100 }, (_, i) => Math.min((born + (grows * i) / 100) * zoom, most) ** 2).reduce((a, b) => a + b);
};
ok(
  Array.from({ length: 60 }, (_, i) => 5 * 1.12 ** i).every((zoom) => filled(mine["snow cannon"], zoom) <= filled(plain["snow cannon"], zoom)),
  "snow cannon: the mist fills no more pixels than today's spray, from afar or beside the fan",
);
const clod = /mix\(max\(uAirLit \* ([\d.]+), uFlake \* ([\d.]+)\), uAirShade \* vec3\(([\d., ]+)\), under\)/.exec(mine["ski spray"].fragmentShader);
const dustFrom = Number(/vClod = step\(float\(gl_VertexID\), ([\d.]+)\)/.exec(mine["ski spray"].vertexShader)?.[1]);
ok(
  dustFrom === mine["ski spray"].userData.clods - 0.5 &&
    mine["ski spray"].vertexShader.includes("uScale * 0.005 * vClod") &&
    mine["ski spray"].fragmentShader.includes("mix(mix(uAirShade * 1.3, uAirLit, step(0.35, vId)), clod, vClod)"),
  "ski spray: the fine dust behind the clods keeps its size and its one tone",
);
const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const clodTones = (hour, season) => {
  at(hour, {}, season);
  const { uAirLit, uFlake, uAirShade } = mine["ski spray"].uniforms;
  const [r, g, b] = clod[3].split(",").map(Number);
  const top = Math.max(lum(uAirLit.value) * clod[1], lum(uFlake.value) * clod[2]);
  return top / lum(uAirShade.value.clone().multiply(new T.Color(r, g, b)));
};
ok(
  clod &&
    [
      [12, FEBRUARY],
      [12, DECEMBER],
      [16, DECEMBER],
      [22, DECEMBER],
    ].every(([hour, season]) => clodTones(hour, season) >= 1.5),
  "ski spray: a clod's top is half again as light as its underside, by day, at dusk and at night",
);
const compiled = (m, lib) => {
  const { vertexShader, fragmentShader } = T.ShaderLib[lib];
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  m.onBeforeCompile(shader);
  return shader;
};
const thrown = new painted.SnowPuffs(new T.Scene(), () => 0).puffs[0].s.material;
const burst = new painted.SnowPuffs(new T.Scene(), () => 2);
const shown = () => burst.puffs.filter((p) => p.s.visible);
const run = (seconds) => {
  let lowest = Infinity;
  for (let i = 0; i < seconds * 60; i++) {
    burst.update(1 / 60);
    for (const p of shown()) lowest = Math.min(lowest, p.s.position.y);
  }
  return lowest;
};
burst.spawn(10, 20, 0.45);
const flecks = shown().length;
ok(flecks >= 5 && new Set(shown().map((p) => p.s.material.rotation)).size === flecks, "every fleck of a snowball hit has a shape of its own");
ok(run(0.6) >= 2, "no fleck is drawn below the ground");
ok(
  shown().some((p) => !p.crumb),
  "the powder hangs where the ball hit",
);
run(1);
ok(shown().length === 0, "and then the air is clear");
burst.spawn(10, 20, 0.45, 0, 0, 3.6);
ok(run(1.1) < 3, "lumps from a hit high on a wall fall on towards the ground");
run(1);
burst.spawn(10, 20, 0.45, 0, 0, 9);
run(1.1);
const falling = shown().filter((p) => p.crumb);
ok(falling.length > 0 && falling.every((p) => p.s.scale.x < p.size * 0.5), "from very high they are gone little by little");
run(1);
burst.smoke(10, 3.6, 20, 0.12);
ok(shown().length === 3 && shown().every((p) => !p.crumb), "a gun smokes without lumps of snow");
const loose = painted.artMaterial("looseSnow", new T.PointsMaterial());
ok(
  marksAir(thrown) &&
    compiled(thrown, "sprite").fragmentShader.includes(`if (a < ${THINNEST}) discard;`) &&
    compiled(thrown, "sprite").vertexShader.includes("vLump = rotation"),
  "thrown snow is painted and marked as air",
);
ok(
  marksAir(loose) &&
    compiled(loose, "points").fragmentShader.includes(`if (a < ${THINNEST}) discard;`) &&
    compiled(loose, "points").fragmentShader.includes("uFlake, step(0.35, vId)"),
  "loose snow is painted and marked as air",
);

const drops = painted.artMaterial("waterDrops", new T.PointsMaterial());
ok(
  marksAir(drops) &&
    drops.customProgramCacheKey() !== loose.customProgramCacheKey() &&
    compiled(drops, "points").fragmentShader !== compiled(loose, "points").fragmentShader,
  "drops of water are painted in a colour of their own",
);

const scene = new T.Scene();
const storm = new painted.Storm(scene);
const drift = new painted.Spindrift();
const halo = painted.artMaterial("lampHalos", new T.PointsMaterial({ blending: T.AdditiveBlending }));
ok(
  [new painted.Sprites(4, true, "b").mat, storm.veilMat, drift.mesh.material, halo].every(keepsMark),
  "light, blown snow and the snowstorm's veil leave the marks of what is behind them",
);
ok(halo.blendDst === T.OneFactor && storm.veilMat.blendDst === T.OneMinusSrcAlphaFactor, "light still adds and the veil still covers");
const veil = compiled(storm.veilMat, "basic");
ok(veil.fragmentShader.includes("vec4( uVeil, opacity )") && painted.artValue("stormFogTint", 1) === 0, "the snowstorm's air loses its lilac");
ok(
  today.artValue("stormFogTint", 1) === 1 && new today.Storm(new today.THREE.Scene()).veilMat.onBeforeCompile.toString().length < 60,
  "today's snowstorm stays",
);
storm.veilMat.opacity = 0.32;
const event = at(12, {});
storm.veilMat.opacity = 0;
ok(event.fog < 90 && far(event, skies.clear) > 0.1, "a snowstorm event paints the storm sky");
at(23, { cloud: 0.48 });
ok(sky.starMat.uniforms.uAlpha.value === 0 && u.uMoonAmt.value === 0, "no star or moon shows through a closed sky");

const lampsFor = (outdoor, night) => {
  painted.artOnFrame()({ lightSteps: new Float32Array(4), outdoor, night, picture: null });
  return painted.uLampNight.value;
};
ok(lampsFor(true, 1) === 1 && lampsFor(true, 0) === 0 && lampsFor(false, 1) === 0, "lamps light people at night, outdoors only");
const person = compiled(painted.artMaterial("people", new T.MeshStandardMaterial()), "standard").fragmentShader;
const portrait = person.replace(/#if NUM_POINT_LIGHTS > 0\n([^#]*?)(#else\n([^#]*?))?#endif/g, "$3");
ok(
  /float snowL = [^;]*\* uLampNight/.test(person) && /float fromLamps = [^;]*\* uLampNight;/.test(person),
  "neither the lamps nor the brighter shade reach people by day",
);
ok(
  person.includes("uniform sampler2D uFloodMap") && !portrait.includes("uFloodMap") && !portrait.includes("uLampNight"),
  "a portrait, which has no lamps, never asks for the lamp map",
);

const light = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
/** Level snow away from every lamp, as the renderer lights it. */
const snowLight = () => (0.8 * (light(sky.hemi.color) * sky.hemi.intensity + light(sky.dir.color) * sky.dir.intensity * 0.42)) / Math.PI;
for (const [name, cloud] of [
  ["clear", 0],
  ["cloudy", 0.48],
]) {
  const night = at(23, { cloud }, DECEMBER);
  const dark = snowLight();
  ok(dark > 1.6 * light(night.horizon) && dark > 2.5 * light(night.zenith), `snow stands out from the sky on a ${name} night`);
  for (let hour = 7; hour < 18; hour += 0.25) {
    at(hour, { cloud }, DECEMBER);
    if (snowLight() < 0.99 * dark) ok(false, `the snow is darker at ${hour} than in a ${name} night`);
  }
  at(12.35, { cloud }, DECEMBER);
  ok(dark < snowLight(), `a ${name} night is darker than a ${name} midwinter noon`);
}

process.exit(bad ? 1 : 0);
