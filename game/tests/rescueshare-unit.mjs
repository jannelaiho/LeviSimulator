import { build } from "esbuild";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const out = await build({
  stdin: {
    contents: [
      `export { RescueJob } from "./src/rescue/job.ts";`,
      `export * from "./src/rescue/rules.ts";`,
      `export { Rescue } from "./src/rescue/rescue.feature.ts";`,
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

  join(id, x = SKIER.x, z = SKIER.z) {
    const p = { id, x, z, vx: 0, vz: 0, sledding: false, online: true, paid: [], lines: [], standing: 0, towed: 0 };
    const players = {
      get: () => undefined,
      [Symbol.iterator]: () =>
        this.others(p)
          .map((o) => [o.id, { cur: { x: o.x, z: o.z } }])
          [Symbol.iterator](),
    };
    store.clear();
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
        players,
        send: (op, data) => {
          if (!p.online) return false;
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
        p.job.sync(SKIER, this.now);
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
  let most = 0;
  w.tow(a, 70, () => {
    b.x = a.x;
    b.z = a.z;
    if (b.job.canCare(b.x, b.z)) b.job.care();
    if (a.job.cas && c.job.cas) most = Math.max(most, apart(a, c));
  });
  ok(most < 1, `the skier is in the same place on every screen all the way (${most.toFixed(2)} m)`);
  ok(phases(w) === "none,none,none", "the skier is safe for everybody");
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
  w.queue.push({ from: 2, op: "done", data: [DAY, 1, 2] }, { from: 2, op: "open", data: [DAY, 5, 10, 10000, 10000] });
  w.run(1);
  ok(a.job.cas?.phase === "down" && b.job.cas, "news from a player who was never near the skier is ignored");
  w.queue.push({ from: 2, op: "done", data: [DAY - 1, 1, 0] });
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

{
  store.clear();
  const friends = { self: () => 2, room: () => "levi", nick: () => "P1", motion: () => false, players: new Map(), send: () => true };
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
  ok(M.helperPay(90, 0, 5) === 0 && M.helperPay(90, 1, 10) >= 35 && M.helperPay(90, 10, 10) === 90, "helper's pay grows with the care given");
  const s = (x, z, inside = "") => [x * 100, 0, z * 100, 0, 1, 0, 0, 0, 0, 0, 0, inside];
  const prog = [DAY, 1, 30, 10000, 10000];
  ok(M.validRescue("prog", prog, s(1000, 1005)) && !M.validRescue("prog", prog, s(1200, 1000)), "only somebody beside the skier can say they tow them");
  ok(!M.validRescue("prog", prog, null) && !M.validRescue("prog", prog, s(1000, 1000, "v1")), "nobody tows from indoors or before being seen");
  ok(
    !M.validRescue("leave", [DAY, 1, 0, 0]) && !M.validRescue("done", [1e7, 1, 0]) && !M.validRescue("join", [DAY, 1, 0]),
    "malformed rescue messages are refused",
  );
}

process.exit(bad ? 1 : 0);
