import { build } from "esbuild";
import { installBeasts } from "./helpers/beasts.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { flatSource } from "./flat-source.mjs";
import { buildWorld, bundleWorld, ROOT } from "./helpers/world.mjs";

installBrowserStubs();
const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
const W = await bundleWorld();
const out = await build({
  stdin: {
    contents: `
export { RoadMooseGlue, mooseFee, helperFee } from "./src/roadmoose/roadMoose.feature.ts";
export { ROADMOOSE_QID, validRoadMoose } from "./src/roadmoose/proto.ts";
export { validQuest } from "./src/net/protocol.ts";
export { doneEncounters } from "./src/events/done.ts";
export { seedDay } from "./src/events/schedule.ts";
export { MOOSE_STATES, MooseHerd } from "./src/npc/moose.ts";
export { BEASTS } from "./src/npc/beast/list.ts";
export { installBeast } from "./src/npc/beast/data.ts";
export { Frustum, Vector3 } from "three";
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  nodePaths: [`${ROOT}/node_modules`],
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBeasts(M);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const { world, places: P } = buildWorld(W);
const DT = 1 / 30;
/** a world day as online, whose start in minutes is past what the relay carries */
const DAY = 624_300;
const at = [0, 0, 0, 0];
P.bus.path.at(P.bus.stop + 10, at);
const [X, Z] = at;
const happening = (day = DAY) => ({ id: `d${day}:moose`, kind: "moose", x: X, z: Z, start: (day - 1) * 1440 + 600, end: (day - 1) * 1440 + 780 });

/** Players in one room, each with their own game. The lowest id keeps the moose, as src/npcshare has it. */
class Room {
  clients = [];
  now;
  h;
  constructor(h = happening()) {
    this.h = h;
    this.now = h.start + 5;
  }
  join(id, x, z, mode = "walk") {
    const c = { id, x, z, vx: 0, vz: 0, mode, interior: false, pays: [], told: [], bodies: [], obstacles: [] };
    c.herd = new M.MooseHerd(world, id);
    c.herd.nextT = Infinity;
    c.herd.sense = () => ({ vx: c.vx, vz: c.vz, vehicle: null, down: false });
    c.herd.onEvent = (e) => c.told.push(e);
    c.herd.hitPlayer = () => c.told.push("hit");
    c.herd.suppress = (mx, mz) => this.clients.some((o) => o.id < id && !o.interior && Math.hypot(o.x - mx, o.z - mz) < 90);
    c.glue = new M.RoadMooseGlue({
      herd: c.herd,
      spotTangent: () => [at[2], at[3]],
      self: () => id,
      present: (o) => this.clients.some((k) => k.id === o),
      pay: (eur, lead) => c.pays.push([eur, lead]),
    });
    this.clients.push(c);
    return c;
  }
  leave(c) {
    this.clients.splice(this.clients.indexOf(c), 1);
  }
  step(h = this.h) {
    this.now += DT / 2;
    for (const c of this.clients) {
      c.x += c.vx * DT;
      c.z += c.vz * DT;
    }
    for (const c of this.clients) {
      c.bodies.length = c.obstacles.length = 0;
      const cam = new M.Vector3(c.x, world.heightAt(c.x, c.z) + 2, c.z);
      const frustum = new M.Frustum();
      c.herd.update({
        dt: DT,
        hour: 12,
        px: c.x,
        pz: c.z,
        pmode: c.interior ? "inside" : c.mode,
        world,
        bodies: c.bodies,
        obstacles: c.obstacles,
        cam,
        frustum,
      });
      const speed = Math.hypot(c.vx, c.vz);
      c.glue.update(this.now, DT, { x: c.x, z: c.z, speed, onFoot: !c.interior && c.mode === "walk" }, h);
      c.herd.companyN = 0;
      if (!c.interior && c.glue.runs(c.x, c.z))
        for (const o of this.clients)
          if (o !== c && !o.interior && o.mode === "walk") {
            c.herd.meet(o.id, o.x, o.z, Math.atan2(-o.vx, -o.vz), Math.hypot(o.vx, o.vz), false);
          }
      const news = c.glue.news.outgoing(DT, this.now);
      if (news) this.relay(c, news);
    }
    for (const c of this.clients)
      for (const o of this.clients) {
        if (o === c) continue;
        o.herd.eachMirror((key, _m, age) => age > 5 && o.herd.unmirror(key));
        if (c.interior || c.herd.suppress(X, Z)) continue;
        c.herd.list.forEach((m, i) => {
          if (m.active && Math.hypot(m.x - c.x, m.z - c.z) < 140)
            o.herd.mirror(c.id * 256 + i, m.x, m.y, m.z, m.yaw, m.v, M.MOOSE_STATES.indexOf(m.state), m.scale, m.calf, m.antlers);
        });
      }
  }
  relay(from, data) {
    const q = M.validQuest("done", M.ROADMOOSE_QID, data);
    if (!q || !M.validRoadMoose(q.op, q.data)) return ok(false, `the relay takes ${JSON.stringify(data)}`);
    this.sent = q.data;
    for (const o of this.clients) if (o !== from) o.glue.heard(q.data[0], q.data[1], Math.hypot(from.x - X, from.z - Z) < 200);
  }
  run(secs) {
    for (let t = 0; t < secs; t += DT) this.step();
  }
  /** Walks a player straight to `gap` metres from the moose at `speed`, everybody else doing what they were. */
  walk(c, gap, speed = 1.4) {
    const d = Math.hypot(X - c.x, Z - c.z);
    c.vx = ((X - c.x) / d) * speed;
    c.vz = ((Z - c.z) / d) * speed;
    this.run((d - gap) / speed);
    c.vx = c.vz = 0;
  }
}
const own = (c) => c.herd.list.filter((m) => m.active);
const seen = (c) => [...own(c), ...c.herd.mirrors.filter((m) => m.active)];
const far = (d, side = 1) => [X + side * at[2] * d, Z + side * at[3] * d];
const fresh = () => {
  kept.clear();
  M.doneEncounters.clear();
};
const fee = M.mooseFee(happening());
const half = M.helperFee(happening());
ok(fee >= 40 && fee <= 70 && half * 2 >= fee && half < fee, `the one who calms it gets €${fee}, a helper €${half}`);

{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(300));
  r.run(1);
  ok(own(a).length === 0, "no moose is spawned for a player far away");
  [a.x, a.z] = far(40);
  r.run(1);
  ok(own(a).length === 1 && own(a)[0].held, "a nearby player's game puts one held moose on the road");
  ok(!a.pays.length, "standing far off pays nothing");
  r.walk(a, 7);
  r.run(6);
  ok(a.pays.length === 1 && a.pays[0][0] === fee && a.pays[0][1] === 0, `alone, walking up slowly pays the whole fee (${JSON.stringify(a.pays)})`);
  ok(a.told.includes("calmLeave"), "and the game says that it wanders off");
  r.run(30);
  ok(a.pays.length === 1 && own(a).length <= 1, "once, and no other moose comes");

  const again = new Room(r.h);
  again.now = r.now;
  const back = again.join(3, ...far(40));
  again.run(2);
  ok(own(back).length === 0 && again.sent?.[1] === 1, "after a reload the moose stays gone and the news goes on");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(60));
  const b = r.join(2, ...far(40, -1));
  r.run(1);
  ok(own(a).length === 1 && own(b).length === 0 && seen(b).length === 1, "the lower id runs the moose, the friend sees a copy");
  ok(b.obstacles.length >= 2, "and cars stop for the copy too");
  r.walk(b, 11);
  ok(own(a)[0].state === "alert" && own(a)[0].who === 2, "it looks up at the friend");
  r.walk(b, 7);
  r.run(6);
  ok(
    b.pays.length === 1 && b.pays[0][0] === fee && b.pays[0][1] === 0,
    `a friend calms a moose that another player runs, for the whole fee (${JSON.stringify(b.pays)})`,
  );
  ok(a.pays.length === 0, "the player who only watched gets nothing");
  ok(!a.told.includes("calmLeave"), "and no line about it");
  const c = r.join(3, ...far(300));
  r.run(12);
  r.leave(a);
  r.leave(b);
  [c.x, c.z] = far(40);
  r.run(12);
  ok(own(c).length === 0, "a player who comes later finds no moose, even alone");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(14));
  const b = r.join(2, ...far(40, -1));
  a.x += (X - a.x) * 0.1;
  a.z += (Z - a.z) * 0.1;
  r.run(1);
  r.walk(b, 7);
  r.run(6);
  const pays = [...a.pays, ...b.pays].map((p) => p[0]).sort((x, y) => x - y);
  ok(pays.join() === [half, fee].join(), `two who calm it together: one whole fee, one half (${pays})`);
  ok(a.pays[0][1] === 0 && b.pays[0][1] === 1, "the longer one leads, and the helper is told who that was");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(60));
  const b = r.join(2, ...far(40, -1));
  r.run(1);
  r.walk(b, 6, 6);
  const states = new Set();
  let nearest = Infinity;
  for (let i = 0; i < 300; i++) {
    b.vx = i % 60 < 30 ? 5 : -5;
    r.step();
    const m = own(a)[0];
    if (m) {
      states.add(m.state);
      nearest = Math.min(nearest, Math.hypot(m.x - b.x, m.z - b.z));
    }
  }
  b.vx = 0;
  ok(states.has("agitated") && states.has("charge"), `a friend who rushes about upsets it (${[...states]})`);
  ok(!states.has("kick") && !a.told.includes("hit"), "it only bluffs at them, since a kick could not land");
  ok(!a.told.includes("charge") && !a.told.includes("agitated"), "the player who runs it is not warned of a charge at somebody else");
  r.run(20);
  ok(!a.pays.length && !b.pays.length && r.sent?.[1] === 0, "an upset moose pays nobody, and the room hears that it is over");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(60));
  const b = r.join(2, ...far(40, -1));
  const c = r.join(3, ...far(40));
  r.run(1);
  const m = own(a)[0];
  [b.x, b.z] = far(8, -1);
  [c.x, c.z] = far(12);
  for (let t = 0; t < 180 && m.held; t++) {
    c.vz = t % 20 < 10 ? 5 : -5;
    r.step();
  }
  ok(m.state === "agitated", `somebody running about next to it spoils it for a slow friend (${m.state})`);
  c.vz = 0;
}
{
  fresh();
  const r = new Room();
  const b = r.join(2, ...far(30));
  r.run(1);
  ok(own(b).length === 1, "alone, the second player runs their own");
  const look = [own(b)[0].antlers, own(b)[0].scale];
  const a = r.join(1, ...far(50, -1));
  r.run(1);
  ok(seen(b).length === 1 && own(b).length === 0 && own(a).length === 1, "when a lower id comes there is still one moose, not two");
  ok(own(a)[0].antlers === look[0] && own(a)[0].scale === look[1], "and it is the same one to look at");
  r.walk(b, 7);
  r.run(6);
  ok(b.pays.length === 1 && b.pays[0][0] === fee, "and can still be calmed");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(20));
  const b = r.join(2, ...far(40, -1));
  r.run(1);
  a.interior = true;
  r.run(8);
  ok(own(b).length === 1, "when the player who runs it goes indoors, the friend's game takes over");
  r.walk(b, 7);
  r.run(6);
  ok(b.pays.length === 1 && b.pays[0][0] === fee, "and the friend can calm it");
  a.interior = false;
  r.run(1);
  ok(!own(a).some((m) => m.held), "the first moose does not wait there when they come out");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(30));
  r.run(1);
  a.mode = "drive";
  [a.x, a.z] = far(8);
  r.run(20);
  ok(!a.pays.length, "a driver sitting in a car is not paid for the moose leaving");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(30));
  r.run(1);
  r.now = r.h.end - 0.1;
  r.step();
  ok(own(a)[0].state === "leave" && !a.pays.length && !r.sent, "at the end of the event it ambles off, unpaid and with no news");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(30));
  r.run(1);
  r.step(null);
  ok(!own(a)[0].held, "a clock jump past the event still lets the held moose go");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(30));
  const day = M.seedDay(r.h);
  r.run(1);
  a.glue.heard(day - 1, 5, true);
  r.run(0.1);
  ok(own(a)[0].held, "news of another day's moose is ignored");
  r.walk(a, 12);
  r.run(1);
  a.glue.heard(day, 5, false);
  ok(!a.pays.length && !own(a)[0].held, "word from somebody far away ends it but pays nothing");
  a.glue.heard(day, 5, true);
  ok(a.pays.length === 1 && a.pays[0].join() === `${half},5`, "word from somebody by the moose pays the helper");
  a.glue.heard(day, 5, true);
  ok(a.pays.length === 1, "once");
}
{
  const day = M.seedDay(happening());
  ok(day === DAY && M.validRoadMoose("done", [day, 0]) && M.validRoadMoose("done", [day, 12]), "the news is relayed");
  ok(
    ![
      ["prog", [day, 1]],
      ["done", [day]],
      ["done", [day, 1, 2]],
      ["done", [-1, 1]],
      ["done", [1e7, 1]],
      ["done", [day, 1e7]],
      ["done", [day, 1.5]],
      ["done", ["x", 1]],
    ].some(([op, d]) => M.validRoadMoose(op, d)),
    "anything else is not",
  );
  ok(
    /\w+\.qid===ROADMOOSE_QID&&!validRoadMoose\(\w+\.op,\w+\.data\)\)return/.test(flatSource(new URL("../worker/room.ts", import.meta.url))),
    "the room checks it before relaying",
  );
}
process.exit(bad ? 1 : 0);
