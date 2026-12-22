import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { Skiers } from "./src/npc/skiers.ts"; export { makeLook } from "./src/npc/look.ts"; export { Rng } from "./src/npc/rng.ts"; export { lookToWire } from "./src/npcshare/wire.ts"; export { SharedLesson } from "./src/jobs/lessonShare.ts"; export { SkiClass } from "./src/jobs/lesson.ts"; export { Actors } from "./src/events/actors.ts"; export * from "./src/net/protocol.ts"; export { NpcShare } from "./src/npcshare/share.ts"; export { PerspectiveCamera } from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
});
const noop = () => {};
const brush = new Proxy({}, { get: (t, k) => t[k] ?? (k === "measureText" ? () => ({ width: 1 }) : noop) });
globalThis.window = globalThis;
globalThis.document = { createElement: () => ({ style: {}, getContext: () => brush }), addEventListener: noop, documentElement: { classList: { add: noop } } };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };

const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`).catch((e) => {
  console.log(`FAIL load: ${String(e).slice(0, 300)}`);
  process.exit(1);
});

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const down = [
  [0, 0],
  [0, -1200],
];
const world = {
  heightAt: (_x, z) => 200 + z * 0.2,
  collide: () => false,
  features: { pistes: [{ type: "downhill", difficulty: "novice", points: down }], lifts: [], spawns: [], buildings: [] },
};
const school = { lift: "l", base: [0, -1200], liftDir: [0, 1], top: [0, 0], bottom: [0, -1200], down: [0, -1], length: 1200 };
const none = { list: [], eachMirror: noop, shareable: noop };
const FX = m.FX_NPCS | m.FX_CROWD | m.FX_SKIERS;

/** players in one room, each with its own camera, skiers and ski school; messages go through the room's entry check */
function room(ids, teacherId) {
  const g = { clock: 1000, players: [] };
  for (const id of ids) {
    const p = { id, on: true, map: false, x: 0, z: id === teacherId ? -4 : 30, interior: null, inbox: [], bodies: [], sent: [], batch: 0 };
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
        forest: { ...none, clearMirrors: noop, shareableHunters: noop, shareableScenes: noop },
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
        for (const o of g.players) if (o !== p && p.on && o.on) o.inbox.push(["L", p.id, g.clock, ...list]);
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
  g.run = (seconds, { speed = 0, each } = {}) => {
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      g.clock += 100;
      // performance.now() times who was heard lately
      wall += 100;
      if (!T.map) {
        T.z -= speed * 0.1;
        if (T.job) T.place.cls.step(0.1, 0, T.z, speed, true, false);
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
        const dt = p.map ? 0 : 0.1;
        for (const k of p.skiers.skiers) if (k.active && dt) k.z -= 0.3;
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
        for (const msg of p.inbox.splice(0)) p.share.onWire(msg);
        p.share.frame(dt, !p.map, !!p.interior);
        if (dt) p.actors.draw({ cam: p.share.sight.cam, frustum: p.share.sight.frustum, world, dt, time: g.clock / 1000, bodies: [], batch: { add: noop } });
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
