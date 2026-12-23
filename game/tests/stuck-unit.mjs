import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs({ noisyPixels: true });
const M = await bundleWorld(`
export { applyCommand } from "./src/sim/commands.ts";
export { step } from "./src/sim/index.ts";
export { newState } from "./src/sim/state.ts";
export { makeSimWorld } from "./src/player/worldAdapter.ts";
export { driveOf, exitVehicle, makeVehicle, VEHICLE_SPECS } from "./src/sim/vehicle.ts";
export { STUCK_AFTER_S, Unstuck, wayOut } from "./src/sim/unstuck.ts";
export { makeLayout, makeCollider } from "./src/interiors/layout.ts";
export { MEET_SITES } from "./src/interiors/meetroom.ts";
export { cabinLayout } from "./src/cabins/layout.ts";
export { CABINS, DECOR } from "./src/cabins/catalogue.ts";
export { FINDS } from "./src/fishnet/finds.ts";
`);

const DT = 1 / 60;
let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed++;
};
const keys = (yaw = 0, forward = 1) => ({ forward, right: 0, run: true, jump: false, jumpHeld: false, camYaw: yaw });
const rng = (seed) => {
  let r = seed;
  return () => (r = (r * 16807) % 2147483647) / 2147483647;
};
const spots = (list) => JSON.stringify(list.slice(0, 6));

const flat = {
  features: { spawns: [], lifts: [], venues: [], lakes: [], pistes: [], roads: [], buildings: [] },
  heightAt: () => 0,
  normalAt: (_x, _z, o) => Object.assign(o, { x: 0, y: 1, z: 0 }),
  pisteAt: () => null,
  isOnRoad: () => false,
  collide: () => false,
  liftPath: () => null,
};
const person = (w, x, z, mode = "walk") => {
  const s = M.newState(x, z, 7);
  Object.assign(s.player, { x, z, y: w.heightAt(x, z), mode, grounded: true, yaw: 0 });
  if (mode === "ski") s.stats.hasSkis = true;
  return s;
};
const run = (s, w, yaw, secs, each) => {
  const inp = keys(yaw);
  for (let i = 0; i < secs * 60; i++) {
    M.step(s, inp, [], w, DT);
    each?.(s);
  }
  return s.player;
};

