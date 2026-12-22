import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const root = new URL("..", import.meta.url).pathname;

async function load(style) {
  const start = style ? `import { useArtStyle } from "./src/art/hooks.ts"; import style from "./src/art/painted/index.ts"; useArtStyle(style);` : "";
  const out = await build({
    stdin: {
      contents: `import "./use-style"; import * as THREE from "three"; import { Sky } from "./src/world/sky.ts"; import { Snowfall } from "./src/world/snowfall.ts"; import { Plumes } from "./src/world/plumes.ts";
        import { Breath } from "./src/fx/breath.ts"; import { SkiSpray } from "./src/fx/skiSpray.ts"; import { Aurora, Fireworks, Sprites, Storm } from "./src/events/fx.ts"; import { weather } from "./src/render/weather.ts";
        import { SnowPuffs } from "./src/fx/snowPuff.ts"; import { Spindrift } from "./src/fx/spindrift.ts"; import { artMaterial, artValue } from "./src/art/hooks.ts";
        import { BRUSH_FS, fogReach } from "./src/art/painted/brush";
        export { SnowPuffs, Spindrift, artMaterial, artValue, THREE, Sky, Snowfall, Plumes, Breath, SkiSpray, Aurora, Fireworks, Sprites, Storm, weather, BRUSH_FS, fogReach };`,
      resolveDir: root,
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "neutral",
    nodePaths: [new URL("../node_modules", import.meta.url).pathname],
    external: ["cloudflare:*"],
    loader: { ".css": "text", ".glb": "binary", ".png": "dataurl", ".svg": "text" },
    mainFields: ["module", "main"],
    write: false,
    logLevel: "silent",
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
ok(!aurora.mat.visible && u.uAurEvent === aurora.mat.uniforms.uAmt, "an aurora event only feeds the one arc of the sky");
ok(
  !/for \(int i = 0; i < 2; i\+\+\)[^}]*foot/.test(sky.domeMat.fragmentShader) && sky.domeMat.fragmentShader.match(/float foot = /g).length === 1,
  "there is one arc",
);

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
ok(
  thickness.every((a) => mark(mine.flakes, a, 1) > 1.05) && /texture2D\(tColor, cuv\)\.a > 1\.05/.test(painted.BRUSH_FS),
  "a sky stroke takes no colour from the thinnest edge of a flake",
);
const reach = new T.Vector2();
const foggy = { fog: new T.Fog(0, 4, 62) };
painted.fogReach(reach, foggy, true);
ok(reach.x === 4 && reach.y === 62, "the brush knows how far the fog lets it see");
painted.fogReach(reach, foggy, false);
ok(reach.x > 1e5, "no fog in a room");
const plain = parts(today);
for (const [name, m] of Object.entries(mine)) {
  ok(
    /\b(dab|puff)\(/.test(m.fragmentShader.split("void main")[1]) &&
      m.fragmentShader.includes(`if (a < ${THINNEST}) discard;`) &&
      marksAir(m) &&
      m.uniforms.uAirLit === mine.flakes.uniforms.uAirLit,
    `${name}: painted dabs in the light of the hour, marked as air`,
  );
  ok(plain[name].blending === today.THREE.NormalBlending && !plain[name].fragmentShader.includes("uAirLit"), `${name}: today's stay`);
}
const compiled = (m, lib) => {
  const { vertexShader, fragmentShader } = T.ShaderLib[lib];
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  m.onBeforeCompile(shader);
  return shader;
};
const thrown = new painted.SnowPuffs(new T.Scene(), () => 0).puffs[0].s.material;
const loose = painted.artMaterial("looseSnow", new T.PointsMaterial());
ok(
  marksAir(thrown) &&
    compiled(thrown, "sprite").fragmentShader.includes(`if (a < ${THINNEST}) discard;`) &&
    compiled(thrown, "sprite").fragmentShader.includes("puff(c, 11.0"),
  "thrown snow is painted and marked as air",
);
ok(
  marksAir(loose) &&
    compiled(loose, "points").fragmentShader.includes(`if (a < ${THINNEST}) discard;`) &&
    compiled(loose, "points").fragmentShader.includes("uFlake, step(0.35, vId)"),
  "loose snow is painted and marked as air",
);

const scene = new T.Scene();
const storm = new painted.Storm(scene);
const drift = new painted.Spindrift();
const halo = painted.artMaterial("lampHalos", new T.PointsMaterial({ blending: T.AdditiveBlending }));
ok(
  [new painted.Sprites(4, true, "b").mat, new painted.Fireworks().mat, storm.veilMat, drift.mesh.material, halo].every(keepsMark),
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

process.exit(bad ? 1 : 0);
