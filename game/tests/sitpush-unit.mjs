// Node unit checks for shoving a seated player (src/npc/index.ts NpcSystem.pushPlayer, used by main.ts): a
// passer-by's body does not push somebody sitting on a bench, a traffic snowmobile's box still does (main.ts then
// ends the sit), and a standing player is pushed out of a body as before.
//   node tests/sitpush-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// Bundled in memory with esbuild like tests/keepclear-unit.mjs; the methods run on stand-in objects holding just
// what they read.
import { build } from "esbuild";

const ROOT = new URL("..", import.meta.url).pathname;

const ctx2d = () =>
  new Proxy(
    {},
    {
      get(t, k) {
        if (k in t) return t[k];
        if (k === "getImageData") return (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (k === "measureText") return (s) => ({ width: String(s).length * 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
        if (k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern") return () => ({ addColorStop() {} });
        return () => {};
      },
      set(t, k, v) {
        t[k] = v;
        return true;
      },
    },
  );
const noop = () => {};
globalThis.document = {
  createElement: (n) =>
    n === "canvas"
      ? { width: 1, height: 1, style: {}, getContext: ctx2d, toDataURL: () => "", addEventListener: noop }
      : { style: {}, appendChild: noop, addEventListener: noop },
  querySelector: () => null,
  body: { appendChild: noop },
  addEventListener: noop,
};
globalThis.window = globalThis;
globalThis.addEventListener = noop;
globalThis.removeEventListener = noop;
globalThis.requestAnimationFrame = () => 0;
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.screen = { width: 1920, height: 1080 };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.matchMedia = () => ({ matches: false });
globalThis.Image = class {};

// the world first, as main.ts imports it: the npc and render modules import each other in a loop that only
// settles in that order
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

/** an NpcSystem holding one walker's body and one traffic snowmobile (type 3), each optional */
const npcs = (body, sled) => {
  const traffic = { list: sled ? [{ active: true, type: 3, yaw: 0, ...sled }] : [], props: [] };
  return {
    enabled: true,
    ctx: { bodies: body ? [{ r: 0.3, yaw: 0, ...body }] : [] },
    police: { pushOut: () => false },
    vehicles: { pushOut: (p) => M.Vehicles.prototype.pushOut.call(traffic, p) },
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
  // a snowmobile creeping into the seat, its box over the sitter
  const r = push(npcs({ x: 0.3, z: 0 }, { x: 0.6, z: 0 }), false);
  ok(r.shoved && r.moved > 0.1, `a traffic snowmobile's box still moves a seated player (${r.moved.toFixed(2)} m)`);
}
{
  const r = push(npcs(null, { x: 5, z: 0 }), false);
  ok(!r.shoved && r.moved === 0, "a snowmobile clear of the sitter moves nothing");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
