import { readFileSync } from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `import * as hooks from "./src/art/hooks.ts";`,
      `import { INKED, inkBody, inkCrowd, inkParts } from "./src/art/manga/people.ts";`,
      `let parts;`,
      `const drawn = {};`,
      `const keep = (name) => (m) => void (drawn[name] = m);`,
      `hooks.useArtStyle({ values: { peopleParts: (p) => (parts = inkParts(p)) }, materials: { people: keep("people"), body: keep("body") } });`,
      `await import("./src/render/flagSim.ts");`,
      `const { CharacterBatch, PART } = await import("./src/npc/rig.ts");`,
      `new CharacterBatch(1);`,
      `const { BodyMeshes, parseBody } = await import("./src/npc/body/mesh.ts");`,
      `const { ShaderLib } = await import("three");`,
      `export { BodyMeshes, INKED, PART, ShaderLib, drawn, inkBody, inkCrowd, parseBody, parts };`,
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
Object.assign(globalThis, { localStorage: { getItem: () => null, setItem() {} }, location: { search: "", hash: "", href: "http://x/" } });
const { BodyMeshes, INKED, PART, ShaderLib, drawn, inkBody, inkCrowd, parseBody, parts } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};
const where = { ski: PART.Ski, pole: PART.Pole, board: PART.Board, farFigure: PART.LowFull };
for (const [name, at] of Object.entries(where)) ok(INKED[name] === at, `${name} is part ${at} of the rig, not ${INKED[name]}`);

const vertices = (part) => {
  const g = parts[part];
  const [at, color, tone] = ["position", "color", "npcTone"].map((k) => g.getAttribute(k));
  return Array.from({ length: at.count }, (_, i) => ({ y: at.getY(i), light: color.getX(i), own: tone.getX(i) === 1 }));
};
const ski = vertices(PART.Ski);
ok(
  ski.every((v) => v.own || v.light === 0),
  "skis are black whatever colour their owner picked",
);
ok(
  ski.some((v) => v.own && v.light > 0.7),
  "a ski keeps its pale stripe",
);
const far = vertices(PART.LowFull);
const head = far.filter((v) => v.own && v.y > 1.2);
ok(head.some((v) => v.light === 0) && head.some((v) => v.light > 0.7), "a far head has a paper face and a black hat");
ok(
  Math.min(...head.filter((v) => v.light === 0).map((v) => v.y)) > Math.max(...head.filter((v) => v.light > 0).map((v) => v.y)),
  "the hat sits above the face",
);
ok(
  far.filter((v) => v.y < 0.9).every((v) => v.own && v.light === 0),
  "far legs are black",
);
ok(
  far.some((v) => !v.own && v.light === 1),
  "a far body still takes the jacket's colour",
);
const board = vertices(PART.Board);
ok(
  board.every((v) => v.own) && board.some((v) => v.light === 0) && board.some((v) => v.light > 0.7),
  "a board is black and paper whatever colour its owner picked",
);

const file = readFileSync("src/npc/body/character.bin");
new BodyMeshes(1, "test", parseBody(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)), { glow: { value: 0 }, time: { value: 0 } });
for (const [name, ink] of [
  ["people", inkCrowd],
  ["body", inkBody],
]) {
  const { vertexShader, fragmentShader } = ShaderLib.standard;
  const sh = { uniforms: {}, vertexShader, fragmentShader };
  drawn[name].onBeforeCompile(sh, null);
  const today = sh.fragmentShader;
  let error = "";
  try {
    ink(sh);
  } catch (e) {
    error = e.message;
  }
  ok(!error, `${name}: ${error}`);
  ok(sh.fragmentShader.length > today.length && /if \(styleL\.w > 0\.5\)/.test(sh.fragmentShader), `${name} are inked only while the ink pass draws`);
}

if (bad) process.exit(1);
console.log("manga people: ok");
