import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const bin = await readFile(new URL("../src/npc/body/character.bin", import.meta.url));
const body = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);

async function load(style) {
  const out = await build({
    stdin: {
      contents: `import "./use-style"; import * as THREE from "three"; import "./src/render/atmosphere.ts"; import { StylePass } from "./src/render/style.ts";
        import { finishColor } from "./src/render/lowGrade.ts"; import { artMaterial } from "./src/art/hooks.ts"; import { surfacePatch } from "./src/npc/body/shader.ts";
        import { parseBody } from "./src/npc/body/mesh.ts"; import { Sky } from "./src/world/sky.ts"; import { buildTerrain } from "./src/world/terrain.ts"; import { Aurora } from "./src/render/aurora.ts"; import { Aurora as EventAurora } from "./src/events/fx.ts";
        import { beastMaterial } from "./src/npc/beast/material.ts"; import { makeLayout } from "./src/interiors/layout.ts"; import { buildInterior, mats } from "./src/interiors/build.ts";
        export { THREE, StylePass, finishColor, artMaterial, surfacePatch, parseBody, buildTerrain, Sky, Aurora, EventAurora, makeLayout, buildInterior, mats, beastMaterial };`,
      resolveDir: new URL("..", import.meta.url).pathname,
      loader: "ts",
    },
    bundle: true,
    nodePaths: [new URL("../node_modules", import.meta.url).pathname],
    format: "esm",
    platform: "neutral",
    loader: { ".css": "text" },
    mainFields: ["module", "main"],
    write: false,
    logLevel: "silent",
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
  const out = await build({
    stdin: {
      contents: `import "./probe"; import "./src/world/sky.ts"; export { palette } from "./probe"; export { animePalette } from "./src/art/anime/palette.ts";`,
      resolveDir: new URL("..", import.meta.url).pathname,
      loader: "ts",
    },
    bundle: true,
    nodePaths: [new URL("../node_modules", import.meta.url).pathname],
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    write: false,
    logLevel: "silent",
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

const sky = new anime.Sky(new anime.THREE.Scene());
sky.setTimeOfDay(12);
ok(sky.hemi.intensity <= 1.01, `midwinter noon keeps the style's own dim shade light (${sky.hemi.intensity.toFixed(2)})`);
ok(sky.domeMat.fragmentShader.includes("vec3 bars(") && sky.domeMat.uniforms.uDay.value > 0.5, "the painted sky is drawn and knows it is day");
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
    shader.fragmentShader.includes("snowM") && !shader.fragmentShader.includes("(1.0 - fr * 0.6) * 0.2;"),
    `the ${name} ground gets clean painted snow without the soft glow`,
  );
}
const event = new anime.EventAurora();
const always = new anime.Aurora(true);
event.mesh.material.uniforms.uAmt.value = 1;
sky.setTimeOfDay(23);
ok(always.mesh.material.uniforms.uEvent.value === 1, "the aurora event makes the one aurora stronger");
ok(new anime.StylePass(0).compMat.fragmentShader.includes("float inkAt("), "the ink lines replace today's outlines");
const grey = anime.finishColor(new anime.THREE.Color().setRGB(0.4, 0.4, 0.4, anime.THREE.LinearSRGBColorSpace), 1, new anime.THREE.Color());
ok(Math.abs(grey.r - 0.4) < 1e-6, "fog on low graphics takes the same tone curve");

process.exit(bad ? 1 : 0);
