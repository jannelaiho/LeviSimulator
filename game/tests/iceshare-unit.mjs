import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export { IceShare } from "./src/player/iceShare.ts";
export { ICEHOLE_QID, validIceHole } from "./src/player/iceShareProto.ts";
export { validQuest } from "./src/net/protocol.ts";
export { iceOf, stepIce, tickIce } from "./src/sim/ice.ts";
export { applyDriveCommand, driveOf, makeVehicle } from "./src/sim/vehicle.ts";
export { TIME_SCALE } from "./src/sim/timeScale.ts";
export { newState } from "./src/sim/state.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const lake = {
  inlets: [],
  area: 360000,
  kind: "lake",
  id: "l",
  name: "Testijärvi",
  level: 5,
  outline: [
    [-300, -300],
    [300, -300],
    [300, 300],
    [-300, 300],
  ],
};
const w = {
  heightAt: () => 5,
  normalAt: (_x, _z, n) => Object.assign(n, { x: 0, y: 1, z: 0 }),
  collide: () => false,
  isOnRoad: () => false,
  pisteAt: () => null,
  venueNear: () => null,
  features: { spawns: [], lakes: [lake], streams: [], roads: [], buildings: [], pistes: [], lifts: [], venues: [] },
};
const idle = { forward: 0, right: 0, strafe: 0 };

let now = 1_000_000;
let sent = 0;
const refused = [];
const room = [];
const enter = (id, x = 0) => {
  const s = g.newState();
  Object.assign(s.player, { x, z: 0, mode: "walk" });
  s.player.grounded = true;
  g.driveOf(s).seeded = true;
  const p = { id, s };
  p.share = new g.IceShare(
    (op, data) => {
      sent++;
      const q = g.validQuest(op, g.ICEHOLE_QID, JSON.parse(JSON.stringify(data)));
      if (!q || !g.validIceHole(q.op, q.data)) refused.push([op, data]);
      else for (const o of room) if (o !== p) o.share.receive(o.s, w.features, id, q.op, q.data, now);
      return true;
    },
    (from, hx, hz) => {
      const o = room.find((q) => q.id === from);
      return !!o && Math.hypot(o.s.player.x - hx, o.s.player.z - hz) <= 60;
    },
    () => id / 10,
  );
  room.push(p);
  p.share.welcome(s, false, now);
  return p;
};
const leave = (p) => room.splice(room.indexOf(p), 1);
const run = (seconds) => {
  for (let t = 0; t < seconds; t += 0.4) {
    now += 400;
    for (const p of room) {
      p.s.time += 0.4 * g.TIME_SCALE;
      g.stepIce(p.s, idle, w, 0);
      p.share.tick(p.s, now);
    }
  }
};
const breakIn = (p, x, kind) => {
  Object.assign(p.s.player, { x, z: 0, mode: "walk" });
  if (kind) {
    const v = g.makeVehicle(p.s, kind, x, 0, 1, "#334455", w);
    g.applyDriveCommand(p.s, { a: "enterOwn", id: v.id }, w);
    Object.assign(v, { x, z: 0 });
  }
  Object.assign(g.iceOf(p.s), { swim: null, stress: 5, grace: 0 });
  g.tickIce(p.s, idle, w, 0.01);
};
const holes = (p) => p.s.ice?.holes ?? [];
const wrecks = (p) => p.s.ice?.wrecks ?? [];

const a = enter(1);
const b = enter(2, 10);
run(70);
breakIn(a, 20, "car");
ok(holes(a).length === 1 && wrecks(a).length === 1 && !!a.s.ice.swim, "a car goes through the ice");
run(2);
const [h] = holes(b);
ok(
  holes(b).length === 1 && Math.hypot(h.x - holes(a)[0].x, h.z - holes(a)[0].z) < 0.02 && h.r === holes(a)[0].r && h.level === 5,
  "the friend has the same hole",
);
const wreck = wrecks(b)[0];
ok(wreck?.kind === "car" && wreck.color === "#334455" && Math.abs(wreck.yaw - wrecks(a)[0].yaw) < 0.02, "with the same car in it");
ok(b.s.time - wreck.t0 < 3 * g.TIME_SCALE, "which is still sinking");
const quiet = sent;
run(20);
ok(sent === quiet, "and nothing more is sent");

Object.assign(b.s.player, { x: h.x, z: h.z });
g.iceOf(b.s).grace = 0;
g.tickIce(b.s, idle, w, 0.01);
ok(b.s.ice.swim?.holeId === h.id && holes(b).length === 1, "the friend can fall into it");
h.r += 0.3;
run(2);
ok(Math.abs(holes(a)[0].r - h.r) < 0.011 && holes(a).length === 1, "an edge the friend breaks off is broken for both");
b.s.ice.swim = null;

const c = enter(3, 250);
run(8);
ok(holes(c).length === 1 && wrecks(c).length === 1, "a player who comes later has both");
ok(Math.abs(c.s.time - holes(c)[0].t0 - (a.s.time - holes(a)[0].t0)) < 1, "as old as they are");
leave(a);
const d = enter(4, 250);
run(8);
ok(holes(d).length === 1 && holes(b).length === 1, "also after the one who made it has left");

