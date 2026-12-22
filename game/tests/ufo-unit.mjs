import { build } from "./helpers/build.mjs";
import { anything, loadFeature, mountFeature } from "./helpers/featureCtx.mjs";

const out = await build({ entryPoints: ["src/ufo/rules.ts"], bundle: true, write: false, format: "esm", platform: "node" });
const R = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let fail = 0;
const ok = (c, m) => {
  if (!c) {
    fail++;
    console.log("FAIL", m);
  }
};

let nights = 0;
for (let day = 1; day <= 400; day++) {
  const a = R.ufoOfDay(day);
  const b = R.ufoOfDay(day);
  ok(JSON.stringify(a) === JSON.stringify(b), `day ${day} is deterministic`);
  if (!a) continue;
  nights++;
  const hour = ((a.start - (day - 1) * 1440) / 60) | 0;
  ok(hour >= 21 && hour <= 23, `day ${day} starts in the evening, got ${hour}`);
  const len = a.end - a.start;
  ok(len >= 150 && len <= 270, `day ${day} lasts 150-270 game minutes, got ${len}`);
  const d = Math.hypot(a.dx, a.dz);
  ok(d >= 450 && d <= 1100, `day ${day} hovers 450-1100 m away, got ${d}`);
  ok(R.ufoAt(a.start)?.day === day, `day ${day} is on at its start`);
  ok(R.ufoAt(a.end - 1)?.day === day, `day ${day} is still on just before its end`);
  ok(R.ufoAt(a.start - 1)?.day !== day, `day ${day} is off before its start`);
  ok(R.ufoAt(a.end)?.day !== day, `day ${day} is off at its end`);
}
ok(R.ufoOfDay(1) === null, "no UFO on the arrival day");
ok(nights > 80 && nights < 160, `about 30% of nights, got ${nights}/400`);

ok(R.canFrame(1000, 0.9), "a craft at its farthest hover point, well in view, can be photographed");
ok(!R.canFrame(1000, 0.5), "a craft far off to the side cannot");
ok(!R.canFrame(2500, 1), "a craft out of range cannot");

ok(!R.canFrame(1200, 1, 1100), "a craft fogged out cannot be photographed");
ok(R.canFrame(800, 1, 1100), "a craft inside the fog can");

const o = [0, 0];
R.ufoDrift(0, o);
ok(o[0] === 0 && o[1] === 0, "drift starts at the hover point");
for (let t = 0; t < 600; t += 3) {
  R.ufoDrift(t, o);
  ok(Math.abs(o[0]) <= 70 && Math.abs(o[1]) <= 35, "drift stays within its figure of eight");
}

const { M: F, storage } = await loadFeature(
  `export { default as ufo } from "../places/levi/content/ufo.feature.ts"; export { openTrip } from "./src/events/done.ts";`,
);
const WORLD_DAY = 624_300;
let day = WORLD_DAY;
while (!R.ufoOfDay(day)) day++;
const night = R.ufoOfDay(day);
const watch = (tripDay, { online = true, camera } = {}) => {
  const state = { time: (tripDay - 1) * 1440 + ((night.start + 30) % 1440), player: { x: 0, z: 0, mode: "walk" } };
  const handles = {
    net: { client: { isOnline: online } },
    worldClock: { dayShift: day - tripDay },
    events: { holdSurprises: () => false },
  };
  const game = mountFeature(F.ufo, state, {
    own: { world: anything({ heightAt: () => 0 }), ...(camera && { camera }), scene: anything({ fog: null }) },
    handles,
  });
  game.run(0.2);
  return { ...game, state };
};
const early = watch(3).handle;
const late = watch(9).handle;
const at = (u) => [u.zones[0]?.x, u.zones[0]?.z].join();
ok(early.active && late.active && at(early) === at(late), "two friends on different trip days see the same craft at the same place");

const trip = {};
F.openTrip(trip);
const camera = { position: { x: 0, y: 0, z: 0 }, getWorldDirection: (v) => v.set(VIEW[0], VIEW[1], VIEW[2]) };
const VIEW = [0, 0, 0];
const snap = watch(3, { camera });
const craft = snap.handle.rig.root.position;
camera.position.x = craft.x + 200;
camera.position.z = craft.z;
VIEW[0] = -200;
VIEW[1] = craft.y;
const len = Math.hypot(VIEW[0], VIEW[1]);
VIEW[0] /= len;
VIEW[1] /= len;
ok(snap.handle.canPhoto(), "a craft in view can be photographed");
snap.handle.markPhotographed();
snap.run(0.2);
ok(!snap.handle.canPhoto(), "the same craft is paid for once");
ok(storage.getItem("levi.ufo.photographed") === `${day}:ufo`, "a photo online is remembered on this device");
let own = 2;
while (!R.ufoOfDay(own)) own++;
const alone = R.ufoOfDay(own);
const offline = mountFeature(F.ufo, { time: alone.start + 30, player: { x: 0, z: 0 } }, { handles: { net: { client: { isOnline: false } } } });
offline.run(0.2);
offline.handle.markPhotographed();
ok(Object.values(trip.claims ?? {}).includes(`${own}:ufo`), "a photo offline is remembered in the trip, so a new trip can take its own");

if (fail) process.exit(1);
console.log("ufo-unit ok");
