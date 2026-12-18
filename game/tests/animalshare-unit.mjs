import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { ForestLife } from "./src/npc/forestLife.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const noop = () => {};
globalThis.window = globalThis;
globalThis.document = { createElement: () => ({ style: {}, getContext: () => null }), addEventListener: noop, documentElement: { classList: { add: noop } } };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };

const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`).catch((e) => {
  console.log(`FAIL load: ${String(e).slice(0, 300)}`);
  process.exit(1);
});

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const world = { heightAt: () => 0, collide: () => false, features: [] };
const copies = (f) => {
  let n = 0;
  f.eachMirror(() => n++);
  return n;
};

const f = new m.ForestLife(world, 7);
f.lastCtx = { pyaw: 0, px: 0, pz: 0, dt: 0.016, cam: { x: 0, y: 0, z: 0 }, bodies: [] };
const adopted = [];
f.onAdopt = (key) => adopted.push(key);
f.mirror(1 * 256 + 3, "hare", 5, 0, 5, 0, 0, 0, 1, 0, true);
check(copies(f) === 1, "a copy is registered");
f.mirrorBodies[0].react.strike(0.01, 1, 0);
check(copies(f) === 0, "a hit takes the copy off the screen as a copy");
check(adopted.length === 1 && adopted[0] === 259, "the keeper's key is announced for the take");
const mine = f.animals.filter((a) => a.active);
check(mine.length === 1 && mine[0].kind === "hare" && mine[0].amb, "the hitter now has it as a live ambient animal");
check(mine[0].state !== "dead", "a weak hit leaves it alive");

const h = new m.ForestLife(world, 11);
h.onAdopt = () => {};
h.mirror(2 * 256 + 1, "hare", 3, 0, 3, 0, 0, 0, 1, 0, true);
h.mirrorBodies[0].react.strike(9, 1, 0);
const dead = h.animals.find((a) => a.active);
check(dead?.state === "dead" && !dead.amb, "a lethal hit on a copy gives a carcass");

const g = new m.ForestLife(world, 9);
g.onAdopt = () => {};
g.mirror(4 * 256 + 2, "hare", 3, 0, 3, 0, 0, 0, 1, 0, true);
check(g.mirrorBodies[0].react.launch(1, 0, 1) === true && copies(g) === 0, "a launched thing takes a copy over too");
const own = g.animals.find((a) => a.active);
g.spook(own.body);
check(!own.amb, "a spooked animal is no longer shared");

if (failures) {
  console.log(`animalshare-unit: ${failures} failed`);
  process.exit(1);
}
console.log("animalshare-unit: ok");
