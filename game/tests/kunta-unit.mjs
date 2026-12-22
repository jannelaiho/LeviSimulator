import { readFileSync } from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `import * as hooks from "./src/art/hooks.ts";`,
      `import { INKS } from "./src/art/kunta/inks.ts";`,
      `import { drawBody } from "./src/art/kunta/people.ts";`,
      `import { patchChunks } from "./src/art/kunta/patch.ts";`,
      `import { flattenBuilding, ROOF_SNOW_M } from "./src/art/kunta/buildings.ts";`,
      `import { squareExtras } from "./src/art/kunta/paperwork.ts";`,
      `let drawn;`,
      `hooks.useArtStyle({ setup: patchChunks, materials: { body: (m) => (drawBody(m), (drawn = m)) } });`,
      `await import("./src/render/flagSim.ts");`,
      `const { BodyMeshes, parseBody } = await import("./src/npc/body/mesh.ts");`,
      `const { ShaderLib } = await import("three");`,
      `export { BodyMeshes, INKS, ROOF_SNOW_M, ShaderLib, drawBody, flattenBuilding, parseBody, squareExtras };`,
      `export const body = () => drawn;`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const pen = new Proxy({}, { get: (t, k) => t[k] ?? (k === "measureText" ? () => ({ width: 300 }) : () => {}), set: (t, k, v) => ((t[k] = v), true) });
Object.assign(globalThis, {
  localStorage: { getItem: () => null, setItem() {} },
  location: { search: "", hash: "", href: "http://x/" },
  document: { createElement: () => ({ getContext: () => pen }) },
});
const { BodyMeshes, INKS, ROOF_SNOW_M, ShaderLib, body, drawBody, flattenBuilding, parseBody, squareExtras } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

ok(new Set(Object.values(INKS)).size === 15, "the strip has fifteen different inks");

const house = flattenBuilding(
  [
    [0, 0],
    [10, 0],
    [10, 8],
    [0, 8],
  ],
  200,
  205,
);
for (const y of [200, 205, 205.4, 207, 212]) {
  const at = [5, y, 4];
  house.move(at, 0);
  ok(at[1] <= y && y - at[1] < ROOF_SNOW_M, `a roof at ${y} m stays within its snow, so a climber does not stand on air (${at[1]})`);
}

const square = (stand) => ({
  tree: [0, 0],
  sculpture: [20, 0],
  fires: [[6, 0]],
  benches: [
    [0, 7],
    [0, -7],
  ],
  snowmen: [[12, 5]],
  stand,
});
const posts = [];
const signs = squareExtras(
  square((x, z) => {
    posts.push([x, z]);
    return 200;
  }),
);
ok(posts.length === 5, `tree, fire, bench, sculpture and snowman get one sign each, not ${posts.length}`);
ok(signs.children.length === 2, "all signs together are two draws");
ok(squareExtras(square(() => null)).children.length === 0, "no sign is put where something already stands");
let asked = 0;
const second = squareExtras(square(() => (asked++ ? 200 : null)));
ok(asked === 6 && second.children.length === 2, "a sign whose first spot is taken tries the next one");

const file = readFileSync("src/npc/body/character.bin");
new BodyMeshes(1, "test", parseBody(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)), { glow: { value: 0 }, time: { value: 0 } });
const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
body().onBeforeCompile(shader, null);
ok(shader.vertexShader.includes("KSHOULDER = "), "people get the strip's shape");
ok(shader.fragmentShader.includes("drawPerson(diffuseColor.rgb);"), "people get a drawn face");
ok(/if \(kSkin\) gl_FragColor/.test(shader.fragmentShader), "skin keeps its own colour instead of the nearest ink");
let refused = false;
const strange = { onBeforeCompile() {} };
drawBody(strange);
try {
  strange.onBeforeCompile({ vertexShader: "", fragmentShader: "" }, null);
} catch {
  refused = true;
}
ok(refused, "a changed character shader is reported, not drawn wrong");

console.log(bad ? `kunta: ${bad} failed` : "kunta: ok");
process.exit(bad ? 1 : 0);
