import { build } from "esbuild";
import { installBeasts } from "./helpers/beasts.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld, ROOT } from "./helpers/world.mjs";

installBrowserStubs();
/** what the player whose turn it is has saved: everybody has a browser of their own */
let kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
const W = await bundleWorld();
const out = await build({
  stdin: {
    contents: `
export { RoadMooseGlue, mooseFee, helperFee } from "./src/roadmoose/roadMoose.feature.ts";
export { FriendNoise } from "./src/player/friendNoise.ts";
export { emoteToBits } from "./src/player/emotes.ts";
export { VEHICLES } from "./src/net/protocol.ts";
export { ROADMOOSE_QID, validRoadMoose } from "./src/roadmoose/proto.ts";
export { validQuest } from "./src/net/protocol.ts";
export { doneEncounters } from "./src/events/done.ts";
export { seedDay } from "./src/events/schedule.ts";
export { MOOSE_STATES, mooseEngaged, MooseHerd } from "./src/npc/moose.ts";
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
  constructor(h = happening(), name = "sirkka") {
    this.name = name;
    this.sends = this.honks = 0;
    this.h = h;
    this.now = h.start + 5;
  }
  join(id, x, z, saved = new Map()) {
    kept = saved;
    const c = { saved, id, x, z, vx: 0, vz: 0, mode: "walk", interior: false, pays: [], told: [], bodies: [], obstacles: [] };
    c.herd = new M.MooseHerd(world, id);
    c.herd.nextT = Infinity;
    c.herd.sense = () => ({ vx: c.vx, vz: c.vz, vehicle: null, down: false });
    c.herd.onEvent = (e) => c.told.push(e);
    c.herd.hitPlayer = () => c.told.push("hit");
    c.herd.suppress = (mx, mz) => this.clients.some((o) => o.id < id && !o.interior && Math.hypot(o.x - mx, o.z - mz) < 90);
    c.glue = new M.RoadMooseGlue({
      herd: c.herd,
      spotTangent: () => [at[2], at[3]],
      self: () => (c.offline ? 0 : c.id),
      room: () => c.room ?? this.name,
      clock: () => this.now * 2,
      players: () => new Map(this.clients.filter((o) => o !== c).map((o) => [o.id, { cur: { x: o.x, z: o.z } }])),
      pay: (eur, lead) => c.pays.push([eur, lead]),
    });
    c.horns = [];
    c.cur = () => ({
      x: c.x,
      y: 0,
      z: c.z,
      mode: c.mode,
      flags: M.emoteToBits(c.emote ?? 0),
      veh: c.mode === "drive" ? M.VEHICLES.indexOf(c.car) + 1 : 0,
      interior: c.interior ? "bar" : "",
    });
    c.friends = new M.FriendNoise({
      herd: c.herd,
      kinds: M.VEHICLES,
      send: () => {
        this.honks++;
        for (const o of this.clients) if (o !== c) o.friends.heard({ cur: c.cur() });
      },
      sound: (kind, x, _y, z) => c.horns.push([kind, x, z]),
    });
    c.asFriend = { cur: c.cur() };
    this.clients.push(c);
    return c;
  }
  leave(c) {
    this.clients.splice(this.clients.indexOf(c), 1);
  }
  /** `dt` 0: everybody has the map open, which stops their world */
  step(h = this.h, dt = DT) {
    this.now += DT / 2;
    for (const c of this.clients) {
      c.x += c.vx * DT;
      c.z += c.vz * DT;
    }
    for (const c of this.clients) c.asFriend.cur = c.cur();
    for (const c of this.clients) {
      c.friends.watch(this.clients.filter((o) => o !== c).map((o) => o.asFriend));
      kept = c.saved;
      c.bodies.length = c.obstacles.length = 0;
      const cam = new M.Vector3(c.x, world.heightAt(c.x, c.z) + 2, c.z);
      const frustum = new M.Frustum();
      c.herd.update({
        dt,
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
      c.glue.update(this.now, DT, { x: c.x, z: c.z, speed, onFoot: !c.interior && c.mode === "walk" }, h, c.interior);
      c.herd.companyN = 0;
      if (!c.interior && c.glue.runs(c.x, c.z))
        for (const o of this.clients)
          if (o !== c && !o.interior && o.mode === "walk") {
            c.herd.meet(o.id, o.x, o.z, Math.atan2(-o.vx, -o.vz), Math.hypot(o.vx, o.vz), false);
          }
      const news = c.glue.outgoing(DT, this.now);
      if (news) this.relay(c, news);
    }
    for (const c of this.clients) c.herd.eachMirror((key, _m, age) => age > 5 && c.herd.unmirror(key));
    for (const c of this.clients)
      for (const o of this.clients) {
        if (o === c || c.interior || Math.hypot(o.x - c.x, o.z - c.z) > 150) continue;
        c.herd.list.forEach((m, i) => {
          if (m.active && Math.hypot(m.x - c.x, m.z - c.z) < 140 && (M.mooseEngaged(m) || m.crowd || !c.herd.suppress(m.x, m.z)))
            o.herd.mirror(c.id * 256 + i, m.x, m.y, m.z, m.yaw, m.v, M.MOOSE_STATES.indexOf(m.state), m.scale, m.calf, m.antlers);
        });
      }
  }
  relay(from, data) {
    const q = M.validQuest("done", M.ROADMOOSE_QID, data);
    if (!q || !M.validRoadMoose(q.op, q.data)) return ok(false, `the relay takes ${JSON.stringify(data)}`);
    this.sent = q.data;
    this.sends++;
    this.teller = from.id;
    for (const o of this.clients) {
      if (o === from) continue;
      kept = o.saved;
      o.glue.heard(from.id, q.data[0], q.data[1], Math.hypot(from.x - X, from.z - Z) < 200);
    }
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
  const back = again.join(3, ...far(40), a.saved);
  again.run(2);
  ok(own(back).length === 0 && again.sent?.[1] === 3, "after a reload the moose stays gone and the news goes on, under the new id");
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
  r.run(10);
  const before = r.sends;
  r.run(24);
  ok(r.teller === 1 && r.sends - before === 3, `only the one who ran it tells the room, every 8 s (${r.sends - before} in 24 s)`);
  r.leave(a);
  r.run(40);
  [b.x, b.z] = far(300);
  ok(r.teller === 2, "with the first teller gone, somebody else goes on telling it");
  const c = r.join(3, ...far(300));
  r.run(10);
  r.leave(b);
  [c.x, c.z] = far(40);
  r.run(6);
  ok(own(c).length === 0 && seen(c).length === 0, "so a player who joins later finds no moose, even alone");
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
  const a = r.join(1, ...far(24));
  const b = r.join(2, ...far(20, -1));
  r.run(1);
  r.walk(b, 3.5, 3);
  let upset = false;
  for (let i = 0; i < 1200; i++) {
    r.step();
    upset ||= own(a)[0]?.state === "charge" && own(a)[0].who === 2;
  }
  ok(upset, "a friend who walks up at full speed upsets it");
  ok(!["agitated", "charge"].includes(own(a)[0]?.state) && !!r.sent, `standing still by it does not keep it there for ever (${own(a)[0]?.state})`);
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
  a.glue.heard(5, day - 1, 5, true);
  r.run(0.1);
  ok(own(a)[0].held, "news of another day's moose is ignored");
  r.walk(a, 12);
  r.run(1);
  a.glue.heard(5, day, 5, false);
  ok(!a.pays.length && !own(a)[0].held, "word from somebody far away ends it but pays nothing");
  a.glue.heard(5, day, 5, true);
  ok(a.pays.length === 1 && a.pays[0].join() === `${half},5`, "word from somebody by the moose pays the helper");
  a.glue.heard(5, day, 5, true);
  ok(a.pays.length === 1, "once");
}
{
  const day = M.seedDay(happening());
  /** What a player beside the moose makes of word from one who has been `gap` metres away for a while. */
  const lie = (gap, { late = 0, visit = false, nap = 0, drop = false } = {}) => {
    fresh();
    const r = new Room();
    r.now = r.h.start + late;
    const a = r.join(1, ...far(30));
    const b = r.join(2, ...far(gap));
    r.run(5);
    if (visit) {
      [b.x, b.z] = far(100);
      r.run(3);
      [b.x, b.z] = far(gap);
      r.run(20);
    }
    if (drop) {
      a.offline = true;
      r.run(1);
      a.offline = false;
      r.run(8);
    }
    r.now += nap / 2;
    a.glue.heard(2, day, 2, false);
    return own(a)[0].held;
  };
  ok(lie(400), "word from somebody seen far away since the moose came is ignored");
  ok(!lie(130), "one who may have run the moose from further off is believed");
  ok(!lie(400, { visit: true }), "and so is one who has been near and walked away");
  ok(!lie(400, { nap: 20 }), "news that waited while this page slept is believed, since they may have come near meanwhile");
  ok(!lie(400, { drop: true }), "and so is news after a dropped connection");
  ok(!lie(400, { late: 20 }), "who came later doubts nobody, since the news may be passed on");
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
}
{
  fresh();
  const r = new Room();
  const b = r.join(2, ...far(12));
  r.run(1);
  ok(own(b)[0].state === "alert", "a moose already looks at the player who runs it");
  const a = r.join(1, ...far(200, -1));
  r.run(0.1);
  [a.x, a.z] = far(120, -1);
  r.run(0.2);
  b.mode = "drive";
  [a.x, a.z] = far(8, -1);
  r.run(1);
  ok(own(a).length === 0 && own(b)[0]?.who === 1, "a lower id who walks in gets no second moose, and it minds them");
  r.run(6);
  ok(a.pays[0]?.join() === `${fee},0` && !b.pays.length, `and they can calm it (${JSON.stringify([a.pays, b.pays])})`);
}
{
  fresh();
  const r = new Room();
  const b = r.join(2, ...far(135));
  r.run(0.1);
  [b.x, b.z] = far(100);
  r.run(1);
  [b.x, b.z] = far(135);
  const c = r.join(3, ...far(6, -1));
  r.run(6);
  ok(c.pays.length === 1, "it minds a friend for as long as they see it, up to 140 m from the player who runs it");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(30));
  const b = r.join(2, ...far(28));
  r.step();
  const m = b.herd.spawnAt(X, Z, X + 30, Z, "bull", "stand");
  m.held = m.crowd = true;
  b.glue.mine = b.glue.spawned = m;
  ok(own(a).length === 1 && own(b).length === 1, "two players can come with a moose each");
  r.run(0.2);
  ok(own(a).length === 1 && own(b).length === 0 && seen(b).length === 1, "one gives theirs up at once");
}
for (const [how, go] of [
  ["gets into a car", (c) => (c.mode = "drive")],
  ["goes indoors", (c) => (c.interior = true)],
  ["walks far away", (c) => ([c.x, c.z] = far(80))],
]) {
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(30));
  r.run(1);
  [a.x, a.z] = far(12);
  r.run(1);
  go(a);
  r.run(12);
  ok(!a.pays.length, `who stands by it for a second and then ${how} is not paid`);
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(30));
  const b = r.join(2, ...far(40, -1));
  r.run(1);
  [a.x, a.z] = far(12);
  r.run(1);
  a.interior = true;
  r.run(8);
  ok(own(b)[0]?.held && !r.sent, "somebody who goes indoors does not end the moose for the others");
  r.walk(b, 7);
  r.run(6);
  ok(b.pays[0]?.[0] === fee && !a.pays.length, "and the friend outside gets the whole fee");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(8));
  const b = r.join(2, ...far(14, -1));
  r.run(1);
  r.leave(b);
  r.run(1);
  a.offline = true;
  const h2 = r.sends;
  r.run(6);
  ok(a.pays.length === 1 && r.sends === h2, "calmed while the connection is down: paid, and the news waits");
  a.offline = false;
  a.id = 4;
  r.run(1);
  ok(r.sent?.[1] === 4, "then it goes out under the id the player has now");
  a.room = "elsewhere";
  const n = r.sends;
  r.run(20);
  ok(r.sends === n, "but never into another room");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(30));
  const b = r.join(2, ...far(6, -1));
  r.run(1);
  [a.x, a.z] = far(8);
  r.run(1.4);
  b.interior = true;
  r.run(4);
  ok(r.sent?.[1] === 1 && a.pays[0]?.[0] === fee, "a friend who has left the spot does not take the lead");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(30));
  const b = r.join(2, ...far(12, -1));
  r.run(5);
  b.mode = "drive";
  r.run(0.5);
  [b.x, b.z] = far(35, -1);
  b.mode = "walk";
  [a.x, a.z] = far(12);
  r.run(1);
  [a.x, a.z] = far(8);
  r.run(2);
  ok(a.pays[0]?.[0] === fee && !b.pays.length, "somebody who gets into a car and out again starts over");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(8));
  const b = r.join(2, ...far(40, -1));
  r.run(2.5);
  [b.x, b.z] = far(12, -1);
  r.run(4);
  ok(a.pays.length === 1 && !b.pays.length, "a friend who only came at the last second gets nothing");
}
{
  fresh();
  const r = new Room();
  const a = r.join(1, ...far(60));
  const b = r.join(2, ...far(10, -1));
  r.run(1);
  const m = own(a)[0];
  for (let i = 0; i < 400 && m.state !== "charge"; i++) {
    b.vx = i % 40 < 20 ? 5 : -5;
    r.step();
  }
  const was = m.state;
  a.told.length = 0;
  r.leave(b);
  r.run(3);
  ok(was === "charge" && m.state === "leave" && !a.told.length, "when the friend it charges at is gone it gives up, without a word to the others");
}
{
  /** A waiting moose that player 1 runs, and what becomes of it when player 2 does `act` from `gap` metres away. */
  const scare = (gap, act) => {
    fresh();
    const r = new Room();
    const a = r.join(1, ...far(60));
    const b = r.join(2, ...far(gap, -1));
    r.run(1);
    act(r, b);
    r.run(1);
    return { r, a, b, state: own(a)[0].state, copy: seen(b)[0]?.state };
  };
  const honk = (car) => (r, b) => {
    b.mode = "drive";
    b.car = car;
    b.friends.honk(car, b.x, b.z);
  };
  const near = scare(70, honk("van"));
  ok(near.state === "flee" && near.copy === "flee", `a friend's horn 70 m away sends the moose off for both (${near.state}, ${near.copy})`);
  ok(near.a.horns.length === 1 && near.a.horns[0].join() === ["van", near.b.x, near.b.z].join(), "and the others hear it from the friend's van");
  ok(near.a.told.includes("scared"), "the player who runs the moose is told why it left");
  near.r.run(3);
  ok(!near.a.pays.length && !near.b.pays.length && near.r.sent?.[1] === 0, "nobody is paid for a moose scared off by a horn");
  near.b.friends.honk("van", near.b.x, near.b.z);
  ok(near.r.honks === 1, "honking at a moose that already runs is not sent");

  const out = scare(85, honk("car"));
  ok(out.copy === "stand" && out.r.honks === 0, "a horn that no moose hears is not sent");
  ok(scare(30, honk("kicksled")).r.honks === 0, "a kicksled bell is not heard 30 m away");
  ok(scare(15, honk("kicksled")).state === "flee", "but it is at 15 m");
  const alone = scare(100, honk("car"));
  alone.a.mode = "drive";
  alone.a.car = "car";
  alone.a.friends.honk("car", alone.a.x, alone.a.z);
  ok(alone.r.honks === 1 && alone.b.horns.length === 1, "the others also hear the horn of the player who runs the moose");

  const paused = scare(30, (r, b) => {
    honk("car")(r, b);
    r.step(r.h, 0);
  });
  ok(paused.state === "flee", "a horn that sounds while the map is open is heard when it closes");

  const lies = scare(30, (r, b) => r.clients[0].friends.heard({ cur: b.cur() }));
  ok(lies.state !== "flee" && !lies.a.horns.length, "a horn from somebody who is not driving is ignored");
  const parked = scare(30, (r, b) => r.clients[0].friends.heard({ cur: { ...b.cur(), mode: "drive", veh: 1, interior: "bar" } }));
  ok(parked.state !== "flee", "so is one from indoors");
  const gone = scare(30, (r) => r.clients[0].friends.heard(undefined));
  ok(gone.state !== "flee", "and so is one from somebody who has left");

  const gesture = (id) => (_r, b) => (b.emote = id);
  ok(scare(40, gesture(1)).state === "flee", "a friend's loud gesture 40 m away scares it");
  ok(scare(40, gesture(2)).state !== "flee", "a quiet one does not");
  ok(scare(50, gesture(1)).state !== "flee", "nor does a loud one further off");
  const held = scare(60, gesture(1));
  [held.b.x, held.b.z] = far(30, -1);
  held.r.run(1);
  ok(own(held.a)[0].state !== "flee", "a gesture is heard where it starts, not where a friend still making it goes");
  const driver = scare(40, (_r, b) => {
    b.mode = "drive";
    b.car = "car";
    b.emote = 1;
  });
  ok(driver.state !== "flee", "one from somebody at the wheel does not count");
  const indoors = scare(40, (_r, b) => {
    b.interior = true;
    b.emote = 1;
  });
  ok(indoors.state !== "flee", "nor one made indoors");
}
process.exit(bad ? 1 : 0);
