import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { readVillage } from "./helpers/village.mjs";

installBrowserStubs();
installStorageStub();
const out = await build({
  stdin: {
    contents: `
      import "./src/render/flagSim.ts";
      export { AIR_EVERY, AIR_LIP_T, AirRider } from "./src/events/airRider.ts";
      export { turnAt } from "./src/events/turns.ts";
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

const RIDE = M.AIR_EVERY;
const STEP = 1 / 120;
const TOP_SPEED = 14;
/** Game minutes that the shared clock moves on in a real second. */
const CLOCK_RATE = 0.5;
const START = 930;
const ride = (spin) =>
  Array.from({ length: RIDE / STEP }, (_, i) => {
    const t = i * STEP;
    return { t, ...rider.at(M.turnAt(START + t * CLOCK_RATE, START, M.AIR_EVERY, {}).t, spin, {}) };
  });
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
ok(swing < 0.05, `nor turns at once (${((swing * 180) / Math.PI).toFixed(2)} degrees)`);
const spun = most(ride(4), turn);
ok(spun < 0.05, `also after a spin (${((spun * 180) / Math.PI).toFixed(2)} degrees)`);

const backwards = pairs(straight.filter((p) => p.act === "ski")).filter(([a, b]) => (b.x - a.x) * -Math.sin(b.yaw) + (b.z - a.z) * -Math.cos(b.yaw) < -1e-9);
ok(backwards.length === 0, "a rider never slides backwards");
const end = straight.find((p) => p.act === "cheer");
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

const flown = straight.filter((p) => p.t > M.AIR_LIP_T && p.t < down);
const [first, last] = [flown[0], flown.at(-1)];
const pull = (2 * (first.y - last.y + ((flown[1].y - first.y) / STEP) * (last.t - first.t))) / (last.t - first.t) ** 2;
ok(Math.abs(pull - 9.8) < 0.3, `a rider falls as fast as a player does (${pull.toFixed(1)} m/s²)`);
const aside = straight.at(-1);
const near = Math.min(...straight.filter((p) => p.act === "ski").map((p) => Math.hypot(p.x - aside.x, p.z - aside.z)));
ok(near > 3 && aside.act === "cheer", `and stands out of the next one's way when that one starts (${near.toFixed(1)} m)`);

const { x, z, dx, dz } = M.airStand(kicker);
const passing = pairs(straight).find(([, b]) => (b.x - x) * dx + (b.z - z) * dz >= 0)[1];
const spare = M.bannerHalf("air") - 0.57 - Math.abs((passing.z - z) * dx - (passing.x - x) * dz);
ok(spare > 0.3 && passing.t >= down, `riders have landed when they pass between the banner's posts (${spare.toFixed(2)} m to spare)`);

const CONTEST_MIN = 90;
ok(M.turnAt(START + CONTEST_MIN - 0.01, START, M.AIR_EVERY, {}).n === 4, "all five riders have their turn in the contest, and nobody a second one");

process.exit(bad ? 1 : 0);