{
  const deck = { ...flat, heightAt: (_x, z) => (z < 0 ? 3 : 0) };
  for (const mode of ["walk", "ski"]) {
    const up = run(person(deck, 0, 2, mode), deck, 0, 4);
    check(up.z >= 0 && up.y < 0.5, `${mode}: a 3 m platform side stops you (z ${up.z.toFixed(2)}, y ${up.y.toFixed(2)})`);
    let biggest = 0;
    let last = 3;
    const s = person(deck, 0, -1, mode);
    s.player.yaw = Math.PI;
    const down = run(s, deck, Math.PI, 3, (q) => {
      biggest = Math.max(biggest, last - q.player.y);
      last = q.player.y;
    });
    check(down.z > 0 && down.y === 0 && biggest < 0.5, `${mode}: walking off it is a fall, not a snap (largest step ${biggest.toFixed(2)} m)`);
  }
  const lip = { ...flat, heightAt: (_x, z) => (z > 0 ? 2.8 + z * 0.1 : z * 0.3) };
  const jumper = person(lip, 0, 12, "ski");
  jumper.player.vz = -10;
  let peak = 0;
  run(jumper, lip, 0, 3, (q) => (peak = Math.max(peak, q.player.airTime)));
  check(jumper.player.mode === "ski" && peak > 0.5, `a ski jump's lip still launches (${peak.toFixed(2)} s in the air, ${jumper.player.mode})`);
  const ramp = { ...flat, heightAt: (_x, z) => Math.min(3, Math.max(0, -z * 1.2)) };
  check(run(person(ramp, 0, 1), ramp, 0, 4).y === 3, "a steep ramp is still walked up");

  const s = person(deck, 0, 6);
  const v = M.makeVehicle(s, "snowcat", 0, 6, 0, "#fff", deck);
  Object.assign(M.driveOf(s), { current: v.id, seeded: true });
  s.player.mode = "drive";
  run(s, deck, 0, 5);
  check(v.y < 0.9 && v.z > -0.5, `a snowcat does not pop up on the platform (z ${v.z.toFixed(2)}, y ${v.y.toFixed(2)})`);

  const highest = (world, z, set, seconds = 4) => {
    const q = person(world, 0, z);
    const read = set(q);
    let top = -Infinity;
    for (let i = 0; i < seconds * 60; i++) {
      M.step(q, keys(0, 0), [], world, DT);
      top = Math.max(top, read().y);
    }
    return { top, z: read().z };
  };
  const stops = ({ top, z }, name) => check(top < 0.9 && z > -0.5, `${name} stops at the platform's side (z ${z.toFixed(2)}, highest ${top.toFixed(2)})`);
  const tumbling = (q) => {
    Object.assign(q.player, { mode: "crashed", crashT: 3.5, vz: -12 });
    return () => q.player;
  };
  stops(highest(deck, 3, tumbling), "a crashed player who still tumbles");
  const loose = (kind, more) => (q) => {
    q.player.x = 40;
    const l = M.makeVehicle(q, kind, 0, 4, 0, "#fff", deck);
    Object.assign(l, { vx: 0, vz: -12, entered: true }, more);
    M.driveOf(q).seeded = true;
    return () => l;
  };
  stops(highest(deck, 3, loose("car", { loose: true })), "a knocked car");
  stops(highest(deck, 3, loose("snowmobile", { rolling: true })), "a snowmobile without a driver");
  stops(highest(deck, 3, loose("car", { flip: { roll: 0, pitch: 0, vr: 5, vp: 0, rest: false, push: 0, q: 0 } })), "a car rolling over");
  stops(highest(deck, 3, loose("car", { air: true, vy: 3 })), "a car in the air");
  for (const kind of ["kicksled", "car"]) {
    let ridden = null;
    const post = {
      ...deck,
      collide: (pos) => {
        if (!ridden || ridden.z >= 0) return false;
        pos.z += 0.005;
        return true;
      },
    };
    const driver = (q) => {
      const l = loose(kind, {})(q)();
      ridden = l;
      M.driveOf(q).current = l.id;
      q.player.mode = "drive";
      return () => l;
    };
    stops(highest(post, 3, driver), `a ${kind} that hits a post as it crosses the edge`);
  }

  const flyer = person(flat, 0, 0, "ski");
  Object.assign(flyer.player, { y: 6, grounded: false, mode: "crashed", crashT: 3.5, vy: 0, vz: -9 });
  let last = 6;
  let drop = 0;
  let down = 0;
  run(flyer, flat, 0, 9, (q) => {
    drop = Math.max(drop, last - q.player.y);
    last = q.player.y;
    if (last > 0.01) down += DT;
  });
  check(
    drop < 0.4 && down > 0.9,
    `whoever crashes in the air falls down, ${down.toFixed(2)} s from 6 m, and does not snap (largest step ${drop.toFixed(2)} m)`,
  );
  check(flyer.player.mode !== "crashed" && flyer.player.y === 0, `and gets up again (${flyer.player.mode})`);
  for (const [y, z, vz, vy] of [
    [1.2, 1, -9, 1],
    [1.5, 2, -12, 0],
    [2.2, 3, -9, 0],
  ]) {
    const into = person(deck, 0, z, "ski");
    Object.assign(into.player, { y, grounded: false, mode: "crashed", crashT: 3.5, vy, vz });
    let up = 0;
    last = y;
    run(into, deck, 0, 4, (q) => {
      up = Math.max(up, q.player.y - last);
      last = q.player.y;
    });
    check(up < 0.1 && into.player.y === 0, `flying into the platform's side from ${y} m up ends below it (largest step up ${up.toFixed(2)} m)`);
  }
  const slider = person(deck, 0, -1);
  Object.assign(slider.player, { mode: "crashed", crashT: 3.5, vz: 9 });
  drop = 0;
  last = 3;
  run(slider, deck, 0, 9, (q) => {
    drop = Math.max(drop, last - q.player.y);
    last = q.player.y;
  });
  check(drop < 0.5 && last === 0, `sliding off the platform is a fall (largest step ${drop.toFixed(2)} m)`);
}

{
  const road = { ...flat, isOnRoad: () => true };
  const s = person(road, 0, 0, "ski");
  s.stats.xcSkis = "classic";
  const p = run(s, road, 0, 6);
  check(Math.hypot(p.x, p.z) > 1.5, `cross-country skis shuffle over a bare road (${Math.hypot(p.x, p.z).toFixed(1)} m in 6 s)`);
}

