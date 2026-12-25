import { bodiesNear } from "./helpers/bodiesNear.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `
import "./src/world/index.ts";
export { NpcSystem } from "./src/npc/index.ts";
export { Vehicles } from "./src/npc/vehicles.ts";
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const npcs = (body, sled) => {
  const traffic = { list: sled ? [{ active: true, type: 3, yaw: 0, ...sled }] : [], groomers: [], props: [] };
  const bodies = body ? [{ r: 0.3, yaw: 0, ...body }] : [];
  return {
    enabled: true,
    ctx: { bodies },
    close: [],
    bodiesNear: bodiesNear(bodies),
    police: { pushOut: () => false },
    vehicles: { pushOut: (p) => M.Vehicles.prototype.pushOut.call(traffic, p), carFoot: () => null },
  };
};
const push = (sys, bodies) => {
  const p = { x: 0, z: 0, mode: "walk", vx: 0, vz: 0 };
  const shoved = M.NpcSystem.prototype.pushPlayer.call(sys, p, 1 / 30, undefined, bodies);
  return { shoved, moved: Math.hypot(p.x, p.z) };
};

{
  const r = push(npcs({ x: 0.3, z: 0 }), true);
  ok(r.shoved && r.moved > 0.005, `a standing player is eased out of a walker's body (${r.moved.toFixed(3)} m)`);
}
{
  const r = push(npcs({ x: 0.3, z: 0 }), false);
  ok(!r.shoved && r.moved === 0, "a seated player is not shoved by a walker pressed against them");
}
{
  const r = push(npcs({ x: 0.3, z: 0 }, { x: 0.6, z: 0 }), false);
  ok(r.shoved && r.moved > 0.1, `a traffic snowmobile's box still moves a seated player (${r.moved.toFixed(2)} m)`);
}
{
  const r = push(npcs(null, { x: 5, z: 0 }), false);
  ok(!r.shoved && r.moved === 0, "a snowmobile clear of the sitter moves nothing");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
