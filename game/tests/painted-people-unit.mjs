import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export { depthPatch, surfacePatch } from "./src/npc/body/shader.ts"; export { parseBody } from "./src/npc/body/mesh.ts";
      export { drawnPeople, drawnPeopleVertex } from "./src/art/painted/people.ts"; export { ShaderLib } from "three";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};
const throws = (run) => {
  try {
    run();
    return false;
  } catch {
    return true;
  }
};

const bin = await readFile(new URL("../src/npc/body/character.bin", import.meta.url));
const { joints } = m.parseBody(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
const today = { uniforms: {}, vertexShader: m.ShaderLib.standard.vertexShader, fragmentShader: m.ShaderLib.standard.fragmentShader };
m.surfacePatch(today, {}, joints);
const fragment = m.drawnPeople(today.fragmentShader);
const vertex = m.drawnPeopleVertex(today.vertexShader, today.fragmentShader);

const shadow = { uniforms: {}, vertexShader: m.ShaderLib.depth.vertexShader, fragmentShader: "" };
m.depthPatch(shadow, {}, joints);

const body = (text, name) => {
  const start = text.indexOf(`void ${name}(`);
  let depth = 0;
  for (let i = text.indexOf("{", start); i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return "";
};

const parts = ["face", "hair", "jacket", "trousers", "boots", "beanie", "helmet", "goggles", "backpack", "muffler", "pelt", "slimTop"];
ok(
  parts.every((name) => fragment.split(`void ${name}(`).length === 2 && body(fragment, "shadeCharacter").includes(`${name}(col`)),
  "every part of a person is drawn, once",
);
ok(
  ["{", "("].every((open, i) => [fragment, vertex].every((text) => text.split(open).length === text.split(["}", ")"][i]).length)),
  "the shader code is whole",
);
const materials = new Set([...body(today.fragmentShader, "shadeCharacter").matchAll(/vMat == (\d+)/g)].map((hit) => hit[1]));
const kept = new Set([...body(fragment, "shadeCharacter").matchAll(/vMat == (\d+)/g)].map((hit) => hit[1]));
const plain = new Set(["11", "16"]);
ok(materials.size > 12 && [...materials].every((id) => kept.has(id) || plain.has(id)), "no material of today's body is forgotten");
const flags = (text) => new Set([...text.matchAll(/\bon\((\d+)\)/g)].map((hit) => hit[1]));
ok(
  [...flags(today.fragmentShader)].every((bit) => flags(fragment).has(bit)),
  "every feature a person can have still shows",
);
ok(
  [0, 1, 2, 3, 4, 5].every((kind) => fragment.includes(`CLOTH == ${kind}`)),
  "each kind of cloth is drawn its own way",
);
ok(!/uNpcTime/.test(body(fragment, "jacket")) && /blink/.test(body(fragment, "face")), "people blink and clothes stand still");
ok(!/grain\(vB \* [1-9]\d\d/.test(fragment), "no weave or grain");
ok(vertex.includes("const vec2 SHOULDER = vec2(") && vertex.includes("const vec2 ARM_DIR = vec2("), "cloth is shaded with the body's own measures");
ok(/vC2 = cell\(mat == 4 \? 83 : 81\)/.test(vertex), "brows take the colour of the hair, and a fringe shows the skin behind it");
const cast = m.drawnPeopleVertex(shadow.vertexShader);
ok(cast.includes("if (show == 5) {") && !cast.includes("ARM_DIR"), "a shadow has the drawn head, and nothing it cannot work out");
ok(
  throws(() => m.drawnPeople("void main() {}")) && throws(() => m.drawnPeopleVertex("void main() {}", today.fragmentShader)),
  "a changed body shader is noticed, not drawn wrong",
);

process.exit(bad ? 1 : 0);
