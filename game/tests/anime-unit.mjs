import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const bin = await readFile(new URL("../src/npc/body/character.bin", import.meta.url));
const body = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);

const withAnime = (on) => ({
  name: "anime-flag",
  setup(b) {
    b.onLoad({ filter: /src\/flags\.ts$/ }, async ({ path }) => ({
      contents: (await readFile(path, "utf8")).replace(/(ANIME_ENABLED: boolean = )\w+/, `$1${on}`),
      loader: "ts",
    }));
  },
});

async function load(on) {
  const out = await build({
    stdin: {
      contents: `import * as THREE from "three"; import "./src/render/atmosphere.ts"; import "./src/render/style.ts"; import "./src/render/lowGrade.ts";
        import { surfacePatch } from "./src/npc/body/shader.ts"; import { parseBody } from "./src/npc/body/mesh.ts";
        import { Aurora as EventAurora } from "./src/events/fx.ts";
        export { THREE, surfacePatch, parseBody, EventAurora };`,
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
    plugins: [withAnime(on)],
  });
  const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
  const person = {
    uniforms: {},
    vertexShader: "#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>",
    fragmentShader: "void main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n}",
  };
  m.surfacePatch(person, {}, m.parseBody(body).joints);
  return { ...m, person: person.fragmentShader };
}

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const off = await load(false);
const on = await load(true);

ok(!Object.values(off.THREE.ShaderChunk).some((c) => /anime/i.test(c)), "switched off, no shared shader carries any anime code");
ok(!/anime/i.test(off.person), "switched off, people are painted as today");
ok(new off.EventAurora().mesh.material.visible, "switched off, the aurora event draws its own aurora");

const lights = on.THREE.ShaderChunk;
ok(
  /animeCut\( getShadow/.test(lights.lights_fragment_begin) && /animePool\( directLight/.test(lights.lights_fragment_begin),
  "sun shadows and lamps get hard edges",
);
ok(
  /animeShade\(/.test(lights.lights_fragment_end) && !/STYLE_RIM/.test(lights.lights_fragment_end),
  "every material gets the two-paint shadow and no rim light",
);
ok(/animeTone\(/.test(lights.tonemapping_fragment), "phones get the anime tone curve");
ok(
  ["animeFace(col", "animeEye(col", "animeHair(col", "animeCloth(col"].every((call) => on.person.includes(call)),
  "faces, eyes, hair and clothes go through the anime paint",
);
ok(!new on.EventAurora().mesh.material.visible, "the aurora event does not add a second aurora");

process.exit(bad ? 1 : 0);
