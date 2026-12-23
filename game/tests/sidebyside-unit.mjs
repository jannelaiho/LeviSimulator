import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const g = await bundleWorld(`
export { default as sideBySide } from "./src/sideBySide/sideBySide.feature.ts";
export { TOUCHING_M } from "./src/sideBySide/rules.ts";
export { heliLanding } from "./src/heli/landing.ts";
export { settleOn, hopSpots } from "./src/sim/hopSpots.ts";
export { takeSpot, takenSpots } from "./src/world/takenSpots.ts";
export { newState } from "./src/sim/state.ts";
export { joinToWire, JK } from "./src/bus/wire.ts";
export { StartQueue } from "../places/levi/content/tours/startQueue.ts";
export { TOUR_MUSH_EMOTE, TOUR_SEAT_EMOTE } from "../places/levi/content/tours/pose.ts";
export { emoteToBits } from "./src/player/emotes.ts";
`);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 60;
const LAG = 0.15;
const { world, f } = buildWorld(g);
world.features ??= f;
const room = {
  spawn: { x: 0, z: 0, yaw: 0 },
  floorAt: () => 0,
  collide(at, r) {
    const x = Math.min(at.x, 1.4 - r);
    const hit = x !== at.x;
    at.x = x;
    return hit;
  },
};
const simWorld = new Proxy(world, {
  get: (w, k) => (k === "interior" ? (id) => (id === "pub" ? room : null) : typeof w[k] === "function" ? w[k].bind(w) : w[k]),
});

let clock = 0;
let wire = [];
let players = [];
const player = (id, { old = false, online = true } = {}) => {
  const ticks = [];
  const p = { id, old, s: g.newState(0, 0), commands: [], film: false, bus: { riding: null }, tours: { riding: false }, online };
  const list = [];
  p.net = { selfId: id, holdSend: false, client: { isOnline: online }, remotes: { list } };
  p.helis = { nearestLanded: () => (p.heli ? 9 : -1), pose: (n) => (n === 9 ? p.heli : null) };
  const handles = { heliFly: { remotes: p.helis }, net: p.net, tours: p.tours, join: { bus: p.bus }, airport: { away: () => p.film } };
  g.sideBySide.mount({
    simWorld,
    commands: p.commands,
    get: (n) => handles[n],
    maybe: (n) => handles[n],
    onTick: (phase, fn) => ticks.push([phase, fn]),
    onDispose: noop,
  });
  p.tick = (step = noop) => {
    const run = (phase) => ticks.forEach(([ph, fn]) => ph === phase && !p.old && fn({ state: p.s, dt: DT }));
    run("preStep");
    for (const c of p.commands.splice(0))
      Object.assign(p.s.player, { x: c.x, z: c.z, y: world.heightAt(c.x, c.z), yaw: c.yaw ?? 0, mode: "walk", grounded: true });
    step(p.s);
    run("stepped");
    run("afterStep");
  };
  players.push(p);
  return p;
};
const send = (p) => {
  const it = p.s.interior;
  const at = it ?? p.s.player;
  const sample = {
    x: at.x,
    y: at.y,
    z: at.z,
    mode: p.s.player.mode,
    speed: p.s.player.speed ?? 0,
    interior: it?.id ?? "",
    vcol: p.bus.riding ? g.joinToWire(p.bus.riding.kind) : 0,
  };
  for (const o of players) if (o !== p && p.online) wire.push({ at: clock + LAG, to: o, from: p.id, sample });
};
const run = (secs, each = noop) => {
  for (let t = 0; t < secs; t += DT) {
    clock += DT;
    for (const m of wire.filter((w) => w.at <= clock)) {
      let r = m.to.net.remotes.list.find((q) => q.id === m.from);
      if (!r) m.to.net.remotes.list.push((r = { id: m.from, samples: [] }));
      r.samples.push(m.sample);
    }
    wire = wire.filter((w) => w.at > clock);
    for (const p of players) {
      p.tick();
      each(p);
      send(p);
    }
  }
};
const fresh = (...opts) => {
  players = [];
  wire = [];
  return opts.map((o, i) => player(o.id ?? i + 1, o));
};
const where = (p) => p.s.interior ?? p.s.player;
const gap = (ps) => {
  let d = Infinity;
  for (const a of ps) for (const b of ps) if (a !== b) d = Math.min(d, Math.hypot(where(a).x - where(b).x, where(a).z - where(b).z));
  return d;
};
const land = (p, at, yaw = 0) => p.commands.push({ type: "teleport", x: at[0], z: at[1], yaw, apart: true });

const top = g.heliLanding(world.features.lifts);
const pad = g.settleOn(world, ...top);
const village = world.features.spawns.find((q) => q.id === "village");
const places = [["the helicopter's landing place", pad], ["the village start", [village.x, village.z]], ...g.hopSpots(world).map((h) => [h.name, [h.x, h.z]])];

