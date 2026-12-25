import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { readVillage } from "./helpers/village.mjs";

installBrowserStubs();
installStorageStub();
const out = await build({
  stdin: {
    contents: `
      import "./src/render/flagSim.ts";
      export { AIR_LIP_T, AirRider } from "./src/events/airRider.ts";
      export { bannerHalf } from "./src/events/banner.ts";
      export { airStand } from "./src/events/bannerStand.ts";
    `,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const { places, world } = await readVillage();
const { kicker } = places;
const ground = (x, z) => world.heightAt(x, z);
const rider = new M.AirRider(kicker, ground);
const down = M.AIR_LIP_T + rider.flight;

const RIDE = 40;
const STEP = 1 / 120;
const TOP_SPEED = 14;
const ride = (spin) => Array.from({ length: RIDE / STEP }, (_, i) => ({ t: i * STEP, ...rider.at(i * STEP, spin, {}) }));
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)));
const pairs = (all) => all.slice(1).map((b, i) => [all[i], b]);
const most = (all, of) => Math.max(...pairs(all).map(([a, b]) => of(a, b)));

const straight = ride(0);
const step = most(straight, (a, b) => Math.hypot(b.x - a.x, b.z - a.z));
ok(step < TOP_SPEED * STEP * 1.1, `a rider never jumps sideways (${step.toFixed(3)} m at most in a frame)`);
const drop = most(
  straight.filter((p) => p.t > M.AIR_LIP_T),
  (a, b) => Math.abs(b.y - a.y),
);
ok(drop < 0.25, `nor up or down from the lip on (${drop.toFixed(3)} m)`);
const swing = most(straight, turn);
ok(swing < 0.01, `nor turns at once (${((swing * 180) / Math.PI).toFixed(2)} degrees)`);
const spun = most(ride(4), turn);
ok(spun < 0.05, `also after a spin (${((spun * 180) / Math.PI).toFixed(2)} degrees)`);

const backwards = pairs(straight).filter(([a, b]) => (b.x - a.x) * -Math.sin(b.yaw) + (b.z - a.z) * -Math.cos(b.yaw) < -1e-9);
ok(backwards.length === 0, "a rider never slides backwards");
const end = straight.at(-1);
const off = Math.min(
  ...Array.from({ length: 800 }, (_, i) => {
    const [x, z] = kicker.path.at(kicker.s + i / 8);
    return Math.hypot(x - end.x, z - end.z);
  }),
);
ok(end.speed === 0 && off < 0.2, `and halts on the line of the piste (${off.toFixed(2)} m off)`);
ok(
  straight.every((p) => p.t < down || (world.pisteAt(p.x, p.z) && !world.collide({ x: p.x, y: p.y, z: p.z }, 0.5))),
  "after a run-out over open piste",
);

const { x, z, dx, dz } = M.airStand(kicker);
const passing = pairs(straight).find(([, b]) => (b.x - x) * dx + (b.z - z) * dz >= 0)[1];
const spare = M.bannerHalf("air") - 0.57 - Math.abs((passing.z - z) * dx - (passing.x - x) * dz);
ok(spare > 0.3 && passing.t >= down, `riders have landed when they pass between the banner's posts (${spare.toFixed(2)} m to spare)`);

process.exit(bad ? 1 : 0);
