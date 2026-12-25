import { bodiesNear } from "./helpers/bodiesNear.mjs";
import { build } from "./helpers/build.mjs";
import fs from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const STUB = {
  "../player/actions": "export const registerAction = () => {}; export const PEOPLE = []; export const PRIORITY = { seat: 0 };",
  "../world/seats": "export const seatsNear = () => [];",
  "../net/remotes": "export const remoteSeat = { at: null };",
};
const out = await build({
  stdin: {
    contents: `export * from "./src/bus/line.ts"; export { timetable, pathAt } from "./src/bus/route.ts"; export { JOIN_TAG, JK } from "./src/bus/wire.ts";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "stub",
      setup(b) {
        b.onResolve({ filter: /^\.\.\/(player\/actions|world\/seats|net\/remotes)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: STUB[a.path], loader: "js" }));
      },
    },
  ],
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { BusLine, timetable, pathAt, JOIN_TAG, JK } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const f = JSON.parse(fs.readFileSync(root + "public/world/features.json", "utf8"));
const world = { features: f, heightAt: () => 0, isOnRoad: () => true };
const bodies = [];
const npcs = {
  traffic: { props: [], solids: [], herd: [], gates: [], fixed: [], carFoot: () => null, kindFootprint: () => [1.28, 6.5, 6.1] },
  bodies,
  bodiesNear: bodiesNear(bodies),
  bubbles: { say() {} },
  rideDeer: { anyNear: () => false, makeWay: () => false },
};
const s = {
  player: { x: 1e6, y: 0, z: 1e6, yaw: 0, vx: 0, vy: 0, vz: 0, speed: 0, mode: "walk", grounded: true },
  interior: null,
  blackout: false,
  brawl: null,
  stats: { hasLiftPass: true, money: 0, intox: 0, fun: 0 },
};
const bus = new BusLine({ world, npcs, net: null, getState: () => s, toast() {}, tour: null });
let T = 1_000_000;
bus.clock = () => T;
const frames = (n, dt = 1 / 60) => {
  for (let k = 0; k < n; k++) {
    T += dt;
    bus.update(dt, s);
    bus.tick(s);
  }
};
const stall = (sec) => {
  T += sec;
  bus.update(0.1, s);
  bus.tick(s);
};
const worst = () => {
  const L = bus.route;
  let w = 0;
  bus.coaches.forEach((c, i) => {
    const r = timetable(L, T + (i * L.cycle) / bus.coaches.length);
    let d = Math.abs((((c.s % L.total) + L.total) % L.total) - r.s);
    d = Math.min(d, L.total - d);
    w = Math.max(w, d);
  });
  return w;
};

frames(300);
ok(!!bus.route, "the line is built");
ok(worst() < 0.5, `on the timetable after 5 s of frames (worst ${worst().toFixed(2)} m)`);
for (const sec of [0.4, 2, 30]) {
  stall(sec);
  const w0 = worst();
  frames(60);
  const w1 = worst();
  ok(w0 < 0.5 && w1 < 0.5, `a ${sec} s stall: every coach where the timetable has it (${w0.toFixed(2)} m, a second later ${w1.toFixed(2)} m)`);
  ok(
    bus.coaches.every((c) => c.onTime),
    `a ${sec} s stall: every coach still on time`,
  );
}

T -= 0.5;
frames(1);
ok(
  bus.coaches.every((c) => c.v === 0 || c.onTime),
  "the clock half a second back: the coaches wait for it",
);
frames(120);
ok(worst() < 0.5 && bus.coaches.every((c) => c.onTime), `and are on the timetable again (worst ${worst().toFixed(2)} m)`);
for (const sec of [30, 120]) {
  stall(-sec);
  ok(worst() < 0.5 && bus.coaches.every((c) => c.onTime), `the clock ${sec} s back: every coach on the timetable (worst ${worst().toFixed(2)} m)`);
  frames(60);
}

const L = bus.route;
const o = [0, 0, 0, 0];
let found = null;
for (let tries = 0; tries < 400 && !found; tries++) {
  frames(30, 0.5);
  const c = bus.coaches[0];
  const after = timetable(L, T + 30).s;
  let ahead = after - (((c.s % L.total) + L.total) % L.total);
  if (ahead < 0) ahead += L.total;
  if (ahead > 80 && ahead < 600) found = { s0: c.s, mid: c.s + ahead / 2 };
}
ok(!!found, "found a stretch a coach covers in 30 s");
if (found) {
  pathAt(L.pts, L.cum, ((found.mid % L.total) + L.total) % L.total, o);
  s.player.x = o[0];
  s.player.z = o[1];
  stall(30);
  const c = bus.coaches[0];
  ok(c.s < found.mid - 6.5 && c.s >= found.s0, `the coach stops short of a player in its lane (${(found.mid - c.s).toFixed(1)} m before them)`);
  ok(!c.onTime, "and is behind its timetable");
  s.player.x = s.player.z = 1e6;
  const before = c.s;
  frames(600);
  ok(c.s > before + 20, `once the lane is clear it drives on (${(c.s - before).toFixed(0)} m in 10 s)`);
  stall(5);
  ok(worst() < 0.5, "a later gap puts it back on the timetable");
}

{
  const c = bus.coaches[0];
  const herd = npcs.traffic.herd;
  let tail = c.s + 60,
    nearest = 99,
    jump = 0;
  for (let k = 0; k < 150 * 20; k++) {
    tail += 0.05;
    for (let i = 0; i < 6; i++) {
      pathAt(L.pts, L.cum, (((tail + i * 3.5) % L.total) + L.total) % L.total, o);
      herd[i * 2] = o[0];
      herd[i * 2 + 1] = o[1];
    }
    s.player.x = c.x + 40;
    s.player.z = c.z;
    const from = c.s;
    frames(1, 0.05);
    jump = Math.max(jump, c.s - from);
    nearest = Math.min(nearest, tail - c.s - 6.5);
  }
  ok(nearest > 0.5, `the coach stays behind a herd in its lane (nearest ${nearest.toFixed(1)} m)`);
  ok(tail - c.s < 40, "and follows it");
  herd.length = 0;
  const freed = c.s;
  for (let k = 0; k < 200; k++) {
    const from = c.s;
    frames(1, 0.05);
    jump = Math.max(jump, c.s - from);
  }
  ok(c.s > freed + 20, `then drives on (${(c.s - freed).toFixed(0)} m in 10 s)`);
  ok(jump < 1, `without jumping ahead in front of the player, ${worst().toFixed(0)} m behind its timetable`);
  ok(worst() > 400, "although it is far behind");
  s.player.x = s.player.z = 1e6;
  frames(1);
  ok(worst() < 0.5, "it catches up once nobody is near");
}

{
  const c = bus.coaches[1];
  frames(10);
  bus.ride = { ci: 1, seat: 0, want: true, slept: false, lastDoor: c.door, bx: 0, bz: 0, t: 0 };
  frames(1);
  const from = c.s;
  const firstAfter = L.stops.find((q) => q.s > (((from % L.total) + L.total) % L.total) + 1) ?? L.stops[0];
  if (bus.ride) stall(240);
  ok(bus.ride === null, "the rider is off the coach after a long gap");
  const d = Math.hypot(s.player.x - firstAfter.wx, s.player.z - firstAfter.wz);
  ok(d < 1, `at the first stop the coach passed (${firstAfter.name}, ${d.toFixed(1)} m from where people wait)`);
}

{
  const c0 = bus.coaches[0];
  const ids = [1, 15, 29];
  const seats = {};
  for (const me of ids) {
    const map = new Map();
    for (const id of ids) if (id !== me) map.set(id, { id, cur: { x: c0.x + 1, z: c0.z, mode: "walk", interior: "", vcol: JOIN_TAG | JK.bus } });
    const view = new BusLine({
      world,
      npcs: { ...npcs, traffic: { ...npcs.traffic, props: [] } },
      net: { selfId: me, client: { isOnline: false }, remotes: { map } },
      getState: () => s,
      toast() {},
      tour: null,
    });
    view.clock = () => T;
    view.update(1 / 60, s);
    const vc = view.coaches[0];
    for (const r of map.values()) r.cur = { x: vc.x + 1, z: vc.z, mode: "walk", interior: "", vcol: JOIN_TAG | JK.bus };
    view.ride = { ci: 0, seat: 0, want: false, slept: false, lastDoor: -1, bx: 0, bz: 0, t: 0 };
    seats[me] = ids.map((id) => view.seatOf(id, vc)).join();
  }
  const all = Object.values(seats);
  ok(new Set(all[0].split(",")).size === 3, `three riders, three seats (${all[0]})`);
  ok(
    all.every((v) => v === all[0]),
    `every client seats them alike (${all.join(" | ")})`,
  );
}

{
  const BLUE = 0x1f5fd1;
  const friend = { id: 2, cur: null };
  const net = { selfId: 1, client: { isOnline: true }, remotes: { list: [friend], map: new Map([[2, friend]]) } };
  const view = new BusLine({ world, npcs: { ...npcs, traffic: { ...npcs.traffic, props: [] } }, net, getState: () => s, toast() {}, tour: null });
  view.clock = () => T;
  view.update(1 / 60, s);
  const c = view.coaches[0];
  const ahead = (cur) => {
    friend.cur = { x: c.x - Math.sin(c.yaw) * 15, z: c.z - Math.cos(c.yaw) * 15, interior: "", ...cur };
    return view.freeAhead(c, s);
  };
  const free = ahead({ mode: "walk", vcol: JOIN_TAG | JK.bus });
  ok(free > 50, `the bus does not stop for a friend sitting in it (${free.toFixed(1)} m free)`);
  ok(ahead({ mode: "walk", vcol: JOIN_TAG | JK.coach }) > 50 && ahead({ mode: "ski", vcol: JOIN_TAG | JK.bus }) > 50, "nor for one in the tour coach");
  const red = ahead({ mode: "drive", vcol: 0xd12a2a });
  const blue = ahead({ mode: "drive", vcol: BLUE });
  ok(red < 15 && blue === red, `it stops for a friend's blue car as for a red one (${blue.toFixed(1)} and ${red.toFixed(1)} m)`);
  ok(!view.takenSeats(friend.cur.x, friend.cur.z).size, "and a blue car takes no seat in the coach");
  const alone = view.seatOf(17, c);
  friend.cur = { x: c.x, z: c.z, interior: "", mode: "drive", vcol: BLUE };
  friend.id = 3;
  ok(view.seatOf(17, c) === alone, "nor on the bus");
  friend.cur.mode = "walk";
  friend.cur.vcol = JOIN_TAG | JK.bus;
  ok(view.seatOf(17, c) !== alone, "where a friend who rides does take one");
}

{
  const player = (p, over = {}) => ({ ...s, player: { ...s.player, x: p.x, z: p.z }, ...over });
  const away = player({ x: 1e6, z: 1e6 });
  const along = (at) => {
    pathAt(L.pts, L.cum, ((at % L.total) + L.total) % L.total, o);
    return { x: o[0], z: o[1] };
  };
  const beside = (at) => {
    const p = along(at);
    return { x: p.x - o[3] * 9, z: p.z + o[2] * 9 };
  };
  const late = (metres = 600, others = []) => {
    const net = { selfId: 1, client: { isOnline: false }, remotes: { list: others, map: new Map() } };
    const view = new BusLine({ world, npcs: { ...npcs, traffic: { ...npcs.traffic, props: [] } }, net, getState: () => away, toast() {}, tour: null });
    view.clock = () => T;
    view.update(1 / 60, away);
    const c = view.coaches[0];
    const target = c.s;
    c.s -= metres;
    c.onTime = false;
    view.pose(c);
    return { view, c, from: c.s, target };
  };
  const step = ({ view }, st, dt = 1 / 60) => {
    T += dt;
    view.update(dt, st);
  };
  const jumped = (q, st = away) => {
    const before = q.c.s;
    step(q, st);
    return q.c.s - before;
  };

  ok(jumped(late()) > 590, "a late coach nobody is near goes back to its timetable");
  let q = late();
  ok(jumped(q, player(beside(q.from + 100))) < 1, "one near the player does not vanish");
  q = late();
  const gain = jumped(q, player(beside(q.target)));
  ok(gain > 100 && gain < 400, `nor does it appear beside the player: it lands short of them (${gain.toFixed(0)} of 600 m)`);
  q = late();
  ok(jumped(q, player(beside(q.target), { interior: { id: "x" } })) > 590, "a player indoors does not hold it back");
  q = late(600, [{ id: 2, cur: null }]);
  q.view.o.net.remotes.list[0].cur = { ...along(q.from + 300), interior: "", mode: "walk", vcol: 0 };
  const short = jumped(q);
  ok(short > 250 && short < 295, `it stops short of a friend in its lane (${short.toFixed(0)} m on)`);

  q = late();
  q.c.blockedT = 60;
  const near = player(beside(q.from + 20));
  ok(jumped(q, near) < 1, "a held-up coach stays where the player sees it");
  q.c.blockedT = 91;
  ok(jumped(q, near) > 500, "until it has stood there for a minute and a half");

  q = late();
  q.view.ride = { ci: 0, seat: 0, want: false, slept: false, lastDoor: -1, bx: 0, bz: 0, t: 0 };
  ok(jumped(q, player(along(q.from))) < 1, "a passenger's coach does not jump");
  step(q, player(along(q.from)), 5);
  ok(q.c.s - q.from < 20, "not even when their page stalls for some seconds");

  let served = 0,
    tries = 0,
    leap = 0;
  for (const metres of [450, 700, 1500])
    for (const st of L.stops) {
      q = late(metres);
      q.c.s = Math.floor(q.c.s / L.total) * L.total + st.s - 300;
      if (q.c.s > q.target - 400) q.c.s -= L.total;
      const at = player({ x: st.wx, z: st.wz });
      const j = L.stops.indexOf(st);
      const passed = q.c.s + 330;
      let open = false;
      tries++;
      for (let t = 0; t < 1400 && !open && q.c.s < passed; t += 0.1) {
        const before = q.c.s;
        step(q, at, 0.1);
        if (q.c.s - before > 5) leap = Math.max(leap, Math.hypot(q.c.x - st.wx, q.c.z - st.wz) < 200 ? 1 : 0);
        open = q.c.door === j;
      }
      if (open) served++;
    }
  ok(served === tries, `a late coach still opens its doors where the player waits (${served} of ${tries})`);
  ok(!leap, "and drives up to the stop instead of appearing there");
}

{
  const away = { ...s, player: { ...s.player, x: 1e6, z: 1e6 } };
  const pair = (at0, at1, held, secs, someone) => {
    const view = new BusLine({ world, npcs: { ...npcs, traffic: { ...npcs.traffic, props: [] } }, net: null, getState: () => away, toast() {}, tour: null });
    view.clock = () => T;
    view.update(1 / 60, away);
    view.landing = (c) => c.s;
    const [a, b, other] = view.coaches;
    const base = Math.floor(a.s / L.total) * L.total - 2 * L.total;
    a.s = base + at0;
    b.s = base + at1;
    a.onTime = b.onTime = false;
    a.v = b.v = 0;
    if (held) b.hit = 1e9;
    npcs.bodies.length = 0;
    if (someone) {
      view.pose(b);
      npcs.bodies.push({ x: b.x - Math.sin(b.yaw) * 9, z: b.z - Math.cos(b.yaw) * 9, yaw: 0, r: 0.3, role: null });
    }
    let overlap = 0;
    for (let t = 0; t < secs; t += 0.05) {
      T += 0.05;
      view.update(0.05, away);
      other.prop.active = false;
      const inside = [-5, 0, 5].some((u) =>
        [-5, 0, 5].some((w) => Math.hypot(a.x - Math.sin(a.yaw) * u - b.x + Math.sin(b.yaw) * w, a.z - Math.cos(a.yaw) * u - b.z + Math.cos(b.yaw) * w) < 2),
      );
      if (inside) overlap += 0.05;
    }
    return { overlap, a: a.s - base - at0, b: b.s - base - at1 };
  };
  for (const [from, held] of [
    [1570, 3732],
    [3680, 1628],
    [750, 3724],
    [380, 4112],
  ]) {
    const r = pair(from, held, true, 60);
    ok(r.overlap === 0, `a coach stops for one that stands across the junction ahead (${from} and ${held}: ${r.overlap.toFixed(1)} s in it)`);
  }
  for (const [from, held] of [
    [1570, 3732],
    [3680, 1628],
    [750, 3724],
    [380, 4112],
  ]) {
    const r = pair(from, held, false, 60, true);
    ok(r.overlap === 0 && r.b < 3, `and for one that somebody holds up there (${from} and ${held}: ${r.overlap.toFixed(1)} s in it)`);
  }
  npcs.bodies.length = 0;
  const behind = pair(1700, 1760, true, 40);
  ok(behind.overlap === 0 && behind.a < 60, "and behind one on its own way");
  let stuck = 0,
    n = 0;
  for (let at = 3399; at <= 3423; at += 4) {
    const r = pair(1767, at, false, 120);
    n++;
    if (r.a < 200 || r.b < 200) stuck++;
  }
  ok(!stuck, `two that meet at the bend by Hullu Poro both get through (${n - stuck} of ${n})`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