for (const [name, at] of places) {
  const alone = fresh({})[0];
  land(alone, at, 1);
  run(5);
  ok(alone.s.player.x === at[0] && alone.s.player.z === at[1] && alone.s.player.yaw === 1, `${name}: a player alone stands where the way in ends`);

  const later = fresh({}, {}, {}, {});
  for (const p of later) {
    land(p, at);
    run(2);
  }
  ok(gap(later) >= g.TOUCHING_M, `${name}: four who come one by one stand apart (${gap(later).toFixed(2)} m)`);
  ok(later[0].s.player.x === at[0] && later[0].s.player.z === at[1], `${name}: whoever stood there first is not moved`);

  const together = fresh({}, {}, {}, {});
  for (const p of together) land(p, at);
  run(3);
  ok(gap(together) >= g.TOUCHING_M, `${name}: four who come at once stand apart (${gap(together).toFixed(2)} m)`);
  ok(
    [...later, ...together].every(
      (p) => Math.abs(p.s.player.y - world.heightAt(p.s.player.x, p.s.player.z)) < 0.01 && Math.hypot(p.s.player.x - at[0], p.s.player.z - at[1]) < 6,
    ),
    `${name}: all on the ground close by`,
  );
}

{
  const ps = fresh({}, {});
  for (const p of ps) {
    p.film = true;
    land(p, pad);
  }
  let seen = Infinity;
  run(40);
  for (const p of ps) p.film = false;
  run(1, () => (seen = Math.min(seen, gap(ps))));
  ok(seen >= g.TOUCHING_M, "two in the same film are apart before it ends");
}
{
  const [a, old] = fresh({ id: 1 }, { id: 2, old: true });
  land(a, pad);
  land(old, pad);
  run(4);
  ok(gap([a, old]) >= g.TOUCHING_M && old.s.player.x === pad[0], "beside a previous version, which never steps aside, the newer one does");
}
{
  const [a, b] = fresh({}, {});
  land(a, pad);
  run(6);
  b.commands.push({ type: "teleport", x: pad[0], z: pad[1] });
  run(6);
  ok(gap([a, b]) === 0, "a game that puts a player on a chosen place keeps it");
}
{
  const [a, b] = fresh({}, {});
  land(a, pad);
  land(b, [pad[0] + 30, pad[1]]);
  run(6);
  b.s.player.x = pad[0] + 0.5;
  run(6);
  ok(Math.abs(b.s.player.x - pad[0] - 0.5) < 1e-6 && a.s.player.x === pad[0], "a friend who walks up close later pushes nobody");
}
{
  const ps = fresh({}, {}, {}, {});
  run(5);
  for (const p of ps) p.tick((s) => ((s.interior = { id: "pub", ...room.spawn, y: 0, seat: -1 }), (s.player.mode = "inside")));
  for (const p of ps) send(p);
  run(3);
  ok(gap(ps) >= g.TOUCHING_M, `four who go through a door together stand apart inside (${gap(ps).toFixed(2)} m)`);
  ok(
    ps.every((p) => p.s.interior.x <= 1.05 + 1e-9),
    "and nobody inside a wall",
  );
  for (const p of ps) p.tick((s) => ((s.interior = null), Object.assign(s.player, { mode: "walk", x: pad[0], z: pad[1], y: world.heightAt(...pad) })));
  for (const p of ps) send(p);
  run(3);
  ok(gap(ps) >= g.TOUCHING_M, `and outside when they leave from one spot (${gap(ps).toFixed(2)} m)`);
}
{
  const ps = fresh({}, {}, {});
  for (const p of ps) {
    land(p, [pad[0] + 40, pad[1]]);
    p.tick();
    p.bus.riding = { kind: g.JK.bus };
  }
  run(6);
  ok(gap(ps) < 6, "nobody is moved out of a bus seat");
  for (const p of ps) {
    p.bus.riding = null;
    Object.assign(p.s.player, { x: pad[0], z: pad[1], y: world.heightAt(...pad) });
  }
  run(3);
  ok(gap(ps) >= g.TOUCHING_M, `three who get off one bus stand apart (${gap(ps).toFixed(2)} m)`);
}
for (const [name, out] of [
  ["car", 1.6],
  ["snowmobile", 1.25],
  ["taxi", 1.8],
]) {
  for (const wait of [0, 2]) {
    const [driver, ...ps] = fresh({}, {}, {});
    const car = { x: pad[0], z: pad[1] };
    const drives = (p) => Object.assign(p.s.player, { ...car, y: world.heightAt(car.x, car.z), mode: "drive", grounded: true, yaw: 0 });
    for (const p of [driver, ...ps]) drives(p);
    run(5);
    for (const p of ps) {
      p.tick((s) => Object.assign(s.player, { x: car.x + out, z: car.z, mode: "walk" }));
      send(p);
      run(wait);
    }
    run(3);
    ok(gap(ps) >= g.TOUCHING_M, `two who get out on one side of a ${name}, ${wait} s apart, stand apart (${gap(ps).toFixed(2)} m)`);
    ok(
      ps.every((p) => Math.hypot(p.s.player.x - car.x, p.s.player.z - car.z) >= out - 0.01),
      "and nobody inside it",
    );
  }
}
{
  const before = g.takenSpots().length;
  g.takeSpot(pad[0], pad[1], 3);
  const ps = fresh({}, {});
  const drives = (s) => Object.assign(s.player, { x: pad[0], z: pad[1], y: world.heightAt(...pad), mode: "drive" });
  for (const p of ps) drives(p.s);
  run(5);
  for (const p of ps) Object.assign(p.s.player, { x: pad[0] + 1.6, mode: "walk", grounded: true });
  run(3);
  ok(gap(ps) >= g.TOUCHING_M, "two put down between two steps, beside a car parked in its own yard, stand apart");
  g.takenSpots().length = before;
}
{
  const ps = fresh({}, {}, {});
  const heli = { x: pad[0], z: pad[1] };
  for (const p of ps) {
    Object.assign(p.s.player, { x: heli.x, z: heli.z, y: world.heightAt(heli.x, heli.z) + 0.6, mode: "walk", grounded: false });
    Object.assign(p, { heli });
    p.s.heliRide = 1;
  }
  run(5);
  ok(gap(ps) === 0, "nobody is moved out of a helicopter's seat");
  for (const p of ps) {
    delete p.s.heliRide;
    Object.assign(p.s.player, { x: heli.x + 3.4, y: world.heightAt(heli.x + 3.4, heli.z), grounded: true });
  }
  run(3);
  ok(gap(ps) >= g.TOUCHING_M, `three put down beside a friend's helicopter stand apart (${gap(ps).toFixed(2)} m)`);
  ok(
    ps.every((p) => Math.hypot(p.s.player.x - heli.x, p.s.player.z - heli.z) >= 2.3),
    "and clear of it",
  );
}
{
  const ps = fresh({}, {});
  for (const p of ps) Object.assign(p.s.player, { x: pad[0], z: pad[1], y: world.heightAt(...pad), grounded: true, mode: "walk" });
  run(3);
  ok(gap(ps) >= g.TOUCHING_M, "two whose trips go on from the same place stand apart");
}
{
  const [a, b] = fresh({}, {});
  land(a, pad);
  run(5);
  run(1, (p) => (p.s.blackout = p === b ? {} : null));
  b.tick((s) => {
    Object.assign(s.player, { x: pad[0], z: pad[1], y: world.heightAt(...pad), mode: "walk" });
  });
  run(2);
  b.s.blackout = null;
  run(2);
  ok(gap([a, b]) >= g.TOUCHING_M, "whoever wakes up on a friend's spot is moved beside them");
}
{
  const ps = fresh({}, {});
  for (const p of ps) p.commands.push({ type: "teleport", x: pad[0], z: pad[1] });
  run(5);
  for (const p of ps) p.s.blackout = { t: 0, applied: false };
  run(1);
  ok(gap(ps) === 0, "nobody moves while passing out");
  for (const p of ps) p.tick((s) => (s.blackout.applied = true));
  for (const p of ps) send(p);
  run(3);
  ok(gap(ps) >= g.TOUCHING_M, "two who wake up where they passed out stand apart before they can see it");
}
{
  const [a] = fresh({ online: false });
  land(a, pad);
  run(5);
  ok(a.s.player.x === pad[0], "offline nothing changes");
}
{
  const start = { x: 0, z: 0 };
  const far = { x: 500, z: 0 };
  const q = new g.StartQueue({ husky: start, reindeer: far, aurora: far });
  const rider = (x, emote) => [{ cur: { x, z: 0, mode: "walk", interior: "", flags: g.emoteToBits(emote) } }];
  q.update(1, rider(2, 0));
  ok(!q.busy("husky"), "a friend who only stands at the start holds nobody up");
  q.update(1, rider(2, g.TOUR_MUSH_EMOTE));
  ok(q.busy("husky") && !q.busy("reindeer"), "a friend's dog team at the start keeps the next one waiting");
  q.update(1, rider(20, g.TOUR_MUSH_EMOTE));
  ok(!q.busy("husky"), "until it has left");
  q.update(1, rider(499, g.TOUR_SEAT_EMOTE));
  ok(q.busy("reindeer"), "the sleigh too");
  for (let i = 0; i < 70; i++) q.update(1, rider(2, g.TOUR_MUSH_EMOTE));
  ok(!q.busy("husky"), "but one who never sets off blocks nobody for ever");
}
process.exit(bad ? 1 : 0);
