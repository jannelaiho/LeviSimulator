import { createHash } from "node:crypto";
import path from "node:path";
import { readFileSync } from "node:fs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

installBrowserStubs();
const game = path.resolve(import.meta.dirname, "..");
const out = await build({
  stdin: {
    contents: `
export { buildInterior, roomSample } from "./src/interiors/build.ts";
export { makeLayout } from "./src/interiors/layout.ts";
`,
    resolveDir: game,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { buildInterior, roomSample, makeLayout } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
let bad = 0;
const ok = (cond, msg) => {
  if (!cond) bad++;
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
};

/** What three makes a shader of its own for: the material, code added to it, and whether the painted colours can be see-through. */
function shaderOf({ geometry }, m) {
  const own = createHash("sha1").update(m.customProgramCacheKey()).digest("hex").slice(0, 6);
  const painted = m.vertexColors && `painted in ${geometry.getAttribute("color").itemSize}`;
  return [m.type, `code ${own}`, painted, m.map && "picture", m.transparent && "see-through", `side ${m.side}`].filter(Boolean).join(", ");
}
function inside(root) {
  const shaders = new Set();
  const lights = {};
  root.traverse((o) => {
    if (o.isLight) lights[o.type] = (lights[o.type] ?? 0) + 1;
    for (const m of [o.material ?? []].flat()) shaders.add(shaderOf(o, m));
  });
  return { shaders, lights: JSON.stringify(lights) };
}

const { venues } = JSON.parse(readFileSync(path.join(game, "public/world/features.json"), "utf8"));
const rooms = venues.map(({ id, kind, name }) => inside(buildInterior(makeLayout({ id, kind, name, area: 0 })).root));
const sample = inside(roomSample());

ok(rooms.length > 40, `${rooms.length} rooms were built`);
ok(
  rooms.every((r) => r.lights === sample.lights),
  `the sample has the lights of every room (${sample.lights}): their number is part of each shader`,
);
const seen = new Map();
for (const r of rooms) for (const s of r.shaders) seen.set(s, (seen.get(s) ?? 0) + 1);
const many = rooms.length / 3;
for (const [shader, n] of seen) if (n >= many) ok(sample.shaders.has(shader), `the sample has what ${n} of ${rooms.length} rooms use: ${shader}`);
for (const s of sample.shaders) ok(seen.get(s) >= many, `many rooms use what the sample has: ${s}`);
process.exit(bad ? 1 : 0);
