import { build } from "./helpers/build.mjs";
import { questNet } from "./helpers/questNet.mjs";

const saved = new Map();
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };

const out = await build({
  stdin: {
    contents: `export * from "./src/huskyrun/sim.ts"; export { Path } from "./src/events/path.ts"; export * from "./src/huskyrun/proto.ts"; export * from "./src/huskyrun/share.ts"; export * from "./src/net/witness.ts"; export { HuskyRunGlue, freeHands } from "./src/huskyrun/husky.late.feature.ts"; export { TeamWay } from "./src/npc/teamWay.ts"; export { validQuest } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const LEN = 180;
let smooth = true,
  slows = true,
  prev = 0,
  prevV = Infinity;
for (let t = 0; t <= LEN; t += 0.25) {
  const d = M.runDistance(t, LEN);
  const v = M.runSpeed(t, LEN);
  if (d < prev - 1e-9 || d - prev > M.V_START * 0.25 + 1e-6) smooth = false;
  if (v > prevV + 1e-9) slows = false;
  prev = d;
  prevV = v;
}
ok(smooth, "the leader's distance only grows, never faster than the top speed");
ok(slows, "the team only ever slows down");
ok(M.runSpeed(0, LEN) === M.V_START && M.runSpeed(LEN, LEN) === 0, "it starts flat out and stands still at the end");
ok(M.runSpeed(120, LEN) <= M.V_TIRED + 1e-9 && M.runSpeed(120, LEN) > 3, "once tired a person on foot can catch it (3.2 m/s)");

const road = new M.Path([
  [0, 0],
  [1000, 0],
]);
const o = [0, 0, 0, 0];
let inside = true,
  turns = false,
  headOk = true,
  startOk = true,
  bounds = true;
M.dogAt(road, 500, 0, LEN, 0, o);
startOk = Math.abs(o[0] - 500) < 1e-9 && o[2] === 1;
let lastDir = 1;
for (let t = 0; t <= LEN; t += 0.25) {
  for (let i = 0; i < M.TEAM_SIZE; i++) {
    M.dogAt(road, 500, t, LEN, i, o);
    if (Math.abs(Math.hypot(o[2], o[3]) - 1) > 1e-9) headOk = false;
    if (o[0] < 500 - M.RUN_REACH - 1e-6 || o[0] > 500 + M.RUN_REACH + 1e-6) bounds = false;
    if (Math.abs(M.turnNear(road, 500, M.runDistance(t, LEN))) > 40 && Math.abs(o[1]) > 0.6) inside = false;
  }
  M.dogAt(road, 500, t, LEN, 0, o);
  if (Math.sign(o[2]) !== lastDir) turns = true;
  lastDir = Math.sign(o[2]);
}
ok(startOk, "the leader starts at the stop heading up the road");
ok(headOk, "every dog has a unit heading");
ok(bounds, `the team stays within ${M.RUN_REACH} m of the stop`);
ok(inside, "the dogs run side by side within about half a metre of the road line");
ok(turns, "the team turns round at the end of its stretch");

for (const lean of [0, -M.LEAN_MOST_M, 1.95]) {
  const team = Array.from({ length: M.TEAM_SIZE }, () => [0, 0, 0, 0]);
  const sled = [0, 0, 0, 0];
  const SLED = { nose: 1.42, rear: 1.17, half: 0.28 };
  let dogs = Infinity,
    bySled = Infinity,
    leap = 0,
    astray = 0,
    off = 0,
    was = null;
  for (let d = 0; d < 1400; d += 0.1) {
    team.forEach((at, i) => M.dogAtDist(road, 500, d, i, at, lean));
    M.sledAt(road, 500, d, sled, lean);
    team.forEach((a, i) => {
      for (const b of team.slice(0, i)) dogs = Math.min(dogs, Math.hypot(a[0] - b[0], a[1] - b[1]));
      for (const e of [-0.55, 0, 0.45]) {
        const x = a[0] + a[2] * e - sled[0],
          z = a[1] + a[3] * e - sled[1];
        const along = x * sled[2] + z * sled[3],
          side = Math.abs(z * sled[2] - x * sled[3]);
        bySled = Math.min(bySled, Math.hypot(Math.max(0, along - SLED.nose, -SLED.rear - along), Math.max(0, side - SLED.half)));
      }
      off = Math.max(off, Math.abs(a[1]));
      if (!was) return;
      const dx = a[0] - was[i][0],
        dz = a[1] - was[i][1],
        step = Math.hypot(dx, dz);
      leap = Math.max(leap, step);
      astray = Math.max(astray, 1 - (dx * a[2] + dz * a[3]) / step);
    });
    was = team.map((a) => [...a]);
  }
  ok(dogs > 0.7, `moved over by ${lean} m, no dog runs through another, turning or not (${dogs.toFixed(2)} m apart)`);
  ok(bySled > 0.1, `nor does the sled go through a dog (${bySled.toFixed(2)} m)`);
  ok(leap < 0.11 && astray < 0.02, "every dog runs the way it looks, without a leap");
  ok(off < 3.8, `and stays on the road (${off.toFixed(2)} m from its middle)`);
}

{
  let apart = 0,
    slowest = 1,
    even = true;
  for (let d = 0; d < 1400; d += 0.5) {
    const m = (d + M.RUN_REACH) % (4 * M.RUN_REACH);
    const before = 500 - M.RUN_REACH + Math.min(m, 4 * M.RUN_REACH - m);
    M.dogAtDist(road, 500, d, 0, o);
    apart = Math.max(apart, Math.abs(o[0] - before));
    const pace = (M.trackOf(road, 500, d + 0.01) - M.trackOf(road, 500, d - 0.01)) / 0.02;
    if (Math.abs(pace - M.paceAt(road, 500, d)) > 1e-3) even = false;
    slowest = Math.min(slowest, pace);
  }
  ok(apart < 21, `a friend whose version turns on the spot sees the leader at most ${apart.toFixed(1)} m away`);
  ok(even && slowest > 0.5, "the team slows down for a turn, and the legs know how much");
}

// a short road clamps the stretch instead of running off it
const short = new M.Path([
  [0, 0],
  [60, 0],
]);
let onRoad = true;
for (let t = 0; t <= LEN; t += 0.5) {
  M.dogAt(short, 30, t, LEN, 3, o);
  if (o[0] < -1e-6 || o[0] > 60 + 1e-6) onRoad = false;
}
ok(onRoad, "on a short road the team stays on it");

M.dogAt(road, 500, 5, LEN, 0, o);
const lead = o[0];
M.dogAt(road, 500, 5, LEN, 4, o);
ok(o[0] < lead, "later rows run behind the leader");

// happenings are timed in game minutes: one real second is 0.5 of them, and the team must still cover V_START m in it
ok(M.realSecs(0.5) === 1 && M.realSecs(180) === 360, "a game minute is two real seconds (TIME_SCALE 0.5)");
M.dogAt(road, 500, M.realSecs(0), M.realSecs(180), 0, o);
const x0 = o[0];
M.dogAt(road, 500, M.realSecs(0.5), M.realSecs(180), 0, o);
ok(Math.abs(o[0] - x0 - M.V_START) < 0.5, "in one real second the leader runs about V_START metres, whatever the day length");

let gapOk = M.musherGap(0) === M.MUSHER_START && Math.abs(M.musherGap(M.MUSHER_ARRIVE_SECS) - M.MUSHER_HOLD) < 1e-9;
for (let c = 0.1; c <= M.MUSHER_ARRIVE_SECS; c += 0.1) if (M.musherGap(c) > M.musherGap(c - 0.1) + 1e-9) gapOk = false;
ok(gapOk, "the musher's gap to the sled only closes, from her start to the hold spot");
let driveOk = M.driveAway(0).dist === 0;
for (let u = 0.1; u <= M.MUSHER_DRIVE_SECS; u += 0.1) {
  const a = M.driveAway(u - 0.1),
    b = M.driveAway(u);
  if (b.dist < a.dist || b.speed < a.speed - 1e-9 || Math.abs(b.dist - a.dist - b.speed * 0.1) > 1.2) driveOk = false;
}
ok(driveOk, "driving off starts from rest and only speeds up, without jumps");
M.dogAt(road, 500, 20, LEN, 2, o);
const viaT = [o[0], o[1]];
M.dogAtDist(road, 500, M.runDistance(20, LEN), 2, o);
ok(o[0] === viaT[0] && o[1] === viaT[1], "dogAtDist is dogAt for the distance run at that time");

const pay = (chased, teamSpeed, approachSpeed) => M.calmPay({ chased, teamSpeed, approachSpeed });
const floor = pay(0, M.V_TIRED, 9);
const ceil = pay(5000, M.V_START, 0);
ok(floor === M.PAY_BASE, "a team calmed with no chase, tired, by someone charging in pays only the base");
ok(ceil === M.PAY_BASE + M.PAY_CHASE_MAX + M.PAY_FAST_MAX + M.PAY_GENTLE_MAX, "the pay is capped at base plus every bonus");
ok(pay(400, 5, 2) > pay(100, 5, 2), "a longer chase pays more");
ok(pay(300, 8, 2) > pay(300, 4, 2), "calming a faster team pays more");
ok(pay(300, 5, 1) > pay(300, 5, 6), "walking up gently pays more than charging in");
ok(floor < 40 && ceil > 40, "the old flat 40 now sits between the worst and best outcomes");

ok(M.helperPay(0, M.V_START) === 0 && M.helperPay(M.HELP_MIN_M - 1, M.V_START) === 0, "a bystander who did not chase is not paid");
ok(M.helperPay(M.HELP_MIN_M, M.V_TIRED) > 0 && M.helperPay(600, 7) > M.helperPay(200, 7), "a helper is paid for the chase");
ok(
  [100, 400, 900, 5000].every((c) => [M.V_TIRED, 6, M.V_START].every((v) => M.helperPay(c, v) < pay(c, v, 9))),
  "for the same chase the one who calms the dogs always earns more than a helper",
);

ok(M.validHusky("done", [600, 12345]) && M.validHusky("done", [0, 0]), "a catch is relayed");
ok(!M.validHusky("prog", [600, 1]) && !M.validHusky("done", [600]) && !M.validHusky("done", [600, 1, 2]), "other ops and wrong lengths are refused");
ok(
  [
    [-1, 5],
    [1.5, 5],
    ["600", 5],
    [600, -1],
    [600, 0.5],
    [600, 1e7],
    [600, "x"],
  ].every((d) => !M.validHusky("done", d)),
  "values out of range or of another type are refused",
);
const relayed = M.validQuest("done", M.HUSKY_QID, [624288, 12345]);
ok(relayed?.data[0] === 624288 && relayed.data[1] === 12345, "a server that does not know the message still relays it unchanged");
ok(!M.validHusky("done", M.validQuest("done", M.HUSKY_QID, [898_974_459, 1]).data), "a number the relay clamped is refused, not taken for a team");

{
  const heard = [];
  const net = { selfId: 3, ...questNet() };
  const stop = M.listenForCatches(net, (...m) => heard.push(m));
  net.hearQuest(4, "Aino", "done", M.HUSKY_QID, [624288, 500]);
  ok(String(heard) === "4,Aino,624288,500", "a friend's catch is heard");
  net.hearQuest(3, "Me", "done", M.HUSKY_QID, [624288, 500]);
  net.hearQuest(4, "Aino", "done", M.HUSKY_QID, [624288]);
  ok(heard.length === 1, "my own echo and malformed messages are ignored");
  stop();
  net.hearQuest(4, "Aino", "done", M.HUSKY_QID, [624288, 500]);
  ok(heard.length === 1, "disposing stops listening");
}

{
  const n = new M.CatchNews();
  ok(n.outgoing(1, 610) === null, "nothing to tell before a catch");
  n.tell(600, 500, 780);
  ok(String(n.outgoing(0.016, 610)) === "600,500", "a catch is told at once");
  ok(n.outgoing(1, 611) === null && n.outgoing(M.REPEAT_SECS, 615) !== null, "and again every few seconds for late joiners");
  n.unsent();
  ok(n.outgoing(0.5, 616) === null && n.outgoing(0.6, 616) !== null, "one the relay refused is retried soon");
  ok(n.outgoing(99, 780) === null && n.outgoing(99, 700) === null, "it stops when the happening ends");
}

{
  const WORLD_DAY = 624288;
  const trip = (tripDay) => {
    const start = (tripDay - 1) * 1440 + 660;
    return { id: `${WORLD_DAY}:husky:0`, kind: "husky", start, end: start + 180, wofs: (WORLD_DAY - tripDay) * 1440 };
  };
  const relay = (m) => M.validQuest("done", M.HUSKY_QID, m).data;
  const mk = (tripDay = 2, keep = false) => {
    if (!keep) saved.clear();
    const h = trip(tripDay);
    const c = { h, time: h.start, shown: null, hidden: false, active: h };
    const lead = { x: 0, z: 0 };
    const view = {
      lead,
      dist: 0,
      lean: 0,
      sled: { position: { x: 0, y: 0, z: 0 }, rotation: { y: 0 } },
      group: { visible: true },
      hide() {
        c.hidden = true;
      },
      show(r, stop, dist, speed) {
        c.hidden = false;
        c.shown = { dist, speed };
        view.dist = dist;
        M.dogAtDist(r, stop, dist, 0, o);
        lead.x = o[0];
        lead.z = o[1];
        M.sledAt(r, stop, dist, o);
        Object.assign(view.sled.position, { x: o[0], z: o[1] });
        view.sled.rotation.y = Math.atan2(-o[2], -o[3]) + M.sledSway(dist, speed);
      },
    };
    const glue = new M.HuskyRunGlue(view, {
      active: () => c.active,
      road: () => road,
      stop: () => 500,
      time: () => c.time,
      others: (seen) => c.others?.forEach(([id, at]) => seen(id, ...at(lead))),
    });
    const run = (secs, x, z) => {
      for (let i = 0; i < secs * 10; i++) {
        c.time += 0.1 * 0.5;
        glue.update(c.time, x(c.time), z ?? 0);
      }
    };
    return { glue, c, run, lead, view };
  };
  const chaser = (lead) => {
    let x = 500;
    return () => (x += Math.sign(lead.x - x) * 0.4);
  };

  const seen = mk();
  const held = (secs) => {
    seen.c.time = seen.c.h.start + secs * 0.5;
    seen.glue.update(seen.c.time, 0, 0);
    const traffic = { herd: [], gates: [], team: new M.TeamWay() };
    seen.glue.holdTraffic(traffic);
    return traffic.herd.length + traffic.gates.length;
  };
  ok(held(5) === 0 && held(19) > 4, "traffic waits for a team that turns, not for one that runs along the road");
  seen.view.group.visible = false;
  ok(held(19) === 0, "nor for one that nobody sees");

  const a = mk();
  a.run(40, chaser(a.lead));
  ok(a.glue.calm() >= M.PAY_BASE, "the catcher is paid");
  const [day, at] = relay(a.glue.news.outgoing(0, a.c.time));
  ok(M.validHusky("done", [day, at]) && day === WORLD_DAY, "the catch survives the relay with a real world day");
  const paidOnce = a.glue.calm();
  ok(paidOnce === 0, "the catcher cannot calm the same team twice");

  const b = mk(9);
  b.run(40, chaser(b.lead));
  ok(b.glue.heard(4, day + 1, at) === 0 && b.glue.calmedAt < 0, "a catch of another team is ignored");
  ok(b.glue.heard(4, day, 100 * 100) === 0 && b.glue.calmedAt < 0, "a catch from the future is ignored");
  const eur = b.glue.heard(4, day, at);
  ok(eur > 0, "a friend who chased the team is paid when someone else calms it");
  ok(b.glue.heard(4, day, at) === 0, "hearing it again pays nothing more");
  ok(!b.glue.canCalm(b.lead.x, b.lead.z) && b.glue.calm() === 0, "nobody can calm it again");
  ok(b.glue.news.outgoing(9, b.c.time) === null, "only the catcher tells the room");
  a.run(1, () => 0);
  b.run(1, () => 0);
  ok(Math.abs(a.c.shown.dist - b.c.shown.dist) < 0.2 && b.c.shown.speed === 0, "both see the team stand at the same spot");
  b.run(M.MUSHER_TOTAL_SECS + 1, () => 0);
  ok(b.c.hidden && b.glue.live === null, "the friend sees the musher take the team away");
  ok([...saved.values()].includes(b.c.h.id), "a reload keeps the friend's team gone");

  {
    const w = mk();
    w.run(40, chaser(w.lead));
    w.glue.calm();
    const m = w.glue.musher;
    const acts = [];
    let [off, leap, was] = [0, 0, null];
    for (let t = 0; t < M.MUSHER_TOTAL_SECS - M.MUSHER_FADE_SECS; t += 0.1) {
      w.run(0.1, () => 0);
      if (acts.at(-1) !== m.act) acts.push(m.act);
      const { position: p, rotation: r } = w.view.sled;
      if (m.act === "ride") {
        const [dx, dz] = [m.x - p.x, m.z - p.z];
        const back = dx * Math.sin(r.y) + dz * Math.cos(r.y);
        const side = dx * Math.cos(r.y) - dz * Math.sin(r.y);
        off = Math.max(off, Math.abs(back - 0.95), Math.abs(side), Math.abs(m.yaw - r.y), 1 - m.aboard);
      }
      if (was) leap = Math.max(leap, Math.hypot(m.x - was[0], m.z - was[1]));
      was = [m.x, m.z];
    }
    ok(acts.join() === "walk,wave,walk,ride", `the musher comes, waves, steps up and rides (${acts})`);
    ok(off < 1e-6, `on the runners all the way, also when the sled swings (${off.toFixed(3)} m off)`);
    ok(leap < 1, `without a leap (${leap.toFixed(2)} m in a tenth of a second)`);
  }

  const far = mk();
  far.run(40, chaser(far.lead));
  far.run(1, () => 5000);
  ok(far.glue.heard(4, day, at) === 0 && far.glue.calmedAt >= 0, "someone who chased but went far away is not paid, but the run ends for them too");

  const late = mk();
  late.run(120, () => 5000);
  late.glue.heard(4, day, at);
  late.run(0.1, () => 5000);
  ok(late.c.hidden, "a player who joins after the handover does not find the team loose");

  const p = mk();
  const q = mk();
  p.run(40, () => 0);
  q.run(41, () => 0);
  p.glue.calm();
  q.glue.calm();
  const earlier = p.glue.calmedAt;
  const np = p.glue.news.outgoing(0, 0);
  const nq = q.glue.news.outgoing(0, 0);
  p.glue.heard(4, ...nq);
  q.glue.heard(4, ...np);
  ok(Math.abs(p.glue.calmedAt - earlier) < 0.01 && Math.abs(q.glue.calmedAt - earlier) < 0.01, "two catches at the same moment settle on the earlier one");

  const w = mk();
  let paces = 0;
  w.run(150, () => 500 + 4 * Math.sin((paces += 0.1)));
  ok(w.glue.heard(4, day, at) === 0, "someone pottering about on the same road is not paid as a chaser");

  const drop = mk();
  drop.run(40, chaser(drop.lead));
  drop.c.active = null;
  drop.run(1, () => 0);
  drop.c.active = drop.c.h;
  drop.run(0.2, () => drop.lead.x);
  ok(drop.glue.heard(4, day, at) > 0, "a short disconnect does not lose the chase");

  const flip = mk();
  flip.run(40, chaser(flip.lead));
  flip.glue.calm();
  flip.c.active = { ...flip.c.h, id: "2:husky:0", wofs: 0 };
  flip.run(1, () => 0);
  flip.c.active = flip.c.h;
  flip.run(1, () => 0);
  ok(flip.glue.calm() === 0, "a disconnect during the handover does not bring the team back to be paid for again");

  const first = mk();
  first.run(40, chaser(first.lead));
  first.glue.calm();
  const told = String(first.glue.news.outgoing(0, first.c.time));
  const again = mk(2, true);
  again.run(42, () => 0);
  ok(String(again.glue.news.outgoing(0, again.c.time)) === told, "the catcher keeps telling the room after a reload");

  const liar = mk();
  liar.c.others = [
    [4, () => [500, 400]],
    [5, (l) => [l.x + 3, l.z]],
  ];
  liar.run(40, () => 0);
  const nowCs = Math.round((liar.c.time - liar.c.h.start) * 2 * 100);
  liar.glue.heard(4, WORLD_DAY, nowCs);
  liar.glue.heard(4, WORLD_DAY, nowCs - 2000);
  liar.glue.heard(4, WORLD_DAY, 100);
  ok(liar.glue.calmedAt < 0, "a catch by someone seen far from the dogs all along is not believed, also when it is backdated");
  liar.glue.heard(5, WORLD_DAY, nowCs);
  ok(liar.glue.calmedAt >= 0, "one by the player beside the dogs is");

  const joined = mk();
  joined.c.time += 10;
  joined.c.others = [[4, () => [500, 400]]];
  joined.run(10, () => 0);
  joined.glue.heard(4, WORLD_DAY, 100);
  ok(joined.glue.calmedAt >= 0, "who came in the middle believes a catch from before");

  const left = mk();
  let gone = false;
  left.c.others = [[4, (l) => (gone ? [l.x + 900, 0] : [l.x + 3, l.z])]];
  left.run(30, () => 0);
  const caughtCs = Math.round((left.c.time - left.c.h.start) * 2 * 100);
  gone = true;
  left.run(30, () => 0);
  left.glue.heard(4, WORLD_DAY, caughtCs);
  ok(left.glue.calmedAt >= 0, "a catcher who has left the dogs since then is still believed");

  const cut = mk();
  let back = false;
  cut.c.others = [[4, () => (back ? [500, 900] : [500, 400])]];
  cut.run(30, () => 0);
  back = true;
  cut.run(10, () => 0);
  cut.glue.heard(4, WORLD_DAY, 2900);
  ok(cut.glue.calmedAt >= 0, "a player who was out of sight during the catch, back from a lost connection, is believed");

  const two = mk();
  const home = two.c.h;
  const calmHere = () => {
    two.run(5, () => 0);
    const paid = two.glue.calm();
    two.run(M.MUSHER_TOTAL_SECS + 1, () => 0);
    return paid;
  };
  ok(calmHere() > 0, "the online team is calmed");
  two.c.active = { ...home, id: "2:husky:0", wofs: 0 };
  ok(calmHere() > 0, "so is the offline one");
  two.c.active = home;
  ok(calmHere() === 0 && two.c.hidden, "back online the first team stays gone");
  ok(two.glue.news.outgoing(0, two.c.time)?.[0] === WORLD_DAY, "and the catcher goes on telling the online room about it");
  const reload = mk(2, true);
  reload.run(5, () => 0);
  ok(reload.glue.calm() === 0 && reload.c.hidden, "also after a reload");
  reload.c.active = { ...home, id: "2:husky:0", wofs: 0 };
  reload.run(1, () => 0);
  ok(reload.c.hidden, "and so does the second");

  const away = mk(2, true);
  away.c.active = { ...home, id: "2:husky:0", wofs: 0 };
  away.run(2, () => 0);
  away.c.active = home;
  away.run(1, () => 0);
  ok(away.glue.news.outgoing(0, away.c.time)?.[0] === WORLD_DAY, "a reload by way of the offline day still tells the online room");
  const before = away.c.time;
  away.c.time = home.end + 60;
  away.c.active = null;
  away.run(1, () => 0);
  away.glue.news.outgoing(0, away.c.time);
  away.c.time = before;
  away.c.active = home;
  away.run(1, () => 0);
  ok(away.glue.news.outgoing(0, away.c.time)?.[0] === WORLD_DAY, "so does a catcher who skipped time offline and came back");

  const hid = mk();
  hid.c.others = [[4, () => [500, 400]]];
  hid.run(30, () => 0);
  hid.c.time += 5;
  hid.run(5, () => 0);
  hid.glue.heard(4, WORLD_DAY, 3500);
  ok(hid.glue.calmedAt >= 0, "a catch made while my own game was paused is believed");

  const slow = mk();
  let off = false;
  slow.c.others = [[4, (l) => (off ? [l.x, 100] : [l.x + 3, l.z])]];
  slow.run(30, () => 0);
  off = true;
  slow.run(10, () => 0);
  slow.glue.heard(4, WORLD_DAY, 3300);
  ok(slow.glue.calmedAt >= 0, "a catcher whose clock runs three seconds ahead is believed");

  const next = mk();
  next.c.others = [[4, () => [500, 400]]];
  next.run(170, () => 0);
  next.c.time = next.c.h.start;
  next.c.active = { ...next.c.h, id: `${WORLD_DAY}:husky:1` };
  next.run(4, () => 0);
  next.c.others = [[4, (l) => [l.x + 3, l.z]]];
  next.run(20, () => 0);
  next.glue.heard(4, WORLD_DAY, 2300);
  ok(next.glue.calmedAt >= 0, "being far from an earlier team does not count against a player at the next one");

  const s = (over, player) => ({ interior: null, blackout: null, brawl: null, ...over, player: { mode: "walk", bench: null, ...player } });
  ok(M.freeHands(s({}, {})) && M.freeHands(s({}, { mode: "ski" })), "on foot or skis outdoors you can calm the dogs");
  ok(
    ![s({ interior: { id: "x" } }), s({ blackout: { t: 1 } }), s({ brawl: { downT: 1 } }), s({}, { bench: { key: "b" } }), s({}, { mode: "drive" })].some(
      M.freeHands,
    ),
    "not indoors, blacked out, knocked down, on a bench or driving",
  );
}

process.exit(bad ? 1 : 0);