{
  const wall = (pos, r) => {
    if (pos.x <= 0.5 - r || pos.x >= 2 + r) return false;
    pos.x = 0.5 - r;
    return true;
  };
  for (const kind of ["kicksled", "snowmobile"]) {
    const w = { ...flat, collide: wall };
    const s = person(w, 2.45, 0);
    const v = M.makeVehicle(s, kind, 2.45, 0, 0, "#fff", w);
    M.exitVehicle(s, v, w);
    check(s.player.x > 2.45, `${kind}: you get off on the free side, not into the wall (x ${s.player.x.toFixed(2)})`);
  }
}

{
  const pit = { x: 0, z: 0, r: 1 };
  const ring = (pos, r) => {
    const d = Math.hypot(pos.x - pit.x, pos.z - pit.z) || 1e-6;
    if (d <= pit.r - r || d >= pit.r + 0.3 + r) return false;
    const k = (d < pit.r + 0.15 ? pit.r - r : pit.r + 0.3 + r) / d;
    pos.x *= k;
    pos.z *= k;
    return true;
  };
  const w = { ...flat, collide: ring };
  const drive = (world, forward, secs, yawAt = () => 0) => {
    const s = person(world, 0, 0);
    const un = new M.Unstuck();
    let moved = 0;
    for (let i = 0; i < secs * 60; i++) {
      const inp = keys(yawAt(i * DT), forward);
      M.step(s, inp, [], world, DT);
      if (un.tick(s, inp, world, DT)) moved++;
    }
    return { p: s.player, moved };
  };
  const free = drive(w, 1, M.STUCK_AFTER_S + 2);
  check(free.moved === 1 && Math.hypot(free.p.x, free.p.z) > 1.6, "shut in on every side, pushing puts you on open ground");
  check(drive(w, 1, M.STUCK_AFTER_S - 1).moved === 0, "not before the wait is over");
  check(drive(w, 0, M.STUCK_AFTER_S + 2).moved === 0, "standing still never moves you");
  pit.r = 1.2;
  check(drive(w, 1, M.STUCK_AFTER_S + 2, (t) => (Math.floor(t) % 2) * Math.PI).moved === 1, "pacing to and fro in there counts as shut in too");
  const oneWall = { ...flat, collide: (pos, r) => pos.z < -0.5 + r && !!((pos.z = -0.5 + r) || true) };
  check(drive(oneWall, 1, M.STUCK_AFTER_S * 2).moved === 0, "pushing against an ordinary wall never moves you");
}

const { world: raw, f, hf, megas, shapes } = buildWorld(M);
const w = M.makeSimWorld({ ...raw, liftPath: () => [] });

{
  const lips = megas.map((m) => {
    const x = m.x - m.dx * m.L * 0.25;
    const z = m.z - m.dz * m.L * 0.25;
    const climb = (n) => -(n.x * m.dx + n.z * m.dz) / n.y;
    return { up: raw.heightAt(m.x, m.z) - hf.heightAt(m.x, m.z), kick: climb(raw.normalAt(x, z)) - climb(hf.normalAt(x, z, raw.normalAt(x, z))) };
  });
  check(
    lips.length >= 3 && lips.every((l) => l.up > 1 && l.kick > 0.1),
    `the fell of the tests has the big jumps, in height and in slope (${lips.map((l) => `${l.up.toFixed(1)} m, ${l.kick.toFixed(2)}`).join("; ")})`,
  );
  const tops = shapes.shapes.flatMap((b) => {
    for (let x = b.x0; x <= b.x1; x += 1) for (let z = b.z0; z <= b.z1; z += 1) if (shapes.bump(x, z) > 0.3) return [[x, z]];
    return [];
  });
  check(tops.length > 5 && tops.every(([x, z]) => raw.heightAt(x, z) - hf.heightAt(x, z) > 0.29), `and its rollers and banked turns (${tops.length})`);
}

