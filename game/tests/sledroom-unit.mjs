import { course, gap, lap, lying, M, places, PLAYER_PLATES, postGap, sledGap, sleighOf, total } from "./helpers/derby.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 1 / 60;
/** A friend is seen this many steps late. */
const LATE = 8;
/** A touch lighter than this does not show. */
const SEEN_M = 0.1;
const herder = course.tent.map((v, i) => v + (course.start[i] - v) * M.DERBY_HERDER);
const turnTo = (to, from) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

class Driver {
  past = [];
  constructor(id, heat, { slot, line, gas = 0, drive = null, room = true }) {
    Object.assign(this, { id, line, gas, drive });
    this.rules = new M.Rules(places);
    this.rules.heightAt = () => 0;
    const h = { id: "derby", kind: "derby", start: 0, end: 10 };
    this.rules.around = () => [h];
    if (!room) this.rules.sledRoom.keep = () => {};
    this.s = M.newState();
    Object.assign(this.s, { time: 5, interior: null });
    const [x, z] = this.rules.derbyGrid(slot);
    this.sled = { id: h.id, heat, x, z, yaw: 0, vx: 0, vz: 0, stam: 100, stop: 0, next: 0, missed: 0, t: 0, done: false, doneT: 0, place: 0, slot };
    this.rules.state(this.s).sled = this.sled;
    Object.assign(this.s.player, { x, z, mode: "walk" });
  }
  get racing() {
    return !!this.rules.state(this.s).sled;
  }
  /** Steers along the course, `line` metres inside its middle, as a player holding the keys does. */
  steer() {
    const r = this.sled;
    const at = [0, 0, 0, 0];
    let [here, near] = [0, Infinity];
    for (let s = 0; s < lap; s += 2) {
      course.loop.at(s, at);
      const d = Math.hypot(at[0] - r.x, at[1] - r.z);
      if (d < near) [here, near] = [s, d];
    }
    course.loop.at((here + 9) % lap, at);
    const e = turnTo(Math.atan2(r.x - at[0] + at[3] * this.line, r.z - at[1] - at[2] * this.line), r.yaw);
    return { f: this.gas && r.stam > 15 && Math.abs(e) < 0.5 ? 1 : 0, r: e > 0.06 ? -1 : e < -0.06 ? 1 : 0 };
  }
  see(friends) {
    const room = this.rules.sledRoom;
    room.friendCount = 0;
    for (const f of friends) {
      const p = f.past[0];
      if (p && f.racing) room.friends[room.friendCount++] = { ...M.newRig(f.id), ...sleighOf(p), vx: p.vx, vz: p.vz, yields: true };
    }
  }
  step(clock, friends) {
    this.rules.sledIn = this.drive?.(this, friends) ?? this.steer();
    this.see(friends);
    this.rules.clock = () => clock;
    this.rules.stepSled(this.s, DT);
    const { x, z, yaw, vx, vz } = this.sled;
    this.past.push({ x, z, yaw, vx, vz });
    if (this.past.length > LATE) this.past.shift();
  }
}

/** Runs a heat; the seconds that sleighs are seen inside each other, and everybody's result. */
function race(heat, drivers) {
  const field = M.derbyHeat(heat, lap);
  const all = drivers.map((d, i) => new Driver(i + 1, heat, { slot: i, ...d }));
  const seen = { rivals: 0, friends: 0, posts: Infinity, herder: Infinity, driven: 0, fastest: 0 };
  for (let t = -DT; t < M.DERBY_HEAT - M.DERBY_LINEUP && all.some((d) => d.racing && !d.sled.done); t += DT) {
    for (const d of all) {
      if (!d.racing) continue;
      const { x, z } = d.sled;
      d.step(
        heat * M.DERBY_HEAT + M.DERBY_LINEUP + t,
        all.filter((o) => o !== d),
      );
      if (t > 0) seen.fastest = Math.max(seen.fastest, Math.hypot(d.sled.x - x, d.sled.z - z) / DT);
    }
    if (t < 0 || Math.round(t / DT) % 3) continue;
    const rivals = field.map((n, i) => M.rivalPlace(course, M.rivalWay(n, t, total), i, { x: 0, z: 0, yaw: 0 }));
    for (const d of all) {
      if (!d.racing || d.sled.done) continue;
      const me = sleighOf(d.sled);
      seen.driven += DT * 3;
      if (rivals.some((r) => Math.hypot(r.x - me.x, r.z - me.z) < 9 && sledGap(me, r, PLAYER_PLATES) < -SEEN_M)) seen.rivals += DT * 3;
      for (const o of all)
        if (o !== d && o.racing && o.past[0] && sledGap(me, sleighOf(o.past[0]), PLAYER_PLATES, PLAYER_PLATES) < -SEEN_M) seen.friends += DT * 3;
      const [hx, hz] = herder;
      const body = { x: hx, z: hz, fx: 1, fz: 0, long: 0.25, wide: 0.25 };
      seen.herder = Math.min(seen.herder, ...PLAYER_PLATES.map((p) => gap(lying(me, p), body)));
      seen.posts = Math.min(seen.posts, postGap(me, PLAYER_PLATES));
    }
  }
  return { ...seen, times: all.map((d) => (d.sled.done ? d.sled.t : Infinity)), all };
}

