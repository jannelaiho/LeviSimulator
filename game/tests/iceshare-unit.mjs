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
b.s.ice.holes.push({ id: b.s.ice.nextId++, x: 70, z: 0, r: 1.4, t0: b.s.time, level: 5, kind: "lead" });
run(2);
ok(holes(c).length === 2, "the trail of a skier who skims over the water is not sent");
breakIn(b, 70, "car");
run(2);
ok(holes(c).length === 3 && holes(c)[2].r === holes(b)[2].r && wrecks(c).length === 2, "but the patch somebody falls into is, with the car");

d.share.receive(d.s, w.features, 3, "open", [-10000, 0, 300, 0, 1], now);
d.share.receive(d.s, w.features, 3, "mark", [-10000, 0, 0, 0, "car:334455"], now);
ok(holes(d).length === 3 && wrecks(d).length === 2, "a hole somebody claims from far away is not believed");
d.share.receive(d.s, w.features, 3, "open", [25000, 40000, 300, 0, 1], now);
ok(holes(d).length === 3, "nor one on dry land");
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
process.exit(bad ? 1 : 0);