const NEAR = 8;
const getsAway = (x, z) => {
  for (let k = 0; k < 8; k++) {
    const p = run(person(w, x, z), w, (k * Math.PI) / 4, 3);
    if (Math.hypot(p.x - x, p.z - z) > NEAR) return true;
  }
  return false;
};
{
  const stuck = [];
  const helped = [];
  const R = rng(91);
  const DROPS = 900;
  for (let i = 0; i < DROPS; i++) {
    const pts = f.buildings[Math.floor(R() * f.buildings.length)].points;
    const a = pts[Math.floor(R() * pts.length)];
    const x = a[0] + (R() - 0.5) * 8;
    const z = a[1] + (R() - 0.5) * 8;
    if (getsAway(x, z)) continue;
    const p = run(person(w, x, z), w, 0, 1);
    (M.wayOut(w, p.x, p.z) ? helped : stuck).push([+x.toFixed(1), +z.toFixed(1)]);
  }
  check(stuck.length <= 3, `${DROPS} drops at houses, also inside them: ${helped.length} need the way out, ${stuck.length} find nothing ${spots(stuck)}`);
}
{
  const bad = [];
  for (const v of f.venues) {
    const s = person(w, v.door[0], v.door[1]);
    M.step(s, keys(0, 0), [{ type: "enter", venueId: v.id }], w, DT);
    M.step(s, keys(0, 0), [{ type: "leave" }], w, DT);
    if (!getsAway(s.player.x, s.player.z)) bad.push(v.name);
  }
  check(bad.length === 0, `${f.venues.length} doorways let you leave and walk away ${spots(bad)}`);
}
{
  const parkedRound = (s, v, kind) => {
    Object.assign(M.driveOf(s), { seeded: true });
    const out = Math.atan2(v.door[0] - v.x, v.door[1] - v.z);
    for (const side of [-1, 0, 1]) {
      const a = out + side * 1.15;
      const d = 0.6 + M.VEHICLE_SPECS[kind].wid / 2;
      M.makeVehicle(s, kind, v.door[0] + Math.sin(a) * d, v.door[1] + Math.cos(a) * d, a + Math.PI / 2, "#fff", w);
    }
  };
  const leaves = (v, kind, help) => {
    for (let k = 0; k < 8; k++) {
      const s = person(w, v.door[0], v.door[1]);
      parkedRound(s, v, kind);
      const un = new M.Unstuck();
      const inp = keys((k * Math.PI) / 4);
      for (let i = 0; i < (help ? M.STUCK_AFTER_S + 3 : 3) * 60; i++) {
        M.step(s, inp, [], w, DT);
        if (help) un.tick(s, inp, w, DT);
        if (Math.hypot(s.player.x - v.door[0], s.player.z - v.door[1]) > 5) return true;
      }
    }
    return false;
  };
  for (const kind of ["car", "snowcat"]) {
    const shut = f.venues.filter((v) => !leaves(v, kind, false));
    const still = shut.filter((v) => !leaves(v, kind, true));
    check(
      shut.length > 0 && still.length === 0,
      `parked ${kind}s: ${shut.length} doorways need the way out, ${still.length} find none ${spots(still.map((v) => v.name))}`,
    );
  }
}