const sum = (runs, key) => runs.reduce((a, r) => a + r[key], 0);
const share = (runs, key) => (sum(runs, key) / sum(runs, "driven")) * 100;
const HEATS = [3, 7922, 15841, 23760, 31679, 39598];
const LINES = [0, 2.5, -2, 1];

const alone = HEATS.map((heat, i) => race(heat, [{ line: LINES[i % 4], gas: i % 2 }]));
const free = HEATS.map((heat, i) => race(heat, [{ line: LINES[i % 4], gas: i % 2, room: false }]));
ok(share(free, "rivals") > 5, `without giving way a player is in a rival's sleigh ${share(free, "rivals").toFixed(1)} % of a heat`);
ok(share(alone, "rivals") < 0.2, `a player alone keeps out of the rivals (${share(alone, "rivals").toFixed(2)} % of a heat)`);
const lost = alone.map((r, i) => r.times[0] - free[i].times[0]);
ok(Math.max(...lost) < 6 && lost.reduce((a, b) => a + b) / lost.length < 2.5, `giving way costs little time (${lost.map((l) => l.toFixed(1)).join(", ")} s)`);

const four = HEATS.slice(0, 4).map((heat, i) =>
  race(
    heat,
    LINES.map((line, k) => ({ line: line / 2, gas: (i + k) % 2 })),
  ),
);
const crowd = share(four, "rivals") + share(four, "friends");
ok(crowd < 1, `four friends in one heat keep out of the rivals and each other (${crowd.toFixed(2)} % of a heat)`);
ok(
  four.every((r) => r.times.every(Number.isFinite)),
  "and all four finish",
);
const posts = Math.min(...[...alone, ...four].map((r) => r.posts));
ok(posts > -0.06, `nobody drives through a post of the banner (${posts.toFixed(2)} m)`);
const nearHerder = Math.min(...[...alone, ...four].map((r) => r.herder));
ok(nearHerder > -0.06, `nor over the herder (${nearHerder.toFixed(2)} m)`);
const fastest = Math.max(...[...alone, ...four].map((r) => r.fastest));
ok(fastest < 20, `nobody is thrown (${fastest.toFixed(1)} m/s)`);

const dawdle = (d) => (d.sled.t < 20 ? { ...d.steer(), f: -1 } : null);
const late = race(3, [{ line: 0, drive: dawdle }]);
ok(
  share([late], "rivals") < 0.5 && late.times[0] < 80,
  `a late player gets past the rivals who have stopped after the finish (${share([late], "rivals").toFixed(2)} %, ${late.times[0].toFixed(1)} s)`,
);

/** Parks across the course and stays there. */
const park = (across) => (d) => {
  if (!d.sled.next) return null;
  const [, , dx, dz] = course.loop.at(lap / M.DERBY_CPS);
  d.sled.yaw = Math.atan2(-dx, -dz) + across;
  d.sled.vx = d.sled.vz = 0;
  return { f: -1, r: 0 };
};
const wall = race(3, [{ line: 0, slot: 4 }, ...[-3, 0, 3].map((line, i) => ({ line, slot: i, gas: 1, drive: park(Math.PI / 2) }))]);
ok(wall.times[0] < 75, `three friends parked across the course do not keep a player from the finish (${wall.times[0].toFixed(1)} s)`);

/** Steers at a friend all the time. */
const ram = (d, friends) => {
  const to = friends[0].sled;
  const e = turnTo(Math.atan2(d.sled.x - to.x, d.sled.z - to.z), d.sled.yaw);
  return { f: 1, r: e > 0.05 ? -1 : e < -0.05 ? 1 : 0 };
};
const rammed = race(7922, [{ line: 0 }, { line: 0, drive: ram }, { line: 0, drive: ram }]);
ok(rammed.times[0] < 75, `two friends who drive at a player cannot stop them (${rammed.times[0].toFixed(1)} s)`);

{
  const [a] = race(3, [{ line: 0 }, { line: 0, gas: 1 }]).all;
  const before = { ...a.sled };
  a.see([]);
  a.rules.sledRoom.friends[0] = { ...M.newRig(9), ...sleighOf(a.sled), yields: true };
  a.rules.sledRoom.friendCount = 1;
  Object.assign(a.sled, { done: false, next: 11 });
  const waiting = a.sled.heat + 1;
  a.sled.heat = waiting;
  a.rules.clock = () => waiting * M.DERBY_HEAT - 20;
  a.rules.stepSled(a.s, DT);
  const [x, z] = a.rules.derbyGrid(a.sled.slot, -60);
  ok(before.done && a.sled.x === x && a.sled.z === z, "whoever waits for the start is not pushed off their place");
}

process.exit(bad ? 1 : 0);
