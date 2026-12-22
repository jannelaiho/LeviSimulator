import fs from "node:fs";
import { build } from "esbuild";

globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.location = { search: "", hash: "", href: "http://x/" };
const out = await build({
  stdin: {
    contents: [
      `export { animeHeads } from "./src/art/anime/heads.ts";`,
      `export { animeBodyVertex, animePeople } from "./src/art/anime/people.ts";`,
      `export { depthPatch, surfacePatch } from "./src/npc/body/shader.ts";`,
      `export { parseBody } from "./src/npc/body/mesh.ts";`,
      `export { KINDS } from "./src/npc/body/cast.ts";`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.url": '"file:///"' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const bytes = fs.readFileSync(new URL("../src/npc/body/character.bin", import.meta.url));
const load = () => M.parseBody(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const today = load();
const drawn = M.animeHeads(load());
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const EYE = 11;

today.levels.forEach((t, level) => {
  const d = drawn.levels[level];
  ok(same(t.index.array, d.index.array), `level ${level}: the triangles stay`);
  for (const k of ["aMeta", "aBone", "aWeight"]) ok(same(t.attributes[k].array, d.attributes[k].array), `level ${level}: ${k} stays`);
  ok(
    d.attributes.position.array.every((v) => Number.isFinite(v)),
    `level ${level}: every point is a number`,
  );
  let farthest = 0;
  let belowNeck = 0;
  let length = 0;
  for (let v = 0; v < t.attributes.position.count; v++) {
    const [a, b] = [t, d].map((g) => ["getX", "getY", "getZ"].map((f) => g.attributes.position[f](v)));
    const moved = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const mat = t.attributes.aMeta.getX(v);
    if (mat < 4 || mat > EYE) belowNeck = Math.max(belowNeck, moved);
    else if (mat !== EYE && !(mat === 5 && t.attributes.aMeta.getY(v) === 0)) farthest = Math.max(farthest, moved);
    const n = d.attributes.normal;
    length = Math.max(length, Math.abs(Math.hypot(n.getX(v), n.getY(v), n.getZ(v)) - 1));
  }
  ok(belowNeck === 0, `level ${level}: clothes stay where they were (${belowNeck})`);
  ok(farthest < 0.06, `level ${level}: heads keep their size, so hats still fit (${farthest.toFixed(3)} m)`);
  ok(length < 0.1, `level ${level}: normals keep their length (${length.toFixed(3)})`);
});

const chunks = () => ({
  uniforms: {},
  vertexShader: "#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>",
  fragmentShader: "void main() {\n#include <color_fragment>\n}",
});
const surface = chunks();
const shadow = chunks();
M.surfacePatch(surface, {}, today.joints);
M.depthPatch(shadow, {}, today.joints);
const paint = M.animePeople(surface.fragmentShader);
ok(paint.includes("animeFace(col, ro);") && !/if \(vMat == 4\) face\(/.test(paint), "faces are painted by the style");
for (const [name, sh] of Object.entries({ surface, shadow }))
  ok(M.animeBodyVertex(sh.vertexShader).includes("animeHead(h, m, show);"), `hair is cut the same in the ${name}`);
const rows = Number(/A_EYE\[(\d+)\]/.exec(paint)?.[1]);
ok(rows > M.KINDS.length, `every kind of person has a row of its own, with more for the rest (${rows})`);
const faces = paint
  .match(/A_EYE\[\d+\] = vec4\[\d+\]\((.*)\);/)[1]
  .split("), ")
  .slice(3, M.KINDS.length);
ok(new Set(faces).size === faces.length, "no two kinds share their eyes");

if (bad) process.exit(1);
console.log("anime people: ok");
