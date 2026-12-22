import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const root = new URL("..", import.meta.url).pathname;

async function load(style) {
  const start = style ? `import { useArtStyle } from "./src/art/hooks.ts"; import style from "./src/art/${style}/index.ts"; useArtStyle(style);` : "";
  const out = await build({
    stdin: {
      contents: `import "./use-style"; import * as THREE from "three"; import { StylePass } from "./src/render/style.ts"; import { artMaterial, artOnFrame, artModel, artValue } from "./src/art/hooks.ts";
        import { surfacePatch } from "./src/npc/body/shader.ts"; import { parseBody } from "./src/npc/body/mesh.ts"; import { Sky } from "./src/world/sky.ts"; import { buildTerrain } from "./src/world/terrain.ts";
        import { Aurora } from "./src/render/aurora.ts"; import { treeColors } from "./src/art/painted/spruce.ts";
        export { THREE, StylePass, artMaterial, artOnFrame, artModel, artValue, surfacePatch, parseBody, Sky, buildTerrain, Aurora, treeColors };`,
      resolveDir: root,
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    write: false,
    loader: { ".css": "text" },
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
  ["vec3 drawnN = normal;", "p = h * HEAD * 0.86", "|| mat == 11 ||", "vDirectionalShadowCoord[0].z -= 0.0012;"].every((s) => figure.vertexShader.includes(s)),
  "heads get the drawn proportions and do not shade themselves",
);
ok(figure.fragmentShader.includes("gFine = 0.0;") && figure.fragmentShader.includes("vMat == 4 ? 1.0 : mix(0.66"), "cloth loses its fine grain");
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
painted.artOnFrame()({ camera, picture, bloom, lightSteps });
ok(bloom.skip && picture.uBloomOn.value === 0 && lightSteps.every((v) => v === 0), "there is no glow");
ok(brush.uniforms.uCamWorld.value.elements[12] === 3 && brush.uniforms.uLight.value === 1.3, "the brush follows the camera and the exposure");
painted.artOnFrame()({ camera, picture: null, bloom: null, lightSteps });

const sky = new painted.Sky(new T.Scene());
sky.setTimeOfDay(12);
ok(sky.domeMat.fragmentShader.includes("float sheet(") && sky.domeMat.uniforms.uDay.value > 0.5, "the painted sky is drawn and knows it is day");
ok(!sky.aurora.mat.visible && sky.domeMat.uniforms.uAur === sky.aurora.mat.uniforms.uStrength, "the sky paints the one northern light");

const flat = { n: 3, half: 1, cell: 1, h: new Float32Array(9), at: () => 0, normalAt: (_x, _z, out) => out.set(0, 1, 0) };
const ground = painted.buildTerrain(flat, new T.Texture(), 1);
for (const mesh of [ground.mesh, ground.detail]) {
  const { vertexShader, fragmentShader } = T.ShaderLib.lambert;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  mesh.material.onBeforeCompile(shader);
  const s = shader.fragmentShader;
  ok(
    s.includes("vec3 fresh = ") && s.includes("* 0.42 * uSnowDay") && !s.includes("(1.0 - fr * 0.6) * 0.2;") && s.includes("float glintF = 0.0 * "),
    `${mesh.name || "ground"}: painted snow, no glow or glitter`,
  );
}

ok(
  painted.treeColors(treeSource).includes("float toneT") && !painted.treeColors(treeSource).includes("vec3 ic = instanceColor.xyz;"),
  "tree colours are found and replaced",
);
const tree = painted.artModel("tree");
const size = (g) => g.getAttribute("position").count / 3;
ok(new painted.StylePass(0).compMat.uniforms.tDab.value === brush.uniforms.tDab.value, "one sheet of dabs serves every new pass");
const outline = (allowed) => painted.artValue("outline", { line: 0, lineFar: 110, ao: 0, allowed }).line;
ok(outline(true) === 1 && outline(false) > 0 && outline(false) < 0.05, "turning outlines off keeps the brush and drops the lines");
ok(
  [0, 1].every((t) => size(tree(t, 1)) < 160 && size(tree(t, 2)) < 420),
  "far and low graphics spruces stay light",
);
ok(
  size(tree(0, 0)) > size(tree(0, 2)) && size(tree(0, 2)) > size(tree(0, 1)) && tree(2, 0) === null,
  "spruces get lighter with distance and pines stay as they are",
);

process.exit(bad ? 1 : 0);
