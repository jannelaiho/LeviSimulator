import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/world/spruce.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const THREE = await import("three");
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const c = new THREE.Color();
const palette = { mix: (a, b, t) => a.clone().lerp(b, t), green: c, green2: c, under: c, snow: c, shade: c, clump: c };
const crown = (shape, mid) => {
  const tris = [];
  m.spruceCrown((a, b, d) => tris.push([a, b, d]), shape, palette, mid);
  return tris;
};

const full = crown(m.SPRUCE_LOW, false);
const lite = crown(m.SPRUCE_LOW_FAR, false);
check(lite.length < full.length * 0.5, `the clump-free crown is under half the full one (${lite.length} of ${full.length})`);
check(
  lite.every((t) => t.flat().every(Number.isFinite)),
  "every vertex is finite",
);
const key = (t) => t.flat().join(",");
const kept = new Set(full.map(key));
check(
  lite.every((t) => kept.has(key(t))),
  "the clump-free crown keeps the same boughs as the full one",
);
check(crown(m.SPRUCE_MID, true).length < 60, "the distant crown stays small");

process.exit(failures ? 1 : 0);
