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
    this.rules.sledRoom.me = id;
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
const walls = [0, 1].flatMap((gas) =>
  HEATS.slice(0, 3).map((heat) =>
    race(heat, [{ line: 0, slot: 4, gas }, ...[-5, 0, 5].map((line, i) => ({ line, slot: i, gas: 1, drive: park(Math.PI / 2) }))]),
  ),
);
const slowest = Math.max(...walls.map((r) => r.times[0]));
ok(slowest < 75, `three friends parked across the course from edge to edge do not keep a player from the finish (${slowest.toFixed(1)} s)`);

const twins = [0, 1, 1].map((gas, i) =>
  race(HEATS[i], [
    { line: 0, slot: 0, gas },
    { line: 0, slot: 0, gas },
  ]),
);
ok(
  sum(twins, "friends") < 4 && twins.every((r) => r.times.every(Number.isFinite)),
  `two who start on the same place part at once (${sum(twins, "friends").toFixed(2)} s in each other in three heats)`,
);

const tight = race(3, [
  { line: 0, slot: 1, gas: 1 },
  { line: 0, slot: 1, gas: 1 },
]);
ok(
  tight.friends < 7 && tight.times.every((t) => t < 55),
  `between a post and a rival, where there is room for one, two let each other through and lose little (${tight.friends.toFixed(1)} s, ${tight.times.map((t) => t.toFixed(1)).join(" and ")} s)`,
);

/** Steers at a friend all the time. */
const ram = (d, friends) => {
  const to = friends[0].sled;
  const e = turnTo(Math.atan2(d.sled.x - to.x, d.sled.z - to.z), d.sled.yaw);
  return { f: 1, r: e > 0.05 ? -1 : e < -0.05 ? 1 : 0 };
};
const rammed = race(7922, [{ line: 0 }, { line: 0, drive: ram }, { line: 0, drive: ram }]);
ok(rammed.times[0] < 75, `two friends who drive at a player cannot stop them (${rammed.times[0].toFixed(1)} s)`);

/** One player on the course, `drive` steps at a time, with a friend at `friend` if there is one. */
const alongside = ({ clock = 3 * M.DERBY_HEAT + M.DERBY_LINEUP + 60, time = 5, friend = null, sled = {} }) => {
  const d = new Driver(1, 3, { slot: 0, line: 0, drive: () => ({ f: 0, r: 0 }) });
  Object.assign(d.sled, sled);
  Object.assign(d.s.player, { x: d.sled.x, z: d.sled.z });
  d.s.time = time;
  d.see = () => {
    d.rules.sledRoom.friendCount = friend ? 1 : 0;
    if (friend) d.rules.sledRoom.friends[0] = { ...M.newRig(9), yields: true, ...friend };
  };
  d.step(clock, []);
  return d;
};
/** How far one step moves a sleigh that stands at `place`. */
const nudge = (place, more = {}) => {
  const d = alongside({ sled: { ...place, yaw: 0, vx: 0, vz: 0 }, ...more });
  return Math.hypot(d.sled.x - place.x, d.sled.z - place.z);
};

{
  const d = new Driver(1, 4, { slot: 0, line: 0 });
  const [x, z] = d.rules.derbyGrid(0, -60);
  const friend = { x, z, yaw: d.sled.yaw };
  const w = alongside({ clock: 4 * M.DERBY_HEAT - 20, friend, sled: { heat: 4 } });
  ok(w.sled.x === x && w.sled.z === z, "whoever waits for the start is not pushed off their place");
}
{
  const [tx, tz] = course.tent;
  const pushed = [0.1, 0.6, 1.2].map((off) => nudge({ x: tx + off, z: tz }));
  ok(
    pushed.every((m) => m > 0.02 && m < 0.35),
    `whoever is in the tent is led out, not thrown (${pushed.map((m) => m.toFixed(2)).join(", ")} m in a step)`,
  );
}
{
  const t = 20;
  const clock = 3 * M.DERBY_HEAT + M.DERBY_LINEUP + t;
  const rival = M.rivalPlace(course, M.rivalWay(M.derbyHeat(3, lap)[0], t, total), 0, { x: 0, z: 0, yaw: 0 });
  const place = { x: rival.x + 0.3, z: rival.z };
  ok(nudge(place, { clock }) > 0.05 && nudge(place, { clock, time: 9.999 }) > 0.05, "a rival pushes while the derby is open");
  ok(nudge(place, { clock, time: 10 }) < 0.01, "once it has closed the rivals are gone, and nobody is pushed by them");
}
{
  const room = new Driver(1, 3, { slot: 0, line: 0 }).rules.sledRoom;
  const rules = new M.Rules(places);
  const at = [0, 0, 0, 0];
  course.loop.at(lap / 4, at);
  const out = (m) => ({ x: at[0] - at[3] * m, z: at[1] + at[2] * m, yaw: Math.atan2(-at[2], -at[3]), vx: 0, vz: 0 });
  const push = (m, steps) => {
    const me = out(m);
    room.reset();
    room.friends[0] = { ...M.newRig(9), ...sleighOf(out(m - 0.9)), yields: true };
    room.friendCount = 1;
    for (let i = 0; i < steps; i++) {
      Object.assign(room.friends[0], sleighOf(out(Math.max(m, rules.offCourse(me.x, me.z)) - 0.9)));
      room.keep(me, 0, false, false, DT);
    }
    return { off: rules.offCourse(me.x, me.z), pardon: room.pushedOut };
  };
  const over = push(7.9, 90);
  ok(
    over.off > 8 && over.off <= 11.01 && over.pardon > 0.3,
    `a friend can push a player ${(over.off - 8).toFixed(1)} m over the edge at most, and they are not slowed for it`,
  );
  ok(push(4, 20).pardon === 0, "a push on the course itself gives no leave to cut the corner");
}

process.exit(bad ? 1 : 0);