const polygon = (pts) => Math.abs(pts.reduce((sum, [x, z], i) => sum + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * z, 0)) / 2;
const CELL = 0.1;
const BODY = 0.3;
const crowded = [];
/** With neighbours on both sides and no floor in front: these get up where they sat. */
const HEMMED_IN = /^Tuikkuu 14$| cabin 5$/;
const standUp = (lay, room, i) => {
  const seat = lay.seats[i];
  const s = M.newState(0, 0, 5);
  s.player.mode = "inside";
  s.interior = { id: "r", x: seat.x, y: 0, z: seat.z, yaw: 0, seat: i };
  M.applyCommand(s, { type: "sit", seat: -1 }, room);
  M.step(s, keys(0, 0), [], room, DT);
  const at = s.interior;
  if (seat.type === "bed") return at;
  if (Math.hypot(at.x - seat.x, at.z - seat.z) < 0.28 && !HEMMED_IN.test(`${lay.name} ${i}`)) crowded.push(`${lay.name}: in ${seat.type} ${i}`);
  const other = lay.seats.findIndex((q, j) => j !== i && Math.hypot(q.x - at.x, q.z - at.z) < 0.28);
  if (other >= 0) crowded.push(`${lay.name}: from ${seat.type} ${i} into ${other}`);
  return at;
};
const roomFaults = (lay) => {
  const col = M.makeCollider(lay);
  const q = { x: 0, z: 0, y: 0 };
  const seen = new Set();
  const cellOf = (x, z) => Math.round(x / CELL) * 100000 + Math.round(z / CELL);
  const flood = (x, z, into) => {
    const open = [[Math.round(x / CELL), Math.round(z / CELL)]];
    while (open.length) {
      const [i, j] = open.pop();
      const k = i * 100000 + j;
      if (into.has(k)) continue;
      q.x = i * CELL;
      q.z = j * CELL;
      col.collide(q, BODY);
      if (Math.abs(q.x - i * CELL) + Math.abs(q.z - j * CELL) > 0.06) continue;
      into.add(k);
      open.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
  };
  const touches = (set, x, z, r) => {
    const n = Math.ceil(r / CELL);
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) if (Math.hypot(a, b) * CELL <= r && set.has(cellOf(x + a * CELL, z + b * CELL))) return true;
    return false;
  };
  flood(lay.spawn.x, lay.spawn.z, seen);
  const links = lay.points.filter((p) => p.to);
  for (let k = 0; k < 3; k++) for (const p of links) if (touches(seen, p.x, p.z, p.r)) flood(p.to.x, p.to.z, seen);
  const leaves = (x, z) => {
    if (touches(seen, x, z, 0.25)) return true;
    const pocket = new Set();
    for (const [a, b] of [
      [0, 0],
      [CELL, 0],
      [-CELL, 0],
      [0, CELL],
      [0, -CELL],
    ])
      flood(x + a, z + b, pocket);
    return links.some((p) => touches(pocket, p.x, p.z, p.r) && touches(seen, p.to.x, p.to.z, 0.25));
  };
  const room = {
    ...flat,
    interior: () => ({
      name: "",
      greeting: "",
      door: { x: 0, z: 0, yaw: 0 },
      spawn: lay.spawn,
      seats: lay.seats,
      collide: (p, r) => col.collide(p, r),
      floorAt: (x, z) => col.floorAt(x, z),
    }),
  };
  const cutOff = lay.points.filter((p) => !p.to && !touches(seen, p.x, p.z, p.r)).map((p) => `no way to the ${p.kind}`);
  const kept = lay.seats.flatMap((seat, i) => {
    const getsOut = (from, seated) => {
      for (let k = 0; k < 8; k++) {
        const s = M.newState(0, 0, 5);
        s.player.mode = "inside";
        s.interior = { id: "r", x: from.x, y: 0, z: from.z, yaw: 0, seat: seated };
        run(s, room, (k * Math.PI) / 4, 1.5);
        if (!s.interior || leaves(s.interior.x, s.interior.z)) return true;
      }
      return false;
    };
    return getsOut(seat, i) && getsOut(standUp(lay, room, i), -1) ? [] : [`${seat.type} ${seat.x.toFixed(1)},${seat.z.toFixed(1)}`];
  });
  return [...kept, ...cutOff];
};
{
  let seats = 0;
  const bad = [];
  for (const v of f.venues) {
    const b = f.buildings.find((q) => q.venueId === v.id);
    const lay = M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area: b ? polygon(b.points) : 0, own: /your hotel/i.test(v.name) });
    seats += lay.seats.length;
    for (const fault of roomFaults(lay)) bad.push(`${v.name}: ${fault}`);
  }
  check(seats > 500 && bad.length === 0, `${seats} seats in ${f.venues.length} rooms: whoever sits down gets out, and nothing is out of reach ${spots(bad)}`);
}

{
  const all = M.DECOR.map((d) => d.id);
  const finds = M.FINDS.map((q) => q.id);
  const rooms = [
    ...M.MEET_SITES.map((m) => [m.name, M.makeLayout({ id: m.id, kind: "hotel", name: m.name, area: 0 })]),
    ...M.CABINS.flatMap((c) => [
      [`a friend's ${c.name}`, M.cabinLayout(c.id, c.name, [], [], true)],
      [`a friend's full ${c.name}`, M.cabinLayout(c.id, c.name, all, finds, true)],
    ]),
    ["the friend's mökki", M.makeLayout({ id: "mokki", kind: "cabin", name: "mökki", area: 0 })],
  ];
  const bad = rooms.flatMap(([name, lay]) => roomFaults(lay).map((fault) => `${name}: ${fault}`));
  const seats = rooms.reduce((n, [, lay]) => n + lay.seats.length, 0);
  check(
    seats > 0 && bad.length === 0,
    `${seats} seats in ${rooms.length} meeting rooms and friends' cabins: whoever sits down gets out, and nothing is out of reach ${spots(bad)}`,
  );
}

check(!crowded.length, `getting up leaves nobody in a seat, their own or the next ${spots(crowded)} (${crowded.length})`);

if (failed) process.exit(1);