run(70);
breakIn(b, 40);
run(2);
ok(holes(c).length === 2 && holes(c)[1].kind === "player", "a hole somebody fell through on foot is shared too");
g.iceOf(b.s).swim = null;
const real = (p) => holes(p).filter((h) => h.kind !== "lead");
const trail = (p) => holes(p).filter((h) => h.kind === "lead");
const skim = (p, x, z) => p.s.ice.holes.push({ id: p.s.ice.nextId++, x, z, r: 1.4, t0: p.s.time, level: 5, kind: "lead" });
const lined = (p, q) => trail(p).length === trail(q).length && trail(p).every((h) => trail(q).some((o) => Math.hypot(h.x - o.x, h.z - o.z) < 0.5));
sent = 0;
b.s.ice.skim = { t: 0, dist: 0, lastX: 0, lastZ: 0, lead: 0 };
for (let i = 0; i < 22; i++) {
  const z = 60 + i * 2.25;
  Object.assign(b.s.player, { x: 70 + i * 0.3 + i * i * 0.01, z });
  skim(b, b.s.player.x, z);
  if (i % 2) run(0.4);
}
ok(sent === 2 && trail(c).length === 16, `the trail of a skier who skims over the water is told as it grows (${sent} messages)`);
b.s.ice.skim = null;
run(2);
ok(sent === 3 && trail(c).length === 22 && lined(b, c) && trail(c).every((h) => h.r === 1.4 && h.level === 5), `a 50 m skim takes three messages (${sent})`);
const age = (p) => p.s.time - trail(p)[0].t0;
ok(Math.abs(age(b) - age(c)) < 2 * g.TIME_SCALE, "and is as old for both");
Object.assign(b.s.player, { x: 90, z: 60 });
skim(b, 90, 60);
skim(b, 90, 62.3);
skim(b, 110, 60);
skim(b, 110, 62.3);
sent = 0;
run(2);
ok(sent === 2 && lined(b, c) && !trail(c).some((h) => h.x > 92 && h.x < 108), "two skims are told apart, with the ice between them whole");
const [shared] = trail(b);
Object.assign(b.s.player, { x: shared.x, z: shared.z });
g.iceOf(b.s).grace = 0;
g.tickIce(b.s, idle, w, 0.01);
run(2);
ok(
  b.s.ice.swim?.holeId === shared.id && holes(c).some((h) => h.kind !== "lead" && Math.hypot(h.x - shared.x, h.z - shared.z) < 0.02),
  "a patch of a told trail that somebody falls into is a hole for all",
);
b.s.ice.swim = null;
const whole = trail(b).length;
const e = enter(5, 250);
run(8);
ok(trail(e).length === whole && trail(c).length === whole, "who comes later sees it too, and nobody twice");
leave(e);
const lied = [0, 8, -10000, 0, -10000, 700, -10000, 1400];
c.share.receive(c.s, w.features, 4, "prog", lied, now);
ok(trail(c).length === whole, "a trail somebody claims from far away is not believed");
run(180);
ok(!trail(b).length && !trail(c).length, "it freezes over after three minutes for both");
Object.assign(b.s.player, { x: 70, z: 0 });
skim(b, 70, 0);
breakIn(b, 70, "car");
run(2);
ok(real(c).length === 4 && real(c)[3].r === real(b)[3].r && wrecks(c).length === 2, "a patch somebody falls into is a hole for all, with the car");

d.share.receive(d.s, w.features, 3, "open", [-10000, 0, 300, 0, 1], now);
d.share.receive(d.s, w.features, 3, "mark", [-10000, 0, 0, 0, "car:334455"], now);
ok(real(d).length === 4 && wrecks(d).length === 2, "a hole somebody claims from far away is not believed");
d.share.receive(d.s, w.features, 3, "open", [25000, 40000, 300, 0, 1], now);
ok(real(d).length === 4, "nor one on dry land");
sent = 0;
for (let i = 0; i < 100; i++) {
  d.share.receive(d.s, w.features, 9, "join", [], now);
  run(0.4);
}
ok(sent < 40, `somebody who keeps asking does not keep the others answering (${sent} messages)`);
const before = holes(d).length;
Object.assign(room.find((p) => p.id === 3).s.player, { x: 0, z: 0 });
for (let i = 0; i < 100; i++) d.share.receive(d.s, w.features, 3, "open", [i * 10, i * 10, 300, 0, 1], now + i * 300);
ok(holes(d).length - before <= 20, `one player cannot break up the whole lake (${holes(d).length - before} holes)`);
Object.assign(d.s.player, { x: 0.05, z: 0.05 });
g.iceOf(d.s).grace = 0;
g.tickIce(d.s, idle, w, 0.01);
const swum = d.s.ice.swim.holeId;
d.share.welcome(d.s, false, now);
ok(holes(d).length === 1 && holes(d)[0].id === swum, "the hole I swim in stays when I come back as another player");
d.s.ice.swim = null;
run(620);
ok(
  room.every((p) => holes(p).length === 0),
  "the holes freeze over for all",
);
b.share.welcome(b.s, true, now);
run(10);
ok(room.every((p) => holes(p).length === 0) && !refused.length, "and stay so");
run(70);
Object.assign(b.s.player, { x: 0, z: 0 });
const flood = (from, z, x) => c.share.receive(c.s, w.features, from, "prog", [0, 8, x * 100, z * 100, x * 100, z * 100 + 700, x * 100, z * 100 + 1400], now);
for (let i = 0; i < 30; i++) flood(2, -50, i * 2);
ok(trail(c).length === 40, `one player cannot open the whole lake (${trail(c).length} patches)`);
c.s.ice.holes.length = 0;
for (let i = 0; i < 30; i++) flood(2, -50, i * 2);
ok(!trail(c).length, "nor again within the minute");
process.exit(bad ? 1 : 0);
