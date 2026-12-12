// Pins the shared string hash and seeded generators (src/seeded.ts, npc/rng.ts): saved and shared content is seeded
// from them, so their outputs must stay bit-identical.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export { hashStr, rng } from "./src/seeded.ts";`,
      `export { Rng } from "./src/npc/rng.ts";`,
      `export { Rand, hashStr as kitHash } from "./src/interiors/layoutKit.ts";`,
      `export { hashStr as looksHash } from "./src/world/looks.ts";`,
      `export { hashStr as songsHash, rng as songsRng } from "./src/audio/songs.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const m = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let fails = 0;
const eq = (name, a, b) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    console.log(`FAIL ${name}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
    fails++;
  }
};
const STRS = ["", "a", "Keskuskuja", "hotel:bar"];
const HASH = [
  [2166136261, 2166136261, 2166136258, 2166135893],
  [3826002220, 3826002220, 3809224601, 1946805724],
  [2238494434, 2238494434, 1149374901, 2333019954],
  [1772881274, 1772881274, 1992193067, 4238290570],
];
STRS.forEach((s, i) => {
  eq(`hashStr ${s}`, [m.hashStr(s), m.hashStr(s, 0), m.hashStr(s, 7), m.hashStr(s, 131 * 3 + 7)], HASH[i]);
  eq(`copies ${s}`, [m.kitHash(s), m.looksHash(s), m.songsHash(s)], [HASH[i][0], HASH[i][0], HASH[i][0]]);
});
const seq = (f) => Array.from({ length: 4 }, () => f());
const SEQ = {
  0: [0.6270739405881613, 0.002735721180215478, 0.5274470399599522, 0.9810509674716741],
  12345: [0.9797282677609473, 0.3067522644996643, 0.484205421525985, 0.817934412509203],
  4294967295: [0.8964226141106337, 0.189478256739676, 0.7156526781618595, 0.9440599093213677],
};
for (const [seed, want] of Object.entries(SEQ)) {
  const s = Number(seed);
  eq(`rng ${seed}`, seq(m.rng(s)), want);
  eq(`songs rng ${seed}`, seq(m.songsRng(s)), want);
  const g = new m.Rng(s);
  eq(
    `Rng ${seed}`,
    seq(() => g.next()),
    want,
  );
  const r = new m.Rand(s);
  eq(
    `Rand ${seed}`,
    seq(() => r.next()),
    want,
  );
}
eq("seed 1 equals seed 0", seq(m.rng(1)), SEQ[0]);
if (fails) process.exit(1);
console.log("seeded unit: ok");
