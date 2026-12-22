import { readFileSync } from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `import * as hooks from "./src/art/hooks.ts";`,
      `import { INKS } from "./src/art/kunta/inks.ts";`,
      `import { DYES, drawBody, drawCrowd, PRINTED, printParts, snowMaster } from "./src/art/kunta/people.ts";`,
      `import { patchChunks } from "./src/art/kunta/patch.ts";`,
      `import { flattenBuilding, ROOF_SNOW_M } from "./src/art/kunta/buildings.ts";`,
      `import { squareExtras } from "./src/art/kunta/paperwork.ts";`,
      `let drawn, parts;`,
      `hooks.useArtStyle({ setup: patchChunks, materials: { body: (m) => (drawBody(m), (drawn = m)) }, values: { peopleParts: (p) => (parts = printParts(p)) } });`,
      `await import("./src/render/flagSim.ts");`,
      `const { BodyMeshes, parseBody } = await import("./src/npc/body/mesh.ts");`,
      `const { ShaderLib } = await import("three");`,
      `const { CharacterBatch, crowdMaterial, newPose, PART } = await import("./src/npc/rig.ts");`,
      `const { ownJacket } = await import("./src/npc/body/cast.ts");`,
      `const { makeLook } = await import("./src/npc/look.ts");`,
      `const { lookToWire } = await import("./src/npcshare/wire.ts");`,
      `const { Rng } = await import("./src/npc/rng.ts");`,
      `export { BodyMeshes, CharacterBatch, DYES, INKS, PART, PRINTED, ROOF_SNOW_M, Rng, crowdMaterial, drawCrowd, lookToWire, makeLook, newPose, ownJacket, snowMaster, ShaderLib, drawBody, flattenBuilding, parseBody, squareExtras };`,
      `export const body = () => drawn;`,
      `export const people = () => parts;`,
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
const K = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { BodyMeshes, DYES, INKS, PART, PRINTED, ROOF_SNOW_M, ShaderLib, body, drawBody, flattenBuilding, parseBody, squareExtras } = K;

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
ok(shader.fragmentShader.includes("drawPerson(diffuseColor.rgb, kAcross);"), "people get a drawn face");
ok(/if \(kSkin\) gl_FragColor/.test(shader.fragmentShader), "skin keeps its own colour instead of the nearest ink");
ok(new Set([...Object.values(INKS), ...Object.values(DYES)]).size === 20, "clothes have five dyes that no house is painted with");

const crowd = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
const crowdPaint = K.crowdMaterial({ value: 0 });
K.drawCrowd(crowdPaint);
crowdPaint.onBeforeCompile(crowd, null);
ok(crowd.fragmentShader.includes("vec4(kuntaDye(vColor.rgb), 1.0)"), "what people carry is printed like their clothes");

ok(PRINTED.shovel === PART.Shovel && PRINTED.farFigure === PART.LowFull, "the style names the same parts as the rig");
new K.CharacterBatch(1, "test");
const tones = (part) => {
  const [at, color] = ["position", "color"].map((name) => K.people()[part].getAttribute(name));
  return Array.from({ length: at.count }, (_, i) => ({ y: at.getY(i), red: color.getX(i), blue: color.getZ(i) }));
};
const far = tones(PRINTED.farFigure);
ok(
  far.some((v) => v.y > 1.62 && v.y <= 1.81 && v.red > v.blue + 0.1),
  "somebody far away still has a face",
);
const shaft = tones(PRINTED.shovel).filter((v) => v.red !== 1);
const [low, high] = [Math.min(...shaft.map((v) => v.y)), Math.max(...shaft.map((v) => v.y))];
ok(Math.abs(high - low - 1.3) < 0.01, `the banded shovel shaft is as long as before (${high - low})`);
ok(new Set(shaft.map((v) => v.red.toFixed(3))).size === 2, "the shovel shaft has two colours");

const rolled = K.makeLook(new K.Rng(5), "local");
const before = JSON.stringify(rolled);
const master = K.snowMaster(rolled);
ok(K.ownJacket(master.cast, master) && master.cast.hem > 2, "the snow master wears the long coat");
ok(JSON.stringify(rolled) === before && master.skin === rolled.skin && master.scale === rolled.scale, "the snow master is still the same person underneath");

const seen = [new K.CharacterBatch(1, "own"), new K.CharacterBatch(1, "styled"), new K.CharacterBatch(1, "master")];
[rolled, { ...rolled, drawnAs: master }, master].forEach((look, i) => {
  seen[i].begin();
  seen[i].add(0, 0, 0, 0, K.newPose(), look, 2);
  seen[i].end();
});
const jacket = (batch) => {
  const found = [];
  batch.group.traverse((o) => o.instanceColor && o.count && found.push(...o.instanceColor.array.slice(0, 3)));
  return found.join();
};
ok(jacket(seen[1]) === jacket(seen[2]) && jacket(seen[1]) !== jacket(seen[0]), "a style's look is what gets drawn");
const sent = (look) => {
  const wire = [];
  K.lookToWire(look, wire);
  return wire.join();
};
ok(sent({ ...rolled, drawnAs: master }) === sent(rolled) && sent(master) !== sent(rolled), "friends are told of the person's own clothes, not the style's");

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
