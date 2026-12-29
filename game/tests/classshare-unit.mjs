import { installBody } from "./helpers/body.mjs";
import { build } from "./helpers/build.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { friendState } from "./helpers/friend.mjs";

const out = await build({
  stdin: {
    contents: `export { installBody } from "./src/npc/body/mesh.ts"; export { Skiers } from "./src/npc/skiers.ts"; export { makeLook } from "./src/npc/look.ts"; export { Rng } from "./src/npc/rng.ts"; export { lookToWire } from "./src/npcshare/wire.ts"; export { SharedLesson } from "./src/jobs/lessonShare.ts"; export { SkiClass } from "./src/jobs/lesson.ts"; export { Actors } from "./src/events/actors.ts"; export * from "./src/net/protocol.ts"; export { NpcShare } from "./src/npcshare/share.ts"; export { RemotePlayer, sampleFrom } from "./src/net/remotes.ts"; export { PerspectiveCamera } from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
installBrowserStubs();
document.documentElement = { classList: { add: noop } };

const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`).catch((e) => {
  console.log(`FAIL load: ${String(e).slice(0, 300)}`);
  process.exit(1);
});
installBody(m);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const down = [
  [0, 0],
  [0, -1200],
];
const slope = {
  heightAt: (_x, z) => 200 + z * 0.2,
  collide: () => false,
  features: { pistes: [{ type: "downhill", difficulty: "novice", points: down }], lifts: [], spawns: [], buildings: [] },
};
const school = { lift: "l", base: [0, -1200], liftDir: [0, 1], top: [0, 0], bottom: [0, -1200], down: [0, -1], length: 1200 };
const none = { list: [], eachMirror: noop, shareable: noop };
const FX = m.FX_NPCS | m.FX_CROWD | m.FX_SKIERS;

/** players in one room, each with its own camera, skiers and ski school; messages go through the room's entry check */
function room(ids, teacherId, buildings = []) {
  const world = { ...slope, features: { ...slope.features, buildings } };
  const g = { clock: 1000, players: [] };
  for (const id of ids) {
    const p = { id, on: true, map: false, x: 0, z: id === teacherId ? -4 : 30, interior: null, inbox: [], outbox: [], bodies: [], sent: [], batch: 0 };
    p.flush = () => {
      if (p.choked) return;
      // the room stamps a message when it gets it
      for (const l of p.outbox.splice(0)) for (const o of g.players) if (o !== p && p.on && o.on) o.inbox.push(["L", p.id, g.clock - (g.late ?? 0), ...l]);
    };
    p.camera = new m.PerspectiveCamera(60, 1.6, 0.1, 2000);
    p.skiers = new m.Skiers(world, id);
    p.actors = new m.Actors();
    p.place = { school, cls: new m.SkiClass(school), shown: true, away: 0 };
    p.job = null;
    p.remotes = new Map();
    g.players.push(p);
  }
  const wire = (p, look) => {
    p.camera.position.set(p.x, world.heightAt(p.x, p.z) + 4, p.z + 6);
    p.camera.rotation.y = look;
    p.camera.updateMatrixWorld();
  };
  for (const p of g.players) {
    p.look = 0;
    p.lesson = new m.SharedLesson(
      p.actors,
      [p.place],
      () => p.job,
      (x, z) => p.share.watched(x, z),
      (q) => {
        q.shown = false;
      },
    );
    p.share = new m.NpcShare({
      npcs: {
        moose: { ...none },
        bears: { ...none },
        walkers: { ...none },
        pisteSkiers: p.skiers,
        riders: { glides: () => false },
        forest: { ...none, clearMirrors: noop, unmirror: noop, shareableHunters: noop, shareableScenes: noop },
        police: { shared: noop },
        collisionBodies: p.bodies,
        extras: [],
        batch: { resume: () => false },
      },
      net: { client: { isOnline: true, watch: false }, serverFx: FX, selfId: p.id, remotes: { map: p.remotes, serverNow: () => g.clock } },
      world,
      scene: { add: noop },
      camera: p.camera,
      getState: () => ({ interior: p.interior, player: { x: p.x, y: 0, z: p.z, yaw: 0, mode: "ski" } }),
      send: (msg) => {
        const list = m.validNpcEntries(msg, 1, (x, z, kind) => m.npcInRange(kind, Math.hypot(p.x * 100 - x, p.z * 100 - z)));
        p.sent = list;
        p.outbox.push(list);
        p.flush();
        return true;
      },
      openText: () => null,
    });
    p.share.classes = p.lesson;
    wire(p, 0);
    p.share.frame(0.1, false, false);
  }
  const T = g.players.find((p) => p.id === teacherId);
  g.keys = () => [0, 1, 2].map((k) => `lesson:l:${T.batch}:${k}`);
  g.pupils = () => T.place.cls.pupils;
  g.start = () => {
    T.job = T.place;
    T.actors.begin();
    T.place.cls.start(T.x, T.z);
    T.lesson.start(
      g.keys(),
      g.keys().map((k) => T.actors.get(k, "kid", "kid")),
      g.pupils(),
    );
  };
  g.end = () => {
    T.lesson.end();
    T.job = null;
  };
  g.run = (seconds, { speed = 0, each, dt: tick = 0.1 } = {}) => {
    for (let i = 0; i < Math.round(seconds / tick); i++) {
      g.clock += tick * 1000;
      // performance.now() times who was heard lately
      wall += tick * 1000;
      if (!T.map) {
        T.z -= speed * tick;
        if (T.job) T.place.cls.step(tick, 0, T.z, speed, true, false);
      }
      for (const p of g.players) {
        for (const o of g.players)
          if (o !== p && !(p.gone ?? []).includes(o.id)) p.remotes.set(o.id, { cur: { x: o.x, z: o.z, interior: o.interior ?? "", mode: "ski" } });
        for (const id of p.gone ?? []) p.remotes.delete(id);
        if (p.hidden) {
          for (const msg of p.inbox.splice(0)) p.share.onWire(msg);
          continue;
        }
        wire(p, p.look);
        const dt = p.map ? 0 : tick;
        for (const k of p.skiers.skiers) if (k.active && dt) k.z -= 3 * tick;
        if (dt) {
          p.actors.begin();
          if (p !== T && p.job) for (const l of p.lesson.led) p.actors.get(l.key, "kid", "kid");
          if (p === T && T.job)
            g.pupils().forEach((k, n) => {
              const a = T.actors.get(g.keys()[n], "kid", "kid");
              T.actors.set(a, k.x, world.heightAt(k.x, k.z), k.z, Math.atan2(-k.dirX, -k.dirZ), k.down > 0 ? "hurt" : "ski", k.v);
            });
          p.actors.end();
        }
        p.lesson.frame(dt);
        if (!p.stalled) for (const msg of p.inbox.splice(0)) p.share.onWire(msg);
        p.share.frame(dt, !p.map, !!p.interior);
        if (dt && !p.interior)
          p.actors.draw({ cam: p.share.sight.cam, frustum: p.share.sight.frustum, world, dt, time: g.clock / 1000, bodies: [], batch: { add: noop } });
      }
      each?.();
    }
  };
  /** children a player sees: copies, skiers it runs itself and its own class */
  g.seen = (p) => ({
    copies: [...p.share.copies.values()].filter((c) => c.r.look.scale < 0.8),
    mine: p.skiers.skiers.filter((k) => k.active && k.look.scale < 0.8),
  });
  g.count = (p) => g.seen(p).copies.length + g.seen(p).mine.length;
  g.beside = (p) => g.seen(p).copies.every((c) => g.pupils().some((k) => Math.hypot(k.x - c.r.cur.x, k.z - c.r.cur.z) < 5));
  /** seconds in which everyone hears that everyone is there, then the class sets off */
  g.begin = () => {
    g.run(5);
    g.start();
    g.run(1);
  };
  return Object.assign(g, { T, others: g.players.filter((p) => p !== T) });
}
let wall = 1e6;
performance.now = () => wall;
const follow = (g) => () => {
  for (const p of g.others) p.z = g.T.z + 25;
};

{
  const g = room([7, 3], 7);
  const { T } = g;
  const [W] = g.others;
  g.run(5);
  check(g.count(W) === 0 && W.place.shown, "a class that still waits for its teacher is not sent");
  g.start();
  g.run(0.6);
  check(g.count(W) === 3, "a friend in view of the top sees the three children set off, also one with a lower id");
  check(!W.place.shown && W.place.away > 0, "the class waiting on the friend's screen gives way to them");
  g.run(15, { speed: 4, each: follow(g) });
  check(g.count(W) === 3 && g.beside(W), "the friend sees them follow the teacher");
  g.pupils()[1].down = 14;
  g.run(1);
  check(g.seen(W).copies.filter((c) => c.flags & m.F.down).length === 1, "a child that falls lies down on the friend's screen");
  T.place.cls.pullUp(1);
  g.run(1);
  check(
    g.seen(W).copies.every((c) => !(c.flags & m.F.down)),
    "it gets up there when the teacher pulls it up",
  );
  const kept = g.seen(W).copies;
  T.map = true;
  g.run(150);
  check(
    g.seen(W).copies.length === 3 && g.seen(W).copies.every((c, i) => c === kept[i]) && g.beside(W),
    "while the teacher reads the map, however long, the children wait in place",
  );
  T.map = false;
  g.run(3, { speed: 4, each: follow(g) });
  check(g.seen(W).copies.length === 3 && g.count(W) === 3 && g.count(T) === 0 && g.beside(W), "and go on with the teacher afterwards");
  T.share.reset();
  T.share.nextSlot = 40;
  g.run(6, { speed: 4, each: follow(g) });
  check(g.count(W) === 3 && g.beside(W), "a teacher who reconnected leaves no second set of children behind");
}
for (const [away, name, long] of [
  ["map", "reading the map", 50],
  ["map", "reading the map", 25],
  ["interior", "indoors", 50],
  ["hidden", "in another tab", 25],
]) {
  let most = 0;
  let mine = 0;
  let ok = true;
  for (let phase = 0; phase < 4; phase += 0.4) {
    const g = room([7, 3], 7);
    const [W] = g.others;
    g.begin();
    g.run(5 + phase, { speed: 4, each: follow(g) });
    W[away] = away === "interior" ? "bar" : true;
    g.run(long, { speed: 2 });
    W[away] = away === "interior" ? null : false;
    W.z = g.T.z + 25;
    g.run(12, {
      speed: 2,
      each: () => {
        most = Math.max(most, g.count(W));
        mine = Math.max(mine, g.seen(W).mine.length);
      },
    });
    ok &&= g.seen(W).copies.length === 3 && g.beside(W) && g.count(g.T) === 0;
  }
  check(ok && most === 3 && mine === 0, `a friend who was ${name} for ${long} s sees each child once, with the teacher`);
}
for (const leads of [true, false]) {
  const g = room([7, 3], 7);
  const { T } = g;
  const [W] = g.others;
  W.job = W.place;
  if (leads)
    W.lesson.start(
      g.keys(),
      g.keys().map((k) => W.actors.get(k, "kid", "kid")),
      W.place.cls.pupils,
    );
  g.begin();
  g.run(4, { speed: 3, each: follow(g) });
  check(
    g.seen(W).copies.length === 3 && g.seen(T).copies.length === (leads ? 3 : 0) && W.place.shown,
    `a friend who ${leads ? "leads a class" : "has a class waiting"} at the same school sees yours while skiing behind you`,
  );
}
{
  const g = room([7, 3], 7);
  const { T } = g;
  const [W] = g.others;
  g.begin();
  g.run(6, { speed: 4, each: follow(g) });
  g.end();
  g.run(3);
  T.interior = "bar";
  let fewest = 3;
  let mine = 0;
  const from = g.seen(W).copies.map((c) => [c.r.cur.x, c.r.cur.z]);
  g.run(10, {
    each: () => {
      fewest = Math.min(fewest, g.seen(W).copies.length);
      mine = Math.max(mine, g.seen(W).mine.length);
    },
  });
  const moved = g.seen(W).copies.every((c, i) => Math.hypot(c.r.cur.x - from[i][0], c.r.cur.z - from[i][1]) > 6);
  check(
    fewest === 3 && mine === 0 && moved && g.seen(W).copies.every((c) => c.r.cur.mode === "walk"),
    "children on their way home walk on in view when the teacher goes indoors",
  );
}
{
  const g = room([7, 3], 7);
  const { T } = g;
  const [W] = g.others;
  g.begin();
  g.run(5, { speed: 4, each: follow(g) });
  T.on = false;
  g.run(12);
  check(g.seen(W).copies.length === 3, "the children wait while the room still keeps the place of a teacher who went silent");
  T.on = true;
  g.run(4, { speed: 4, each: follow(g) });
  check(g.count(W) === 3 && g.beside(W) && g.count(T) === 0, "a teacher back after a short drop goes on with them");
  T.on = false;
  W.gone = [T.id];
  g.run(2);
  check(g.seen(W).mine.length === 3 && g.seen(W).copies.length === 0, "when the teacher drops out of the game, the children in view ski on");
  g.run(14, { each: () => (W.z -= 0.3) });
  T.on = true;
  W.gone = [];
  let twin = 0;
  g.run(8, { each: () => (twin = Math.max(twin, g.count(T), g.count(W) - 3)) });
  check(twin === 0, "when the teacher is back, neither of them sees a child twice");
  W.look = Math.PI;
  g.run(4);
  W.look = 0;
  g.run(4);
  check(g.seen(W).copies.length === 3 && g.count(W) === 3 && g.beside(W), "once the friend has looked away, they are the teacher's children again");
}
{
  const g = room([7, 3], 7);
  const [W] = g.others;
  g.begin();
  g.run(5, { speed: 4, each: follow(g) });
  W.interior = "bar";
  g.run(3);
  g.end();
  g.run(25);
  W.interior = null;
  check(g.count(W) === 0, "a friend who misses the end of the lesson finds no children left standing");
}
{
  const g = room([7, 3, 9], 7);
  const { T } = g;
  g.begin();
  g.run(10, { speed: 4, each: follow(g) });
  T.z -= 20;
  g.end();
  g.run(8);
  const walking = (p) => g.seen(p).copies.filter((c) => !(c.flags & m.F.hasSkis)).length;
  check(
    g.others.every((p) => walking(p) === 3 && g.count(p) === 3) && T.actors.count === 3,
    "after the lesson two friends each see three children walk home, though the teacher looks away",
  );
  check(
    g.others.every((p) => g.seen(p).copies.every((c) => c.walk && !(c.r.cur.flags & m.F.hasSkis))),
    "with no skis on the shoulder",
  );
  const hit = T.actors.get(g.keys()[2], "kid", "kid");
  hit.fight = { mode: "angry" };
  T.bodies.push(hit);
  T.z += 12;
  g.run(1);
  check(
    g.others.every((p) => g.count(p) === 3),
    "a child hit on the way home stays one child",
  );
  hit.fight = null;
  T.bodies.length = 0;
  for (const p of g.others) p.look = Math.PI;
  let most = 0;
  g.run(130, { each: () => (most = Math.max(most, ...g.players.map((p) => g.count(p)))) });
  check(most <= 3, "nobody sees more than three children while they go");
  check(
    g.players.every((p) => g.count(p) === 0) && T.actors.count === 0 && !T.sent.some((e) => e[1] === m.NPC_KIND.skier),
    "in the end they are gone on every screen",
  );
}
{
  const g = room([7, 3], 7);
  const { T } = g;
  const [W] = g.others;
  g.begin();
  g.run(8, { speed: 3, each: follow(g) });
  T.z -= 200;
  g.run(1);
  g.end();
  g.run(10);
  check(g.count(W) === 3 && g.seen(W).copies.every((c) => c.age < 1), "a class its teacher lost far away walks home instead of standing still");
}
{
  const g = room([7, 3], 7);
  const [W] = g.others;
  g.begin();
  const entry = (id, look, flags) => {
    const e = [1, m.NPC_KIND.skier, 0, 20000, 0, 0, 300, m.F.grounded | m.F.hasSkis | flags];
    m.lookToWire(look, e);
    W.remotes.set(id, { cur: { x: 0, z: 0, interior: "", mode: "ski" } });
    W.share.onWire(["L", id, g.clock, e]);
  };
  g.run(8, { speed: 4 });
  const look = g.seen(W).copies[0].r.look;
  entry(9, look, m.F.plough);
  check(g.count(W) === 3, "another player's version of a child whose teacher is here is not drawn beside it");
  W.place.shown = true;
  entry(9, m.makeLook(new m.Rng(77), "ski"), 0);
  check(W.place.shown, "an ordinary skier passing the top leaves the waiting class there");
  entry(11, look, m.F.plough | m.SKI_PUPIL);
  check(g.count(W) === 4 && !W.place.shown, "a second teacher's child is shown, also when it looks like one of the first class");
}
/** a lesson that ends at the friend's feet, then `seconds` of the way home: what the friend sees move, come and go in view */
function walkHome({ buildings, before = 6, seconds, dt = 0.1, behind = false, cutOff = false, late = 0, events = [] }) {
  const g = room([7, 3], 7, buildings);
  const { T } = g;
  const [W] = g.others;
  g.begin();
  g.run(before, { speed: 4, each: follow(g) });
  if (cutOff) {
    T.on = false;
    g.run(3, { speed: 4, each: follow(g) });
  }
  g.end();
  g.run(1.5);
  g.late = late;
  const r = { g, W, step: 0, back: 0, stood: 0, askew: 0, turned: 0, looked: 0, came: 0, went: 0, inside: 0, most: 0 };
  const first = g.seen(W).copies[0].r.look.seed;
  const sights = () => new Map(g.seen(W).copies.map((c) => [c.r.look.seed, { ...c.r.cur }]));
  let was = sights();
  let looked = W.look;
  let t = 0;
  g.run(seconds, {
    dt,
    each: () => {
      t += dt;
      const c0 = g.seen(W).copies.find((c) => c.r.look.seed === first);
      if (behind && c0) {
        const { x, z, yaw } = c0.r.cur;
        [W.x, W.z, W.look] = [x + Math.sin(yaw) * 14, z + Math.cos(yaw) * 14 - 6, yaw];
      }
      const now = sights();
      const inView = (s) => !W.share.farOff(s.x, s.z) && W.share.inView({ r: { cur: s } });
      if (W.look === looked) {
        for (const [k, s] of now) {
          const q = was.get(k);
          if (!q) {
            if (inView(s)) r.came++;
            continue;
          }
          if (!inView(s)) continue;
          const [dx, dz] = [s.x - q.x, s.z - q.z];
          r.step = Math.max(r.step, Math.hypot(dx, dz));
          r.looked++;
          if (Math.abs(s.yaw - q.yaw) > 0.3) r.turned++;
          else if (Math.hypot(dx, dz) > 0.05) r.askew = Math.max(r.askew, Math.abs(Math.sin(Math.atan2(-dx, -dz) - s.yaw)));
          if (Math.abs(s.yaw - q.yaw) < 0.01) r.back = Math.max(r.back, Math.sin(s.yaw) * dx + Math.cos(s.yaw) * dz);
          if (Math.hypot(dx, dz) < 0.01) r.stood++;
        }
        for (const [k, q] of was) if (!now.has(k) && inView(q)) r.went++;
      }
      for (const s of now.values()) if ((buildings ?? []).some(({ box: [x0, z0, x1, z1] }) => s.x > x0 && s.x < x1 && s.z > z0 && s.z < z1)) r.inside++;
      r.most = Math.max(r.most, g.count(W));
      looked = W.look;
      was = now;
      while (events.length && events[0][0] <= t) events.shift()[1](T, W);
    },
  });
  r.kept = g.seen(W).copies.some((c) => c.r.look.seed === first);
  return r;
}
const goIn = (T) => (T.interior = "bar");
const comeOut = (T) => (T.interior = null);
const steady = (r) => r.step < 0.25 && r.back < 0.02 && !r.came && !r.went && r.most === 3;
{
  const r = walkHome({ seconds: 20 });
  check(steady(r) && !r.stood, "children walk home at an even pace on the friend's screen");
}
{
  const box = (x0, z0, x1, z1) => ({
    box: [x0, z0, x1, z1],
    points: [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ],
  });
  const yard = [box(-30, -80, -12, 40), box(12, -80, 30, 40), box(-12, -80, 12, -50), box(-12, 20, 12, 40)];
  const stalls = [2, 6, 10, 14, 18].flatMap((t) => [
    [t, (T) => (T.choked = true)],
    [
      t + 0.9,
      (T) => {
        T.choked = false;
        T.flush();
      },
    ],
  ]);
  for (const [where, dts, events] of [
    ["indoors", [0.1, 0.035], [[2, goIn]]],
    ["beside them", [0.1, 0.035, 0.02, 1 / 60], []],
    ["on a stalling connection", [0.035, 1 / 60], stalls],
  ]) {
    let ok = true;
    for (const dt of dts) {
      const r = walkHome({ buildings: yard, seconds: 40, dt, events: [...events] });
      ok &&= r.turned >= 2 && r.askew < 0.75 && r.looked > 300 && r.inside === 0 && steady(r) && r.stood <= 2 && r.step < 0.03 + dt * 2;
    }
    check(ok, `with the teacher ${where} they turn along the walls they meet, never into a building or backwards`);
  }
}
{
  const r = walkHome({
    seconds: 40,
    events: [
      [2, goIn],
      [20, comeOut],
    ],
  });
  check(steady(r), "a teacher who comes out again does not pull the children in the friend's view back");
}
{
  const r = walkHome({
    seconds: 40,
    events: [
      [2, goIn],
      [4, (_T, W) => (W.look = Math.PI)],
      [12, (_T, W) => (W.look = 0)],
      [20, comeOut],
    ],
  });
  check(!r.came && !r.went && r.most === 3, "children the friend lost sight of do not appear in view when the teacher comes out");
}
{
  const r = walkHome({ seconds: 150, behind: true, events: [[2, goIn]] });
  check(r.kept, "a child the friend walks behind does not vanish, however long it takes");
  r.W.look += Math.PI;
  r.g.run(3);
  check(r.g.count(r.W) === 0, "it is gone once the friend looks away");
}
{
  const r = walkHome({ seconds: 110, behind: true });
  check(r.kept && r.came === 0 && !r.stood && r.step < 0.25 && r.most === 3, "nor when it is gone from its teacher's own game");
}
{
  const r = walkHome({
    seconds: 40,
    behind: true,
    events: [
      [2, goIn],
      [20, comeOut],
    ],
  });
  check(r.kept && r.most === 3 && r.g.seen(r.W).copies.length > 0, "nor does it get a double behind the friend's back when the teacher comes out");
  const n = r.g.count(r.W);
  const [, slot] = [...r.g.T.share.owned.values()].map((o) => [o, o.slot]).at(-1) ?? [0, 0];
  for (let k = 0; k <= slot; k++) {
    const e = [k, m.NPC_KIND.person, 0, 20000, 0, 0, 0, m.F.grounded];
    m.lookToWire(m.makeLook(new m.Rng(99 + k), "street"), e);
    r.W.share.onWire(["L", 7, r.g.clock, e]);
  }
  check(r.g.count(r.W) === n, "nor turn into someone else its teacher sends later");
}
for (const [name, away] of [
  ["reads the map", "map"],
  ["looks at another tab", "hidden"],
]) {
  const r = walkHome({
    seconds: 40,
    events: [
      [2, (T) => (T[away] = true)],
      [12, (T) => (T[away] = false)],
    ],
  });
  check(steady(r) && !r.stood, `they walk on while the teacher ${name}`);
}
{
  const r = walkHome({ seconds: 20, cutOff: true, events: [[2, (T) => (T.on = true)]] });
  check(
    r.step < 0.25 && !r.came && !r.went && r.most === 3,
    "when the lesson ended while the teacher was cut off, they set off from where the friend sees them",
  );
}
{
  const g = room([7, 3], 7);
  const { T } = g;
  const [W] = g.others;
  g.begin();
  g.run(5, { speed: 4, each: follow(g) });
  T.on = false;
  W.gone = [T.id];
  g.run(2);
  g.end();
  T.on = true;
  W.gone = [];
  T.share.reset();
  T.share.nextSlot = 40;
  let copies = 0;
  g.run(4, { each: () => (copies = Math.max(copies, g.seen(W).copies.length)) });
  check(copies === 0 && g.seen(W).mine.length === 3, "children who ski on in the friend's view stay there when the teacher is back without a class");
}
for (const [side, name] of [
  ["stalled", "friend's"],
  ["choked", "teacher's"],
]) {
  let ok = true;
  for (const [every, off] of [
    [60, 0.6],
    [60, 0.9],
    [60, 1.2],
    [60, 1.4],
    [1.7, 0.8],
  ])
    for (let phase = 0; phase < 0.4; phase += 0.13) {
      const events = [];
      const of = (T, W) => (side === "stalled" ? W : T);
      for (let t = 2 + phase; t < 15; t += every)
        events.push(
          [t, (T, W) => (of(T, W)[side] = true)],
          [
            t + off,
            (T, W) => {
              of(T, W)[side] = false;
              T.flush();
            },
          ],
        );
      const r = walkHome({ seconds: 16, dt: 0.035, events });
      ok &&= r.step < 0.15 && r.back < 0.01 && !r.came && !r.went && r.most === 3;
    }
  check(ok, `stalls of the ${name} connection throw no child back`);
}
{
  const newSlots = (T) => {
    T.share.reset();
    T.share.nextSlot = 60;
  };
  const r = walkHome({ seconds: 20, events: [[3, newSlots]] });
  check(
    steady(r) && !r.stood && r.g.seen(r.W).copies.every((c) => !c.stray && c.age < 1),
    "a teacher who reconnects on the way goes on steering the same children",
  );
}
{
  const r = walkHome({
    seconds: 13,
    events: [
      [2, goIn],
      [8, comeOut],
      [
        10,
        (T) => {
          for (const a of T.actors.map.values()) a.fight = { mode: "angry" };
          T.bodies.push(...T.actors.map.values());
        },
      ],
    ],
  });
  check(steady(r), "a fight their teacher sees later neither doubles nor moves the children the friend watches");
}
for (const [where, events] of [
  ["", []],
  [" while the teacher goes indoors", [[5, goIn]]],
  [
    " and walks on",
    [
      [
        6,
        (T) => {
          for (const a of T.actors.map.values()) a.fight = null;
          T.bodies.length = 0;
        },
      ],
    ],
  ],
]) {
  for (const dt of [0.035, 1 / 60]) {
    const hit = (T) => {
      const [a] = T.actors.map.values();
      a.fight = { mode: "stagger" };
      T.bodies.push(a);
    };
    const r = walkHome({ seconds: 20, dt, late: 150, events: [[4, hit], ...events] });
    check(
      r.step < 0.03 + dt * 2 && !r.came && !r.went && r.most === 3,
      `a child hit on the way home${where} neither jumps nor vanishes on the friend's screen (${dt.toFixed(3)} s frames)`,
    );
  }
}
{
  const g = room([7, 3, 9], 7);
  const W = g.others[0];
  g.begin();
  g.run(6, { speed: 4, each: follow(g) });
  g.end();
  g.run(2);
  g.T.interior = "bar";
  g.run(4);
  const e = [1, m.NPC_KIND.skier, 0, 20000, 9000, 0, 130, m.F.grounded | m.SKI_PUPIL];
  m.lookToWire(g.seen(W).copies[0].r.look, e);
  W.share.onWire(["L", 9, g.clock, e]);
  check(g.seen(W).copies.length === 4, "another teacher's child walking home is shown, also when it looks like one the friend still watches");
}
{
  const villager = (seed) => ({ x: 0, y: 200, z: -12, yaw: 0, kind: "person", fight: { mode: "angry" }, look: m.makeLook(new m.Rng(seed), "street") });
  const brawl = ({ away, dt = 0.035, aside = 0, look = 0, door = false }) => {
    const g = room([7, 3], 7);
    const { T } = g;
    const [W] = g.others;
    const v = villager(5);
    T.bodies.push(v);
    if (door) W.bodies.push({ ...v, fight: null });
    const r = { fewest: 9, most: 0, step: 0, far: 0, swaps: 0, W, g, v };
    let was = null;
    const watch = {
      dt,
      each: () => {
        const list = [...W.share.copies.values()];
        r.fewest = Math.min(r.fewest, list.length);
        r.most = Math.max(r.most, list.length);
        const at = list[0]?.r.cur;
        if (at && was) r.step = Math.max(r.step, Math.hypot(at.x - was.x, at.z - was.z));
        if (was && was.of !== list[0]) r.swaps++;
        r.off = at ? Math.hypot(at.x - v.x, at.z - v.z) : Infinity;
        was = at && { x: at.x, z: at.z, of: list[0] };
      },
    };
    g.run(5, { dt });
    g.run(2, watch);
    T.interior = "bar";
    g.run(away, watch);
    r.walked = r.off;
    W.look = look;
    T.interior = null;
    v.x += aside;
    g.run(1, watch);
    r.soon = r.off;
    g.run(7, watch);
    r.after = r.off;
    r.again = () => {
      T.interior = "bar";
      g.run(9, watch);
      r.walked = r.off;
      T.interior = null;
      g.run(8, watch);
      r.after = r.off;
    };
    return r;
  };
  for (const away of [3, 6, 9, 14]) {
    const r = brawl({ away });
    check(
      r.fewest === 1 && r.most === 1 && r.swaps === 0 && r.step < 0.035 * 5 && r.after < 0.5 && (away < 6 || r.walked > 0.5),
      `a villager whose fight goes quiet for ${away} s walks off, and is one and the same in the next fight (${r.walked.toFixed(1)} m off, then ${r.after.toFixed(1)} m)`,
    );
  }
  const far = brawl({ away: 9, aside: 25 });
  check(far.fewest === 1 && far.most === 1 && far.soon < 0.5 && far.after < 0.5, "one who fights again far from there is shown there, and only there");
  const behind = brawl({ away: 9, look: Math.PI });
  check(behind.most === 1 && behind.after < 0.5, "nor is there a second one behind the friend's back");
  const door = brawl({ away: 14, door: true });
  check(
    door.fewest === 0 && door.most === 1 && door.walked === Infinity && door.after < 0.5,
    "a bouncer who stands at the door in the friend's game does not also walk down the street",
  );

  const thrice = brawl({ away: 9 });
  thrice.again();
  check(
    thrice.fewest === 1 && thrice.most === 1 && thrice.swaps === 0 && thrice.walked > 0.5 && thrice.after < 0.5,
    "a villager walks off and comes back a second time too",
  );

  const walkedOff = () => {
    const r = brawl({ away: 9 });
    r.v.fight = null;
    r.g.T.interior = "bar";
    r.g.run(8);
    const [c] = r.W.share.copies.values();
    r.stray = c;
    r.pose = (id, slot, kind, z, flags = m.F.grounded) => {
      const e = [slot, m.NPC_KIND[kind], Math.round(c.r.cur.x * 100), 20000, Math.round(z * 100), 0, 130, flags];
      m.lookToWire(r.v.look, e);
      r.W.share.onWire(["L", id, r.g.clock, e]);
    };
    r.one = () => r.W.share.copies.size === 1 && [...r.W.share.copies.values()][0] === c;
    return r;
  };
  const BEHIND = 45;
  for (const [kind, flags] of [
    ["walker", m.F.grounded],
    ["skier", m.F.grounded | m.F.hasSkis],
  ]) {
    const r = walkedOff();
    r.pose(7, 77, kind, BEHIND, flags);
    check(r.stray.stray && r.stray.flags === 0 && r.one(), `no second one appears behind the friend when his owner sends him on as a ${kind}`);
  }
  {
    const r = walkedOff();
    r.g.others[0].remotes.set(9, { cur: { x: 0, z: 0, interior: "", mode: "ski" } });
    const { x, z } = r.stray.r.cur;
    r.W.share.onWire(["L", 9, r.g.clock, [r.stray.slot, m.NPC_KIND.take, Math.round(x * 100), 20000, Math.round(z * 100), 0, 4, 7]]);
    r.pose(9, 4, "walker", BEHIND);
    check(r.one(), "nor when a third player takes him over");
    r.pose(9, 4, "person", z + 1);
    check(r.one() && !r.stray.stray && r.stray.owner === 9, "whose fight with him he then joins");
  }
  {
    const r = walkedOff();
    for (const id of [9, 11]) r.g.others[0].remotes.set(id, { cur: { x: 0, z: 0, interior: "", mode: "ski" } });
    const { x, z } = r.stray.r.cur;
    const take = (by, owner, slot, as) =>
      r.W.share.onWire(["L", by, r.g.clock, [slot, m.NPC_KIND.take, Math.round(x * 100), 20000, Math.round(z * 100), 0, as, owner]]);
    take(9, 7, r.stray.slot, 4);
    take(9, 11, 40, 5);
    r.pose(9, 4, "walker", BEHIND);
    check(r.one(), "nor when the third player takes something of a fourth right after");
    take(11, 9, 4, 6);
    r.pose(11, 6, "walker", BEHIND);
    check(r.one(), "nor when the fourth takes him from the third");
    r.pose(11, 6, "person", z + 1);
    check(r.one() && !r.stray.stray && r.stray.owner === 11, "whose fight with him he then joins");
  }
  {
    const r = walkedOff();
    r.g.T.on = false;
    r.W.gone = [7];
    r.g.run(0.2);
    r.pose(12, 5, "person", r.stray.r.cur.z + 1);
    check(r.one() && !r.stray.stray && r.stray.owner === 12 && r.stray.slot === 5, "an owner who reconnected with a new id gets the same one back");
    r.g.run(7);
    check(r.one() && r.stray.stray, "and when they go quiet he walks off again");
  }
}
for (const kind of ["walker", "hunter"]) {
  const g = room([7, 3], 7);
  const W = g.others[0];
  W.look = 0;
  g.run(1);
  let [z, was, stood, far, n] = [-70, null, 0, 0, 0];
  g.run(20, {
    each: () => {
      z -= 0.15;
      if (n++ % 4 === 0) {
        const e = [9, m.NPC_KIND[kind], 0, 18600, Math.round(z * 100), 0, 150, m.F.grounded];
        m.lookToWire(m.makeLook(new m.Rng(5), "street"), e);
        W.share.onWire(["L", 7, g.clock, e]);
      }
      const at = [...W.share.copies.values()][0]?.r.cur?.z;
      if (n > 20) {
        if (Math.abs(at - was) < 0.01) stood++;
        far = Math.max(far, Math.abs(at - was));
      }
      was = at;
    },
  });
  check(stood === 0 && far < 0.2, `a shared ${kind} walks evenly between poses 0.4 s apart`);
}
{
  const g = room([7, 3], 7);
  const { share, camera } = g.others[0];
  const r = new m.RemotePlayer(5, "", [0, 0, 0, 0, 0, 0, 0]);
  let x = 0;
  const seen = [];
  for (let t = 0; t <= 3000; t += 20) {
    const at = 1e6 + t;
    if (t % 100 === 0 && (t <= 1500 || t >= 2100)) {
      if (t < 1000 || t >= 2100) x += 0.2;
      r.push(m.sampleFrom(at, friendState({ mode: "walk", x, y: 200, speed: 2, flags: m.F.grounded })), at);
    }
    r.update(r.renderTime(at, 0.02), 0.02, t / 1000, slope, share.sight.cam.copy(camera.position), share.batch, false, share.sight.frustum);
    if (t === 2080) seen.push(r.cur.x);
    if (t === 2120) seen.push(r.cur.x);
    if (t === 2400) seen.push(r.cur.x);
  }
  check(seen[0] === seen[1] && seen[2] > seen[0] + 0.2, "a player who stood still for a while sets off when the first new pose comes, not before");
}
{
  const place = { school, shown: true, away: 0 };
  let job = place;
  const lesson = new m.SharedLesson(
    new m.Actors(),
    [place],
    () => job,
    () => false,
    (p) => (p.shown = false),
  );
  lesson.giveWay(0, 0);
  check(place.shown && !place.away, "the class I came to teach does not give way to another player's");
  job = null;
  lesson.giveWay(0, -100);
  check(place.shown, "a class further down the slope leaves mine waiting");
  lesson.giveWay(0, -2);
  check(!place.shown && place.away > 0, "a class at the top takes the place of mine");
  lesson.frame(21);
  check(place.away === 0, "later a new class may wait there");
}

if (failures) {
  console.log(`classshare-unit: ${failures} failed`);
  process.exit(1);
}
console.log("classshare-unit: all passed");
