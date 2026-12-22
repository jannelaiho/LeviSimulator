import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld, ROOT } from "./helpers/world.mjs";

installBrowserStubs();
const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
const W = await bundleWorld();
const out = await build({
  stdin: {
    contents: `
export * from "./src/reindeerbolt/sim.ts";
export { BOLT_FROM, BOLT_TO, boltSpot, FieldFrame, RACE_HOUR } from "./src/reindeerbolt/field.ts";
export { BoltGlue, HANDLER, POST } from "./src/reindeerbolt/reindeerbolt.feature.ts";
export { dayPlan } from "./src/events/schedule.ts";
export { livePos, RACE_BETS, RACE_END, Rules } from "./src/events/rules.ts";
export { doneEncounters } from "./src/events/done.ts";
export { realSecs } from "./src/huskyrun/sim.ts";
export { Vector3 } from "three";
`,
    resolveDir: ROOT,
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
const { HOME, GROUND } = M;
const DT = 1 / 30;
const WINDOW = M.realSecs(M.BOLT_TO - M.BOLT_FROM);
const homeOf = (o) => Math.hypot(o.s - HOME.s, o.l - HOME.l);

const { world, places: P } = buildWorld(W);
const f = new M.FieldFrame(P.field);
const back = [f.s(f.x(37, 24), f.z(37, 24)), f.l(f.x(37, 24), f.z(37, 24))];
ok(Math.abs(back[0] - 37) < 1e-6 && Math.abs(back[1] - 24) < 1e-6, "field coordinates turn into world ones and back");
const step = [f.x(1, 0) - f.x(0, 0), f.z(1, 0) - f.z(0, 0)];
ok(Math.abs(-Math.sin(f.yaw(0)) - step[0]) < 1e-6 && Math.abs(-Math.cos(f.yaw(0)) - step[1]) < 1e-6, "heading 0 faces up the course");
const side = [f.x(0, 1) - f.x(0, 0), f.z(0, 1) - f.z(0, 0)];
ok(Math.abs(-Math.sin(f.yaw(Math.PI / 2)) - side[0]) < 1e-6 && Math.abs(-Math.cos(f.yaw(Math.PI / 2)) - side[1]) < 1e-6, "a quarter turn faces across it");
ok(GROUND.l0 > 15 && f.l(P.field.stand[0], P.field.stand[1]) > 0, "the deer's ground is on the betting stand's side, outside the crowd");
let blocked = 0;
for (let s = GROUND.s0; s <= GROUND.s1; s += 2)
  for (let l = GROUND.l0; l <= GROUND.l1; l += 2) {
    const x = f.x(s, l),
      z = f.z(s, l);
    if (world.collide(new M.Vector3(x, world.heightAt(x, z), z), 0.8) || world.isOnRoad(x, z) || world.pisteAt(x, z)) blocked++;
  }
ok(blocked < 12, `the ground it runs on is clear of roads, pistes and nearly all obstacles (${blocked} spots)`);

let races = 0,
  bolts = 0,
  stray = 0,
  timed = true;
for (let day = 1; day <= 200; day++) {
  const plan = M.dayPlan(day, P);
  const race = plan.find((h) => h.kind === "reindeer");
  const mine = plan.filter((h) => h.kind === "bolt");
  if (race) races++;
  bolts += mine.length;
  if (mine.length && !race) stray++;
  for (const h of mine)
    if (Math.abs(h.start - race.start - M.BOLT_FROM) > 1e-6 || Math.abs(h.end - race.start - M.BOLT_TO) > 1e-6 || h.announce >= 0) timed = false;
}
ok(stray === 0 && bolts > races * 0.35 && bolts < races * 0.65, `about half of the races have a bolt, and only races (${bolts} of ${races})`);
ok(timed && M.BOLT_FROM < M.RACE_BETS && M.BOLT_TO === M.RACE_END, "it starts unannounced while bets are open and ends with the race result");

const b = M.newBolter();
let inside = true,
  cameHome = false,
  farthest = 0;
for (let t = 0; t < WINDOW; t += DT) {
  if (M.stepBolter(b, DT, null, 0)) cameHome = true;
  farthest = Math.max(farthest, homeOf(b));
  if (b.s < GROUND.s0 || b.s > GROUND.s1 || b.l < GROUND.l0 || b.l > GROUND.l1) inside = false;
}
ok(!cameHome && farthest > 45, `left alone it runs well off and is not caught (${farthest.toFixed(0)} m)`);
ok(inside, "it stays on its ground");
const a1 = M.newBolter(),
  a2 = M.newBolter();
M.runAlone(a1, 30);
M.runAlone(a2, 30);
ok(a1.s === a2.s && a1.l === a2.l && homeOf(a1) > 20, "whoever turns up halfway finds it in the same place");

/** A person who starts at the betting stand. `aim` says where to go; `speed` how fast. */
const chase = (plan, limit = WINDOW) => {
  const d = M.newBolter();
  const me = { s: -6, l: 16, loud: false };
  let last = -1,
    closing = 0;
  for (let t = 0; t < limit; t += DT) {
    const { s, l, v } = plan(d, me, t);
    const dist = Math.hypot(s - me.s, l - me.l);
    const go = Math.min(dist, v * DT);
    if (dist > 1e-6) {
      me.s += ((s - me.s) / dist) * go;
      me.l += ((l - me.l) / dist) * go;
    }
    const near = Math.hypot(d.s - me.s, d.l - me.l);
    if (last >= 0) closing += ((last - near) / DT - closing) * Math.min(1, DT * 5);
    last = near;
    if (M.stepBolter(d, DT, me, closing)) return { t, panics: d.panics };
  }
  return null;
};
const herd = (d, me) => {
  const away = homeOf(d) || 1;
  const bs = d.s + ((d.s - HOME.s) / away) * 9,
    bl = d.l + ((d.l - HOME.l) / away) * 9;
  const between = homeOf(me) < away;
  const wide = between ? (me.l > d.l ? 16 : -16) : 0;
  const near = Math.hypot(d.s - me.s, d.l - me.l);
  return { s: bs, l: bl + wide, v: near < 7 ? 2 : near < 14 ? 3.8 : 4.6 };
};
const calm = chase(herd);
ok(!!calm, `walking round behind it and driving it home works in time${calm ? ` (${calm.t.toFixed(0)} s of ${WINDOW}, ${calm.panics} scares)` : ""}`);
const rush = chase((d) => ({ s: d.s, l: d.l, v: 4.6 }));
ok(!rush, `running straight at it does not work${rush ? ` (${rush.t.toFixed(0)} s)` : ""}`);
ok(!chase((_d, me) => ({ s: me.s, l: me.l, v: 0 })), "standing at the betting stand does not work");
ok(!chase(() => ({ ...HOME, v: 4.6 })), "waiting beside the handler does not work");

const scared = (loud, gap) => {
  const d = M.newBolter();
  d.s = 60;
  d.l = 34;
  d.age = 30;
  M.stepBolter(d, DT, { s: 60 + gap, l: 34, loud }, 0);
  return d.mood;
};
ok(scared(false, 12) === "driven" && scared(false, 4) === "panic" && scared(false, 14) === "loose", "it moves off from 13 m and panics at 5 m");
ok(scared(true, 15) === "panic", "an engine scares it from further away");

ok(M.catchPay(WINDOW, WINDOW, 0) === M.PAY_MAX && M.catchPay(0, WINDOW, 9) === M.PAY_MIN, "the pay runs from its lowest to its highest");
ok(M.catchPay(40, WINDOW, 0) > M.catchPay(10, WINDOW, 0) && M.catchPay(40, WINDOW, 0) > M.catchPay(40, WINDOW, 2), "sooner and calmer pays more");

const h = { id: "9:bolt", kind: "bolt", x: 1, z: 2, start: 1000, end: 1037 };
const g = new M.BoltGlue();
ok(
  g.pick([h], 930) === null && g.pick([h], 950) === h && g.pick([h], 1054) === h && g.pick([h], 1056) === null,
  "the pair is there from the set-up until the race packs up",
);
g.update(h, 990, DT, null);
ok(g.stage === "tied", "it stands with its handler before the bolt");
g.update(h, 1000.1, DT, null);
ok(g.stage === "loose", "then it is off");
for (let now = 1000.1; now < 1037; now += DT / 2) g.update(h, now, DT, null);
for (let now = 1037; now < 1055; now += DT / 2) if (g.update(h, now, DT, null)) bad++;
ok(g.stage === "held" && !M.doneEncounters.has(h.id), "nobody caught it: it goes home by itself, unpaid");

const late = new M.BoltGlue();
late.update(h, 1010, 0, null);
ok(late.stage === "loose" && homeOf(late.deer) > 20, "arriving in the middle finds it already out on the field");
late.deer.s = HOME.s + 5;
late.deer.l = HOME.l + 2;
let paid = 0;
for (let now = 1010; now < 1030; now += DT / 2) paid += late.update(h, now, DT, null);
ok(paid >= M.PAY_MIN && paid <= M.PAY_MAX && late.stage === "held", `it is paid once when it comes in (€${paid})`);
ok(M.doneEncounters.has(h.id), "its beacon goes once it is caught");
const again = new M.BoltGlue();
again.update(h, 1012, DT, null);
ok(again.stage === "held", "after a reload it is still caught");
const early = new M.BoltGlue();
early.update(h, 990, DT, null);
early.update(h, 1000.1, DT, null);
ok(early.stage === "held", "once caught it does not bolt again when the same day comes round");
let closest = Infinity,
  settled = true;
for (const [i, across] of [-2, -1.2, -0.4, 0.2, 1, 2].entries()) {
  const past = new M.BoltGlue();
  const q = { ...h, id: `${20 + i}:bolt` };
  past.update(q, 1010, 0, null);
  past.deer.l = HOME.l + across;
  past.deer.s = HOME.s - Math.sqrt(3.5 ** 2 - across ** 2);
  for (let now = 1010; now < 1022; now += DT / 2) {
    past.update(q, now, DT, null);
    for (const o of [M.HANDLER, M.POST]) closest = Math.min(closest, Math.hypot(past.deer.s - o.s, past.deer.l - o.l));
  }
  if (homeOf(past.deer) > 0.3) settled = false;
}
ok(closest > 0.7 && settled, `caught behind the handler, it walks round them and the post to its place (${closest.toFixed(1)} m clear)`);

M.boltSpot.start = 5;
M.boltSpot.x = 50;
M.boltSpot.z = 60;
const spot = (start) =>
  M.livePos(P, { ...h, start }, 0)
    .slice(0, 2)
    .join();
ok(spot(5) === "50,60" && spot(6) === "1,2", "the beacon follows the live deer, on its own day only");

process.exit(bad ? 1 : 0);
