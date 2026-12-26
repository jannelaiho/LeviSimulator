import { readFile } from "node:fs/promises";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const root = new URL("..", import.meta.url).pathname;

async function load(style) {
  const start = style ? `import { useArtStyle } from "./src/art/hooks.ts"; import style from "./src/art/${style}/index.ts"; useArtStyle(style);` : "";
  const out = await buildArt({
    contents: `import "./use-style"; import * as THREE from "three"; import { StylePass } from "./src/render/style.ts"; import { artMaterial, artOnFrame, artModel, artValue } from "./src/art/hooks.ts";
        import { surfacePatch } from "./src/npc/body/shader.ts"; import { parseBody } from "./src/npc/body/mesh.ts"; import { Sky } from "./src/world/sky.ts"; import { buildTerrain } from "./src/world/terrain.ts";
        import { Aurora } from "./src/render/aurora.ts"; import { treeColors } from "./src/art/painted/spruce.ts";
        import { mats } from "./src/interiors/buildKit.ts"; import { buildInterior } from "./src/interiors/build.ts"; import { makeLayout } from "./src/interiors/layout.ts"; import { lampFrame } from "./src/interiors/lamps.ts"; import { paintedPlan } from "./src/art/painted/room.ts";
        export { lampFrame, mats, buildInterior, makeLayout, paintedPlan, THREE, StylePass, artMaterial, artOnFrame, artModel, artValue, surfacePatch, parseBody, Sky, buildTerrain, Aurora, treeColors };`,
    platform: "neutral",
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

const bin = await readFile(new URL("../src/npc/body/character.bin", import.meta.url));
const body = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
const treeSource = await readFile(new URL("../src/world/trees.ts", import.meta.url), "utf8");
const today = await load(null);
const painted = await load("painted");
const T = painted.THREE;

const person = (m) => {
  const cloth = new m.THREE.MeshStandardMaterial();
  cloth.onBeforeCompile = (shader) => m.surfacePatch(shader, {}, m.parseBody(body).joints);
  m.artMaterial("body", cloth);
  const { vertexShader, fragmentShader } = m.THREE.ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  cloth.onBeforeCompile(shader);
  shader.defines = cloth.defines;
  return shader;
};

const figure = person(painted);
ok(
  figure.fragmentShader.includes("if (linearToOutputTexel(vec4(0.5)).r < 0.51) gl_FragColor.a = 0.50;") &&
    !person(today).fragmentShader.includes("gl_FragColor.a = 0.50;"),
  "people are marked as alive, only in this style",
);
ok(
  figure.fragmentShader.includes("#define STROKE") && figure.fragmentShader.includes("reflectedLight.directDiffuse = diffuseColor.rgb * key * lit;"),
  "people get a drawn face and flat colours",
);
ok(
  ["vec3 drawnN = posedNormal;", "p = h * HEAD * 0.86", "|| mat == 11 ||", "vDirectionalShadowCoord[0].z -= 0.0012;"].every((s) =>
    figure.vertexShader.includes(s),
  ),
  "heads get the drawn proportions and do not shade themselves",
);
ok(
  figure.fragmentShader.includes("gFine = 0.0;") && figure.fragmentShader.includes("if (vMat < 15 && vMat != 4) col *= mix(0.66"),
  "cloth loses its fine grain",
);
const leastShade = Number(figure.fragmentShader.match(/max\(shadeL, ([\d.]+) \+ [\d.]+ \* sunL\)/)?.[1]);
ok(
  leastShade >= 0.25 && "PAINTED_SNOWLIT" in figure.defines && figure.fragmentShader.includes("if (bare) col *= 1.3"),
  "the shaded side of a person stays readable at night, the face most of all",
);
ok(
  T.ShaderChunk.lights_fragment_begin.includes("1.0 - 0.88 * smoothstep") && !today.THREE.ShaderChunk.lights_fragment_begin.includes("1.0 - 0.88 * smoothstep"),
  "lamps go pale by day, only in this style",
);
ok(!T.ShaderChunk.lights_fragment_end.includes("STYLE_RIM"), "nothing gets a rim light");

const brush = new painted.StylePass(0).compMat;
ok(brush.fragmentShader.includes("vec3 dab(") && brush.uniforms.tDab.value.image.width === 512, "the brush takes the place of today's outlines");
ok(!new today.StylePass(0).compMat.fragmentShader.includes("vec3 dab("), "today's outlines stay");

const camera = new T.PerspectiveCamera(50, 1.5, 0.1, 100);
camera.position.set(3, 4, 5);
const picture = { uExposure: { value: 1.3 }, uBloomOn: { value: 1 } };
const bloom = { skip: false };
const lightSteps = new Float32Array([0.5, 0.35, 0, 0]);
const scene = new T.Scene();
painted.artOnFrame()({ scene, camera, picture, bloom, lightSteps });
ok(bloom.skip && picture.uBloomOn.value === 0 && lightSteps.every((v) => v === 0), "there is no glow");
ok(brush.uniforms.uCamWorld.value.elements[12] === 3 && brush.uniforms.uLight.value === 1.3, "the brush follows the camera and the exposure");
painted.artOnFrame()({ scene, camera, picture: null, bloom: null, lightSteps });
ok(brush.uniforms.uRoom.value === 1, "indoors the brush follows the boards");
painted.artOnFrame()({ scene, camera, picture, bloom, lightSteps, outdoor: true });
ok(brush.uniforms.uRoom.value === 0, "outdoors it does not");
const clearReach = brush.uniforms.uFog.value.x;
scene.fog = new T.Fog(0, 4, 62);
painted.artOnFrame()({ scene, camera, picture, bloom, lightSteps, outdoor: true });
ok(clearReach > 1e5 && brush.uniforms.uFog.value.x === 4 && brush.uniforms.uFog.value.y === 62, "the brush knows how far the fog lets it see");
ok(
  /if \(open_\(d0\)\) \{ gl_FragColor = vec4\(sky\(/.test(brush.fragmentShader) && /-viewZ\(d\) >= uFog\.y/.test(brush.fragmentShader),
  "what the fog hides is painted as sky",
);

const roomShader = (m) => {
  const { vertexShader, fragmentShader } = m.THREE.ShaderLib.lambert;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  m.mats().solid.onBeforeCompile(shader);
  return shader;
};
const roomPaint = roomShader(painted);
ok(
  roomPaint.fragmentShader.includes("lifted( paint ) * light") && roomPaint.vertexShader.includes("aGrain.xy * 20.0, 0.0, aGrain.w);"),
  "rooms are painted in shade, room light and lamp pools, without floor shine",
);
ok(roomPaint.fragmentShader.includes("lifted( diffuseColor.rgb ) * uDaylight"), "a yard by day has its dark paints lifted too");
ok(!roomShader(today).fragmentShader.includes("vec3 lifted = paint"), "today's rooms stay");
const venues = [
  { id: "v12", kind: "bar", name: "Bar", area: 0 },
  { id: "v2", kind: "hotel", name: "Hotel", area: 0 },
  { id: "v18", kind: "club", name: "Taiga", area: 0 },
  { id: "v44", kind: "sauna", name: "Sauna", area: 0 },
];
const brightness = (m, venue, beat, bar, t) => {
  const { lights } = m.buildInterior(m.makeLayout(venue));
  m.lampFrame(lights, t, 1 / 60, beat, bar, 1);
  return lights.map((l) => l.light.intensity.toFixed(3)).join();
};
for (const venue of venues) {
  const plan = painted.makeLayout(venue);
  const before = JSON.stringify(plan);
  const lay = painted.paintedPlan(plan);
  ok(JSON.stringify(plan) === before && lay.lights.length === plan.lights.length, `${venue.id}: the game's own plan is left alone`);
  ok(brightness(painted, venue, 0, 4, 0) === brightness(painted, venue, 1, 4.6, 0.37), `${venue.id}: every lamp burns steadily`);
}
ok(brightness(today, venues[2], 0, 4, 0) !== brightness(today, venues[2], 1, 4.6, 0.37), "today's club lamps follow the music");
const lodge = painted.makeLayout({ id: "v34", kind: "club", name: "Hissi", area: 0 });
const floorOf = (lay) => lay.rooms.find((r) => r.name === "Ice bar").floor;
ok(floorOf(painted.paintedPlan(lodge)) === floorOf(lodge), "the ice bar keeps its tiles");
const lobby = painted.makeLayout({ id: "plain", kind: "hotel", name: "Testi", area: 200 });
ok(painted.paintedPlan(lobby).rooms[0].wall !== lobby.rooms[0].wall, "log walls turn silver");

const sky = new painted.Sky(new T.Scene());
sky.setTimeOfDay(12);
ok(sky.domeMat.fragmentShader.includes("float bank(") && sky.domeMat.uniforms.uDay.value > 0.5, "the painted sky is drawn and knows it is day");
ok(!sky.aurora.mat.visible && sky.domeMat.fragmentShader.includes("revontulet(col"), "the sky paints the one northern light");
ok(/seen > 0\.0 \? bank\(/.test(sky.domeMat.fragmentShader), "clouds that would not show are not worked out");
ok(/col = mix\(revontulet\(col.*, col, moon\);/.test(sky.domeMat.fragmentShader), "the moon stands in front of the northern lights");
const footOfArc = Number(sky.domeMat.fragmentShader.match(/vec3 arc\(\s*float a\s*\) \{ return vec3\(\s*([\d.]+) -/)?.[1]);
const topOfLevelView = Math.sin((14 * Math.PI) / 180);
ok(footOfArc > 0.1 && footOfArc < topOfLevelView - 0.05, "the northern light stands where a player looks without tilting the camera up");

{
  const m = painted.artMaterial("scenery", new T.MeshLambertMaterial({ vertexColors: true }));
  const { vertexShader, fragmentShader } = T.ShaderLib.lambert;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  m.onBeforeCompile(shader);
  const s = shader.fragmentShader;
  ok(
    s.indexOf("float snowy") > 0 && s.indexOf("float snowy") < s.indexOf("* uSceneryDay") && s.includes("mix(1.0, held, snowy)") && shader.uniforms.uSceneryDay,
    "snow on stones, bushes and banks is painted with the tones of the ground, and lamps do not burn it out",
  );
  ok(m.customProgramCacheKey() !== new T.MeshLambertMaterial().customProgramCacheKey(), "scenery has its own program");

  const heap = painted.artMaterial("snowPiles", new T.MeshLambertMaterial({ vertexColors: true }));
  const piled = { uniforms: {}, vertexShader, fragmentShader };
  heap.onBeforeCompile(piled);
  const sideTone = (glsl, name) => {
    const [r, g, b] = glsl.split(`vec3 ${name} = mix(`)[1].split("vec3(")[2].split(",").map(Number.parseFloat);
    return (r + g + b) / 3;
  };
  ok(
    sideTone(s, "solid") < sideTone(piled.fragmentShader, "lay") - 0.15,
    "the snowy side of a thing is darker than the side of a heap, so that it shows in flat light",
  );
  const rule = s.match(/float snowWhite = ([^;]+);/)[1];
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  const smoothstep = (a, b, x) => clamp01((x - a) / (b - a)) ** 2 * (3 - 2 * clamp01((x - a) / (b - a)));
  const snowWhite = (hex, night) => {
    const boost = 1 + 0.25 * night;
    const c = new T.Color(hex).multiplyScalar(boost);
    return new Function("smoothstep", "max", "lo", "diffuseColor", "diffuse", `return ${rule};`)(smoothstep, Math.max, Math.min(c.r, c.g, c.b), c, {
      r: boost,
    });
  };
  for (const night of [0, 0.5, 1]) {
    ok(
      ["#eef3fa", "#dde5ef", "#dfe7f1"].every((snow) => snowWhite(snow, night) > 0.9),
      `snow on things is known as snow (night ${night})`,
    );
    ok(
      ["#ececec", "#f2f2ee", "#c9ccd1", "#b0b4ba"].every((paint) => snowWhite(paint, night) < 0.05),
      `white and silver cars are not taken for snow (night ${night})`,
    );
  }
  ok(!piled.fragmentShader.includes("vec3 solid"), "heaps keep the tones of the ground");
  ok(
    /texture2D\( uFloodMap,[^;]+\.g;/.test(piled.fragmentShader) && piled.uniforms.uFloodMap && piled.uniforms.uFlood,
    "the slope lamps light a snow jump as they light the piste around it",
  );
  ok(m.customProgramCacheKey() !== heap.customProgramCacheKey(), "things and heaps do not share a program");
}

const flat = { n: 3, half: 1, cell: 1, h: new Float32Array(9), at: () => 0, normalAt: (_x, _z, out) => out.set(0, 1, 0) };
const ground = painted.buildTerrain(flat, new T.Texture(), 1);
for (const mesh of [ground.mesh, ground.detail]) {
  const { vertexShader, fragmentShader } = T.ShaderLib.lambert;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  mesh.material.onBeforeCompile(shader);
  const s = shader.fragmentShader;
  ok(
    s.includes("vec3 CREAM = ") && s.includes("* 0.42 * uSnowDay") && !s.includes("(1.0 - fr * 0.6) * 0.2;") && s.includes("float glintF = 0.0 * "),
    `${mesh.name || "ground"}: painted snow, no glow or glitter`,
  );
  ok(
    !["vec2 gw = ", "if (grainF > 0.0) {", "if (open * nearF > 0.0) {"].some((relief) => s.includes(relief)),
    `${mesh.name || "ground"}: works out no relief that the paint covers`,
  );
  ok(
    shader.uniforms.uRunMap &&
      shader.uniforms.uHillMap &&
      s.includes("bool runAt(") &&
      s.indexOf("vec3 lampsNear") > s.indexOf("NUM_POINT_LIGHTS; i") &&
      s.indexOf("vec3 lampsNear") < s.indexOf("NUM_DIR_LIGHTS; i") &&
      s.includes("sunny = reflectedLight.directDiffuse - lampsNear") &&
      s.includes("sunny + rest * mix(1.0, held, 1.0 - lake)") &&
      s.indexOf("const float KNEE") < s.indexOf("#include <opaque_fragment>"),
    `${mesh.name || "ground"}: knows the runs and the fall of the fell, and holds the lamps back before the light is written`,
  );
}

ok(
  painted.treeColors(treeSource).includes("float toneT") && !painted.treeColors(treeSource).includes("vec3 ic = instanceColor.xyz;"),
  "tree colours are found and replaced",
);
const tree = painted.artModel("tree");
const size = (g) => g.getAttribute("position").count / 3;
ok(new painted.StylePass(0).compMat.uniforms.tDab.value === brush.uniforms.tDab.value, "one sheet of dabs serves every new pass");
const lastPass = new T.ShaderMaterial();
painted.artMaterial("picture", lastPass);
ok("THIN" in lastPass.defines && lastPass.fragmentShader.includes("like < 1.5"), "the last pass smooths edges and fades loose dots");
const outline = (allowed) => painted.artValue("outline", { line: 0, lineFar: 110, ao: 0, allowed }).line;
ok(
  painted.artValue("outline", { line: 1, lineFar: 110, ao: 0, allowed: true, samples: 4 }).samples === 0 &&
    today.artValue("outline", { line: 1, lineFar: 110, ao: 0, allowed: true, samples: 4 }).samples === 4,
  "the scene is drawn without edge smoothing only where the last pass does it",
);
ok(outline(true) === 1 && outline(false) > 0 && outline(false) < 0.05, "turning outlines off keeps the brush and drops the lines");
ok(
  [0, 1, 2, 3].every((t) => size(tree(t, 1)) < 160 && size(tree(t, 2)) < 420),
  "far and low graphics trees stay light",
);
ok(size(tree(0, 0)) > size(tree(0, 2)) && size(tree(0, 2)) > size(tree(0, 1)), "spruces get lighter with distance");

process.exit(bad ? 1 : 0);
