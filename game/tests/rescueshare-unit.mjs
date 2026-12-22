import { build } from "esbuild";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const out = await build({
  stdin: {
    contents: [
      `export { RescueJob } from "./src/rescue/job.ts";`,
      `export * from "./src/rescue/rules.ts";`,
      `export { Rescue, default as rescueFeature } from "./src/rescue/rescue.feature.ts";`,
      `export { SledHill } from "./src/sledhill/index.ts";`,
      `export { sledToWire } from "./src/sledhill/wire.ts";`,
      `export { newCtl, newSled } from "./src/sledhill/physics.ts";`,
      `export { actionById } from "./src/player/actions.ts";`,
      `export { Actors } from "./src/events/actors.ts";`,
      `export { Group } from "three";`,
      `export { validRescue } from "./src/rescue/proto.ts";`,
      `export { validQuest } from "./src/net/protocol.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  define: { __PLACE__: "undefined" },
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 0.1;
const DAY = 620_000;
const SKIER = { id: `${DAY}:injured:0`, x: 1000, z: 1000, start: (DAY - 1) * 1440 + 600 };
const BASE = { x: 1000, z: 1600 };

/** Players in one room: what one sends the others hear on the next tick, through the real relay check. */
class World {
  players = [];
  queue = [];
  sent = [];
  now = SKIER.start + 0.5;
  room = "levi";

  /** `keep`: the same browser as before, so what it saved is still there. */
  join(id, x = SKIER.x, z = SKIER.z, keep = false) {
    const p = { id, x, z, vx: 0, vz: 0, sledding: false, online: true, paid: [], lines: [], standing: 0, towed: 0 };
    const players = {
      get: () => undefined,
      [Symbol.iterator]: () =>
        this.others(p)
          .map((o) => [o.id, { cur: { x: o.x, z: o.z } }])
          [Symbol.iterator](),
    };
    if (!keep) store.clear();
    p.job = new M.RescueJob({
      base: () => BASE,
      pay: (eur, text) => p.paid.push({ eur, text }),
      say: (text) => p.lines.push(text),
      towedHome: () => p.towed++,
      addStanding: () => !!++p.standing,
      friends: {
        self: () => (p.online ? p.id : 0),
        room: () => this.room,
        nick: (n) => `P${n}`,
        motion: (n, o) => {
          const f = this.others(p).find((q) => q.id === n);
          if (!f) return false;
          Object.assign(o, { x: f.x, z: f.z, vx: f.vx, vz: f.vz });
          return true;
        },
        pulled: (n) => p.online && this.players.find((q) => q.id === n)?.rope === p.id,
        players,
        send: (op, data) => {
          if (!p.online || p.refuse?.(op)) return false;
          const q = M.validQuest(op, "rescue", data);
          this.sent.push([p.id, op, ...q.data]);
          this.queue.push({ from: p.id, op, data: q.data });
          return true;
        },
      },
    });
    this.players.push(p);
    return p;
  }

  others(p) {
    return this.players.filter((o) => o !== p && o.online && p.online);
  }

  run(secs, each = () => {}) {
    for (let t = 0; t < secs - 1e-9; t += DT) {
      each();
      this.now += DT / 2;
      const mail = this.queue.splice(0);
      for (const p of this.players) {
        p.x += p.vx * DT;
        p.z += p.vz * DT;
        if (p.asleep) {
          p.slept = (p.slept ?? 0) + DT;
          continue;
        }
        if (p.slept) p.job.slept(p.slept);
        p.slept = 0;
        p.job.sync(this.gone ? null : SKIER, this.now);
        for (const m of mail) if (p.online && m.from !== p.id) p.job.hear(m.from, m.op, m.data);
        p.job.update(DT, p.x, p.z, p.vx, p.vz, p.sledding);
      }
    }
  }

  tow(p, secs = 0, each) {
    p.sledding = true;
    p.vz = 10;
    if (secs) this.run(secs, each);
  }
}
const load = (p) => {
  p.job.load();
  p.sledding = true;
};
/** `p` keeps up with `driver` and answers the skier every time. */
const beside = (p, driver) => {
  p.x = driver.x;
  p.z = driver.z;
  if (p.job.canCare(p.x, p.z)) p.job.care();
};
const phases = (w) => w.players.map((p) => p.job.cas?.phase ?? "none").join();
const apart = (a, b) => Math.hypot(a.job.cas.x - b.job.cas.x, a.job.cas.z - b.job.cas.z);

{
  const w = new World();
  const a = w.join(1);
  a.online = false;
  w.run(1);
  load(a);
  w.tow(a, 70);
  ok(
    a.paid.length === 1 && a.paid[0].eur === M.TOW_FEE && a.towed === 1 && !w.sent.length,
    "alone, towing the skier home pays the plain fee and sends nothing",
  );
  const b = new World().join(1);
  b.job.sync(SKIER, SKIER.start);
  b.job.call();
  for (let t = 0; t < 60; t += DT) b.job.update(DT, b.x, b.z, 0, 0, false);
  ok(b.paid.length === 1 && b.paid[0].eur === M.PATROL_FEE && !b.job.patrol && !b.job.cas, "alone, the patrol pays the plain fee and is gone afterwards");
}

{
  const w = new World();
  const [a, b, c] = [w.join(1), w.join(2), w.join(3)];
  w.run(1);
  load(a);
  w.run(0.3);
  ok(phases(w) === "loaded,loaded,loaded" && !b.job.canTake(b.x, b.z), "one player loads the skier: the others see it and cannot take them too");
  ok(b.lines.length === 1 && b.lines[0].includes("P1") && !a.lines.length, "a friend beside them is told once who has the skier");
  ok(!a.job.canCare(a.x, a.z), "the driver is not asked to hold the skier's hand");
  ok(a.job.hauledBy(null) && !b.job.hauledBy(null) && !c.job.hauledBy(null), "only the one with the skier on the sled is let past the ski patrol");
  ok(b.job.hauledBy(1) && !b.job.hauledBy(3), "and the friend who sits behind them");
  let most = 0;
  w.tow(a, 70, () => {
    b.x = a.x;
    b.z = a.z;
    if (b.job.canCare(b.x, b.z)) b.job.care();
    if (a.job.cas && c.job.cas) most = Math.max(most, apart(a, c));
  });
  ok(most < 1, `the skier is in the same place on every screen all the way (${most.toFixed(2)} m)`);
  ok(phases(w) === "none,none,none", "the skier is safe for everybody");
  ok(!a.job.hauledBy(null) && !b.job.hauledBy(1), "and afterwards the patrol's rules hold again");
  ok(
    a.paid.length === 1 && a.paid[0].eur === M.TOW_FEE + M.companyBonus(M.TOW_FEE) && a.paid[0].text.includes("P2"),
    "the driver gets the fee and more for the company",
  );
  ok(b.paid.length === 1 && b.paid[0].eur === M.helperPay(M.TOW_FEE, 1, 1) && b.standing === 1, "a helper who answered every time gets the full helper's pay");
  ok(!c.paid.length, "somebody who only looked on is not paid");
  const late = w.join(4);
  w.run(32);
  ok(!late.job.cas && !late.paid.length, "a player who joins afterwards hears that the skier is safe");
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  a.job.call();
  w.run(10, () => b.job.canCare(b.x, b.z) && b.job.care());
  const c = w.join(3);
  w.run(4);
  ok(
    Math.abs(a.job.patrol.t - b.job.patrol.t) < 0.5 && Math.abs(a.job.patrol.t - c.job.patrol.t) < 0.5,
    "everybody sees the same patrol on its way, late joiners too",
  );
  w.run(40);
  ok(
    !a.job.patrol && !b.job.patrol && a.paid[0].eur === 30 && b.paid.length === 1 && b.paid[0].eur >= 10 && !c.paid.length,
    "patrol: caller and company are paid",
  );
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  load(b);
  a.sledding = b.sledding = true;
  w.run(4);
  ok(a.job.canCare(a.x, a.z) === false && b.job.canCare(b.x, b.z), "both load at once: the lower id drives, the other helps");
  ok(
    b.lines.some((l) => l === M.TAKEN_LINE("P1")),
    "and the other is told",
  );
  a.sledding = false;
  w.run(0.3);
  ok(phases(w) === "down,down" && a.lines.includes(M.DROP_LINE), "letting go lays the skier down for both");
  load(b);
  w.run(0.3);
  ok(phases(w) === "loaded,loaded" && a.job.canTake(a.x, a.z) === false, "then the other one can take over");
}

{
  const w = new World();
  const a = w.join(1);
  w.join(2);
  w.run(1);
  load(a);
  w.tow(a, 20);
  a.vz = 0;
  a.sledding = false;
  w.run(1);
  const late = w.join(5);
  w.run(10);
  ok(Math.hypot(late.job.cas.x - a.job.cas.x, late.job.cas.z - a.job.cas.z) < 1, "a late joiner finds the skier where they were let go, not where they fell");
  const later = w.join(6);
  later.job.sync(SKIER, w.now);
  load(later);
  w.run(3);
  ok(later.job.cas.phase === "down" && a.job.cas.phase === "down" && apart(a, later) < 1, "an outdated claim is put right by the others");
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  w.tow(a, 5);
  a.online = false;
  w.run(15);
  ok(b.job.cas.phase === "down" && a.job.cas.phase === "loaded", "the driver drops out: the skier lies where last seen");
  a.online = true;
  w.run(5);
  ok(phases(w) === "loaded,loaded", "back again and still towing, the driver has them for everybody");
  a.online = false;
  w.run(12);
  b.x = b.job.cas.x;
  b.z = b.job.cas.z;
  load(b);
  b.sledding = true;
  w.run(40);
  a.online = true;
  w.run(5);
  ok(!a.job.cas && a.paid.length === 1 && b.paid.length === 0 && b.job.cas?.phase === "loaded", "somebody else's skier is not taken away by late news");
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2, SKIER.x + 900)];
  w.run(4);
  w.queue.push({ from: 2, op: "done", data: [DAY, 1, 2] }, { from: 2, op: "open", data: [DAY, 5, 10, 10000, 10000, 2] });
  w.run(1);
  ok(a.job.cas?.phase === "down" && b.job.cas, "news from a player who was never near the skier is ignored");
  w.join(3);
  w.queue.push({ from: 3, op: "done", data: [DAY - 1, 1, 0] });
  w.run(1);
  ok(a.job.cas?.phase === "down", "yesterday's news changes nothing");
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  w.run(0.5);
  w.queue.push({ from: 2, op: "mark", data: [DAY, 1, 900] });
  w.run(3);
  ok(!a.job.calm && b.job.canCare(b.x, b.z), "answering ahead of time does not silence the skier");
  b.job.care();
  w.run(0.3);
  ok(a.job.calm && b.job.calm && !b.job.canCare(b.x, b.z), "one answer settles the skier on both screens");
  b.x += M.CARE_M + 5;
  w.run(8);
  ok(!b.job.canCare(b.x, b.z), "out of reach there is nothing to answer");
  w.room = "other";
  w.run(0.2);
  ok(a.job.cas.phase === "loaded", "a driver who changes rooms keeps the skier");
}

for (const helper of [false, true]) {
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  w.tow(a, 70, () => beside(b, a));
  const again = new World().join(helper ? 2 : 1, SKIER.x, SKIER.z, true);
  again.job.sync(SKIER, w.now);
  ok(
    !again.job.cas && !again.job.load() && !again.paid.length,
    `${helper ? "helper" : "driver"}: after a reload the skier is still safe and cannot be earned again`,
  );
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  w.tow(a, 45, () => beside(b, a));
  a.online = false;
  w.run(15);
  ok(!a.job.cas && b.job.cas?.phase === "down", "the driver brings the skier in while offline");
  a.online = true;
  w.run(5);
  ok(!b.job.cas && b.paid.length === 1 && a.paid.length === 1, "once back, the helper hears of it and is paid too");
}

{
  const w = new World();
  const [a, b, c] = [w.join(1), w.join(2), w.join(3)];
  w.run(1);
  load(a);
  w.tow(a, 5);
  a.online = false;
  w.run(12);
  for (const p of [b, c]) Object.assign(p, { x: b.job.cas.x, z: b.job.cas.z });
  load(b);
  w.run(60, () => c.job.canCare(c.x, c.z) && c.job.care());
  a.online = true;
  const before = w.sent.length;
  w.run(20);
  ok(!a.job.cas && b.job.cas?.phase === "loaded" && c.job.cas?.phase === "loaded", "an old rescue does not end the one a friend is helping with");
  ok(w.sent.length - before < 25, `and nobody argues about it (${w.sent.length - before} messages in 20 s)`);
  w.tow(b, 70, () => beside(c, b));
  ok(b.paid.length === 1 && c.paid.length === 1, "the new driver and the helper are both paid");
}

{
  const w = new World();
  const [low, a] = [w.join(2), w.join(9)];
  w.run(1);
  load(a);
  w.tow(a, 5);
  a.online = false;
  w.run(14);
  a.sledding = false;
  a.vz = 0;
  w.run(1);
  ok(apart(low, a) > 30, "a silent driver takes the skier further before letting go");
  a.online = true;
  w.run(10);
  ok(apart(low, a) < 1 && low.job.cas.phase === "down", "the driver's word on where the skier lies goes before a guess");
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  w.run(4);
  a.asleep = true;
  w.run(12);
  load(b);
  w.run(20);
  a.asleep = false;
  a.job.slept(a.slept);
  a.slept = 0;
  a.job.hear(2, "leave", [DAY, 2, 5, 10000, 10000, 0]);
  w.run(5);
  ok(b.job.cas.phase === "loaded" && !b.job.canCare(b.x, b.z) && a.job.canCare(a.x, a.z), "a driver whose phone slept does not take the skier back");
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  a.sledding = true;
  a.vz = 10;
  for (let i = 0; i < 900 && a.job.cas; i++) w.run(DT, () => beside(b, a));
  w.run(0.3);
  ok(a.job.hauledBy(null) && b.job.hauledBy(1), "nobody is whistled at while they slide out at the base");
}

for (const [driver, friend] of [
  [1, 2],
  [2, 1],
])
  for (const secs of [5, 12, 20, 28]) {
    const w = new World();
    const [a, b] = [w.join(driver), w.join(friend)];
    w.run(1);
    load(a);
    w.tow(a, 6, () => beside(b, a));
    const vz = a.vz;
    a.vz = 0;
    a.asleep = true;
    w.run(secs, () => beside(b, a));
    a.asleep = false;
    a.vz = vz;
    w.run(0.3);
    const kept = a.job.cas?.phase === "loaded";
    w.run(80, () => beside(b, a));
    ok(kept && a.paid.length === 1 && b.paid.length === 1, `a driver (id ${driver}) whose phone was locked for ${secs} s still brings the skier in`);
  }

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  w.run(4);
  a.asleep = true;
  w.run(15);
  load(b);
  w.tow(b, 3);
  b.sledding = false;
  b.vz = 0;
  w.run(3);
  const laid = b.job.cas.phase === "down" ? b.job.cas.z : null;
  a.asleep = false;
  w.run(8);
  ok(
    laid !== null && a.job.cas.phase === "down" && apart(a, b) < 1 && Math.abs(b.job.cas.z - laid) < 1,
    "a driver who wakes leaves the skier where a friend has laid them since",
  );
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  b.job.hear(1, "leave", [DAY, 9999, 0, 10000, 10000, 1]);
  load(a);
  w.run(0.3);
  ok(b.job.cas.phase === "loaded", "a made-up step does not end the sharing");
  b.job.hear(1, "prog", [DAY, 2, 0, 5000]);
  b.job.hear(1, "prog", [DAY, 2, 0, "a", 0]);
  ok(b.job.cas.x > 900, "malformed news is ignored, whatever the server lets through");
  let tries = 0;
  b.refuse = (op) => op === "mark" && ++tries < 3;
  w.run(4);
  b.job.care();
  ok(!a.job.calm, "an answer the message limit holds back");
  w.run(3);
  ok(a.job.calm && tries === 3, "is sent again until it gets through");
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  a.job.call();
  w.run(3);
  a.online = false;
  w.run(14);
  const late = w.join(3);
  w.run(10);
  ok(late.job.cas?.phase === "patrol" && Math.abs(late.job.patrol.t - b.job.patrol.t) < 1, "the caller left: the others tell a newcomer about the patrol");
  w.run(30);
  ok(!late.job.cas && !b.job.cas && !b.job.patrol && !b.paid.length, "and it takes the skier away for all of them");
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  a.job.call();
  w.run(5, () => b.job.canCare(b.x, b.z) && b.job.care());
  b.job.hear(1, "done", [DAY, 1, 1]);
  w.run(60);
  ok(b.paid.length === 1 && !b.job.patrol, "news of the rescue ahead of the patrol pays the helper once");
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  let tries = 0;
  a.refuse = (op) => op === "done" && ++tries < 3;
  w.run(0.5);
  w.gone = true;
  w.tow(a, 70, () => beside(b, a));
  ok(tries === 3 && b.paid.length === 1, "the happening is over before the news got out: the helper still hears of it");
}

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  w.run(0.5);
  a.online = false;
  w.room = "other";
  w.run(0.3);
  ok(b.job.cas?.phase === "down" && b.job.canTake(SKIER.x, SKIER.z), "somebody who changes rooms finds that room's own skier");
  ok(!b.job.canTake(SKIER.x + M.REACH_M + 1, SKIER.z), "who can be taken only from close by");
}

for (const asleep of [false, true])
  for (const [caller, other] of [
    [1, 2],
    [2, 1],
  ]) {
    let unpaid = 0;
    for (let i = 0; i < 20; i++) {
      const w = new World();
      const [a, b] = [w.join(caller), w.join(other)];
      w.run(1);
      a.job.call();
      w.run(2);
      if (asleep) a.asleep = true;
      else a.online = false;
      w.run(12 + i / 4);
      a.asleep = false;
      a.online = true;
      w.run(60);
      if (a.paid.length !== 1 || b.job.cas) unpaid++;
    }
    ok(!unpaid, `the patrol's caller (id ${caller}) is ${asleep ? "asleep" : "offline"} for a while and is still paid`);
  }

{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  w.run(5);
  a.sledding = false;
  w.run(0.5);
  load(a);
  w.run(1);
  ok(!b.job.canCare(b.x, b.z), "a prompt left from before the skier was let go does not carry over");
  w.run(3);
  ok(b.job.canCare(b.x, b.z), "the skier asks again after a while");
}

for (const gap of [1.8, 2, 2.2]) {
  const w = new World();
  const [a, b] = [w.join(2), w.join(1)];
  w.run(1);
  a.online = false;
  load(a);
  w.run(gap);
  load(b);
  w.run(0.5);
  a.online = true;
  const before = w.sent.length;
  w.run(20);
  ok(w.sent.length - before < 25, `without a flood of messages (${w.sent.length - before})`);
  ok([a, b].filter((p) => p.lines.includes(M.TAKEN_LINE(`P${p === a ? 1 : 2}`))).length === 1, `and of two drivers who loaded ${gap} s apart one gives way`);
}

{
  store.clear();
  const sent = [];
  let heard = null;
  let frame = null;
  let rescue = null;
  let asleepMs = 0;
  const realNow = Date.now;
  Date.now = () => realNow() + asleepMs;
  const none = () => {};
  const gains = [];
  const state = { player: { x: 20, z: 0, vx: 0, vz: 0, yaw: 0, speed: 0, mode: "walk" }, time: SKIER.start + 2 };
  const net = {
    client: { isOnline: true, room: "levi" },
    selfId: 2,
    remotes: { map: new Map(), list: [] },
    sendQuest: (op, id) => sent.push(`${id} ${op}`),
    listenQuest: (_id, f) => {
      heard = f;
      return none;
    },
  };
  const today = { ...SKIER, x: 20, z: 0, end: SKIER.start + 240 };
  const parts = {
    events: { places: { torch: { base: [500, 0] } }, rules: { active: () => today } },
    sledHill: { driving: false, carry: null, seatOffered: () => false, waitForPush: () => true },
    net,
    join: { busy: false },
  };
  M.rescueFeature.mount({
    get: (k) => parts[k],
    world: { heightAt: () => 0 },
    scene: new M.Group(),
    npcs: { extras: [] },
    state: () => state,
    push: (c) => gains.push(c.cmd.amount),
    toast: none,
    debug: (_name, r) => {
      rescue = r;
    },
    onDispose: none,
    onFrame: (_phase, f) => {
      frame = f;
    },
  });
  const secs = (n) => {
    for (let t = 0; t < n; t += DT) frame({ state, dt: DT, paused: false });
  };
  const offered = () => ["call", "callWithFriend", "care"].filter((k) => M.actionById(`rescue.${k}`).label(state)).join();
  secs(0.3);
  ok(offered() === "call", "in the game: beside the skier E calls the patrol");
  net.remotes.list.push({ cur: { x: 21, z: 0 } });
  ok(offered() === "callWithFriend", "with a friend there too, before anything else");
  heard(1, "P1", "prog", [DAY, 1, 0, 200, 0]);
  secs(4);
  ok(offered() === "care", "a friend's message reaches the rescue, and E then keeps the skier calm");
  M.actionById("rescue.care").run(state);
  ok(sent.includes("rescue mark"), "and the answer is sent");
  heard(1, "P1", "leave", [DAY, 2, 0, 200, 0, 1]);
  parts.sledHill.driving = true;
  rescue.job.load();
  secs(2);
  asleepMs = 20000;
  heard(1, "P1", "leave", [DAY, 4, 100, 200, 0, 0]);
  ok(rescue.job.hauledBy(null), "a page that stood still counts the time before it reads what the others said meanwhile");
  Date.now = realNow;
  parts.sledHill.driving = false;
  Object.assign(today, { id: `${DAY + 1}:injured:0`, start: today.start + 1440, end: today.end + 1440 });
  state.time += 1440;
  state.player.mode = "drive";
  net.remotes.map.set(1, { velocityX: 0, velocityZ: 0, cur: { x: 20, z: 0, mode: "ski", interior: "", vcol: M.sledToWire({ kind: 0, towedBy: 2 }) } });
  secs(0.3);
  heard(1, "P1", "prog", [DAY + 1, 1, 0, 200, 0]);
  secs(1);
  heard(1, "P1", "done", [DAY + 1, 1, 1]);
  ok(gains.join() === `${M.pullerPay(M.TOW_FEE)}`, `in the game: a friend's sled on the rope of the player's snowmobile pays the player (${gains})`);
}

{
  const hill = (ride, tow = -1) => Object.assign(Object.create(M.SledHill.prototype), { ride, o: { net: { towDriver: () => tow } } });
  ok(hill({ behind: null, hold: true }).driving && hill({ behind: null, hold: false }).driving, "an own sled counts as driving, also while it waits");
  ok(!hill({ behind: 4 }).driving && !hill(null).driving, "a passenger or somebody on foot drives none");
  const free = hill({ behind: null, hold: false });
  ok(free.waitForPush() && free.ride.hold && free.towable, "a sled can be told to wait for the push, and a rope may start it instead");
  const world = {
    heightAt: () => 0,
    normalAt: (_x, _z, o) => Object.assign(o, { x: 0, y: 1, z: 0 }),
    collide: () => false,
    pisteAt: () => null,
    isOnRoad: () => false,
  };
  const starts = (yaw, race) => {
    const ride = { behind: null, hold: true, t: 0, still: 0, ctl: M.newCtl(), sled: M.newSled(0, 900, 0, 900, 0) };
    const h = hill(ride);
    Object.assign(h, { race });
    h.o = { net: { towDriver: () => 3, towYaw: () => yaw }, world };
    const s = { player: { x: 900, y: 0, z: 900, vx: 0, vy: 0, vz: 0 }, stats: { fun: 0 }, record: { topSpeed: 0 } };
    h.step(s, { right: 0, forward: 0 }, world, DT);
    return !ride.hold;
  };
  ok(starts(0, null) && !starts(null, null), "a taut rope starts the waiting sled, a slack one does not");
  ok(!starts(0, { go: false, done: false, mine: -1 }), "and never in a race");
  const fined = (behind, hauler) => {
    const h = hill({ behind, piste: 0 });
    Object.assign(h, { pisteT: 0, skierT: 99, time: 0, patrolWarned: -999, stats: { warns: 0, fines: 0 }, rescuing: (d) => d === hauler });
    h.o = { toast() {} };
    const s = { player: { x: 900, z: 900, pisteId: "p", speed: 5 }, stats: { money: 100 }, cooldown: { patrol: 0 } };
    for (let t = 0; t < 30; t += DT) h.pisteRules(s, h.ride, DT);
    return h.stats.warns + h.stats.fines > 0 && s.stats.money < 100;
  };
  ok(fined(null, 7) && fined(4, 7), "the ski patrol fines a sled on a piste");
  ok(!fined(null, null) && !fined(4, 4), "but neither the rescuer nor the friend sitting behind them");
  const roped = hill({ behind: null, hold: false }, 3);
  ok(!roped.waitForPush() && !roped.ride.hold && roped.towable, "but not behind a snowmobile, which would lose it");
}

{
  store.clear();
  const friends = { self: () => 2, room: () => "levi", nick: () => "P1", motion: () => false, pulled: () => false, players: new Map(), send: () => true };
  const r = new M.Rescue({ heightAt: () => 0, base: () => BASE, pay() {}, addStanding: () => false, actors: new M.Actors(), scene: new M.Group(), friends });
  const secs = (n) => {
    for (let t = 0; t < n; t += DT) r.update(DT, 20, 0, 0, 0, false);
  };
  r.force(20, 0);
  r.job.hear(1, "prog", [0, 1, 0, 200, 0]);
  secs(4);
  ok(r.canCare(20, 0, true) && r.canCare(20, 0, false), "the skier asks the friend beside them");
  r.job.hear(1, "mark", [0, 1, 0]);
  secs(0.5);
  ok(r.canCare(20, 0, true) && !r.canCare(20, 0, false), "a passenger's late E still means the skier, so they do not roll off the sled");
  secs(2.5);
  ok(!r.canCare(20, 0, true), "a moment later E is the passenger's own again");
}

{
  let nobody = 0;
  for (const gap of [0.7, 1, 1.5, 2.2, 3])
    for (const order of [
      [1, 2, 3, 4],
      [4, 3, 2, 1],
      [2, 4, 1, 3],
      [3, 1, 4, 2],
    ])
      for (let i = 0; i < 5; i++) {
        const w = new World();
        const four = [1, 2, 3, 4].map((id) => w.join(id));
        w.run(1);
        for (const p of four) p.online = false;
        for (const id of order) {
          load(four[id - 1]);
          w.run(gap);
        }
        for (const p of four) p.online = true;
        w.run(12);
        if (phases(w) !== "loaded,loaded,loaded,loaded") nobody++;
      }
  ok(!nobody, `of four who each took the skier while out of touch, one keeps them (${nobody} times nobody)`);
}
{
  let unpaid = "";
  for (const before of [2, 3, 4, 5])
    for (const away of [0.5, 1, 1.5, 2, 3]) {
      const w = new World();
      const [a, b] = [w.join(1), w.join(2)];
      w.run(1);
      a.job.call();
      const care = () => beside(b, SKIER);
      w.run(M.PATROL_WAIT_S + M.LOADED_AT_S - before, care);
      a.online = false;
      b.asleep = true;
      w.run(0.4);
      b.asleep = false;
      w.run(away, care);
      a.id = 3;
      a.online = true;
      w.run(10, care);
      if (a.paid.length !== 1 || b.paid.length !== 1) unpaid += ` ${before}/${away}:${a.paid.length}+${b.paid.length}`;
    }
  ok(!unpaid, `a helper is paid when the patrol's caller comes back under another id just before the pickup${unpaid}`);
}
{
  const w = new World();
  const [a, b, c] = [w.join(1), w.join(2), w.join(3)];
  w.run(1);
  c.online = false;
  load(c);
  w.run(2);
  c.job.update(DT, c.x, c.z, 0, 0, false);
  load(a);
  w.tow(a, 70);
  ok(a.paid.length === 1 && !b.job.cas && c.job.cas?.phase === "down", "two finish a rescue while a third has taken and dropped the skier out of touch");
  c.online = true;
  w.run(40);
  ok(!c.job.cas && !c.paid.length, "back in touch, the third no longer sees the skier");
}
{
  const w = new World();
  const [a, b] = [w.join(1), w.join(2)];
  w.run(1);
  load(a);
  w.run(1);
  a.sledding = false;
  w.run(3);
  load(a);
  w.run(1);
  a.sledding = false;
  w.run(3);
  const last = w.sent.filter((m) => m[1] !== "mark").at(-1)[3];
  b.job.hear(1, "done", [DAY, last - 2, 1]);
  ok(b.job.cas?.phase === "down", "late news of an older end does not take away a skier the others have moved since");
}
{
  ok(M.helperPay(90, 0, 5) === 0 && M.helperPay(90, 1, 10) >= 35 && M.helperPay(90, 10, 10) === 90, "helper's pay grows with the care given");
  const s = (x, z, inside = "") => [x * 100, 0, z * 100, 0, 1, 0, 0, 0, 0, 0, 0, inside];
  const prog = [DAY, 1, 30, 10000, 10000];
  ok(M.validRescue("prog", prog, s(1000, 1005)) && !M.validRescue("prog", prog, s(1200, 1000)), "only somebody beside the skier can say they tow them");
  ok(!M.validRescue("prog", prog, null) && !M.validRescue("prog", prog, s(1000, 1000, "v1")), "nobody tows from indoors or before being seen");
  ok(
    M.validRescue("leave", [DAY, 1, 0, 0, 0, 1]) &&
      !M.validRescue("leave", [DAY, 1, 0, 0, 0]) &&
      !M.validRescue("done", [1e7, 1, 0]) &&
      !M.validRescue("join", [DAY, 1, 0]),
    "malformed rescue messages are refused",
  );
}

{
  const pulled = (secs, onTheWay = () => {}) => {
    const w = new World();
    const [rider, driver, helper, onlooker] = [w.join(1), w.join(2), w.join(3), w.join(4)];
    w.run(1);
    load(rider);
    rider.rope = 2;
    w.tow(rider, secs, () => {
      driver.x = rider.x;
      driver.z = rider.z + 8;
      beside(helper, rider);
      onTheWay({ rider, driver });
    });
    w.run(40);
    return { w, rider, driver, helper, onlooker };
  };
  const full = pulled(70);
  ok(
    full.driver.paid.length === 1 &&
      full.driver.paid[0].eur === M.pullerPay(M.TOW_FEE) &&
      full.driver.paid[0].text.includes("P1") &&
      full.driver.standing === 1,
    `the snowmobile driver who pulls the sled to the base is thanked and paid once (${full.driver.paid.map((p) => p.eur)})`,
  );
  ok(M.pullerPay(M.TOW_FEE) <= M.helperPay(M.TOW_FEE, 1, 20), "with no more than the least careful helper");
  ok(
    full.rider.paid.map((p) => p.eur).join() === `${M.TOW_FEE + M.companyBonus(M.TOW_FEE)}` &&
      full.helper.paid.map((p) => p.eur).join() === "90" &&
      !full.onlooker.paid.length,
    "and nobody else's pay changes",
  );
  const early = pulled(70, ({ rider }) => {
    if (rider.z > SKIER.z + 200) rider.rope = 0;
  });
  ok(!early.driver.paid.length && early.rider.paid.length === 1, "a rope let go halfway pays nothing");
  const late = pulled(70, ({ rider }) => {
    if (rider.z > BASE.z - M.DELIVER_M - 15) rider.rope = 0;
  });
  ok(late.driver.paid.length === 1, "one let go for the last few metres does");
  const both = pulled(70, ({ rider, driver }) => {
    if (rider.z < SKIER.z + 300) beside(driver, rider);
  });
  ok(both.driver.paid.length === 1 && both.driver.paid[0].eur >= M.pullerPay(M.TOW_FEE), "a driver who also kept the skier calm is paid once, as a helper");
  const cut = pulled(70, ({ rider, driver }) => {
    driver.online = !(rider.z > SKIER.z + 200 && rider.z < SKIER.z + 350);
  });
  const swapped = pulled(70, ({ rider, driver }) => {
    if (rider.z < SKIER.z + 200) return;
    driver.online = false;
    rider.rope = 0;
  });
  swapped.driver.online = true;
  swapped.w.run(40);
  ok(!swapped.driver.paid.length && !swapped.driver.job.cas, "a driver who dropped out halfway and is back after the end is not paid");
  ok(cut.driver.paid.length === 1 && cut.rider.paid.length === 1, "a lost connection on the way costs the driver nothing");
}
{
  const w = new World();
  const [rider, driver] = [w.join(1), w.join(2)];
  w.run(1);
  rider.rope = 2;
  rider.job.call();
  w.run(60);
  ok(rider.paid.length === 1 && !driver.paid.length, "a rope pays nothing when the ski patrol fetches the skier");
}

process.exit(bad ? 1 : 0);
