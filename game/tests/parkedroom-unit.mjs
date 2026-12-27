import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
import { loadRoom } from "./helpers/room.mjs";

installStorageStub();
installBrowserStubs?.();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export { ParkedSync } from "./src/drive/parkedSync.ts";
export { propsRegistry } from "./src/world/props.ts";
export { PK, validParked } from "./src/net/protocol.ts";
export { applyDriveCommand, driveOf } from "./src/sim/vehicle.ts";
export { SendClock } from "./src/net/sendRule.ts";
export { newState } from "./src/sim/state.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

let now = 1_800_000_000_000;
Date.now = () => now;
let timers = [];
let nextTimer = 1;
globalThis.setTimeout = (f, ms = 0) => {
  timers.push({ id: nextTimer, at: now + ms, f });
  return nextTimer++;
};
globalThis.clearTimeout = (id) => {
  timers = timers.filter((t) => t.id !== id);
};
globalThis.WebSocketRequestResponsePair = class {};
const { Room, PROTO } = await loadRoom(`export { PROTO } from "./src/net/protocol.ts";`);

const flat = {
  heightAt: () => 0,
  normalAt: (_x, _z, n) => Object.assign(n, { x: 0, y: 1, z: 0 }),
  collide: () => false,
  isOnRoad: () => true,
  pisteAt: () => null,
  venueNear: () => null,
  features: { spawns: [], lakes: [] },
};
const CAR = 0;
g.propsRegistry.current = { takeables: () => [{ id: CAR, kind: "car", x: 0, z: 0, yaw: 0, color: "#ffffff" }] };
const DT = 1 / 20;

/** One real room and players whose parked cars go through it. */
class Game {
  players = [];
  said = 0;
  /** a server from before it told whose cars it holds */
  old = false;
  constructor() {
    const disk = new Map();
    const ctx = {
      storage: { get: async (k) => structuredClone(disk.get(k)), put: async (k, v) => void disk.set(k, structuredClone(v)) },
      setWebSocketAutoResponse() {},
      getWebSockets: () => [],
      getWebSocketAutoResponseTimestamp: () => null,
      blockConcurrencyWhile: (f) => (this.ready = f()),
    };
    this.room = new Room(ctx, {});
    this.room.ctx ??= ctx;
  }
  add(nick) {
    const p = { nick, s: g.newState() };
    p.d = g.driveOf(p.s);
    p.d.seeded = true;
    Object.assign(p.s.player, { mode: "walk", x: 2, z: 0 });
    this.players.push(p);
    this.load(p);
    this.join(p);
    return p;
  }
  /** what a page that has just loaded knows of the others' cars: nothing */
  load(p) {
    p.net = { client: { isOnline: false }, remotes: { map: new Map() } };
    p.clock = new g.SendClock();
    p.net.sendParked = (w) => p.net.client.isOnline && !p.holdSend && (p.game.where(p, true), p.game.say(p, ["k", ...w]), true);
    p.system = { netTaken: new Set(), heardAway: new Set(), queueDrive: (cmd) => g.applyDriveCommand(p.s, cmd, flat) };
    p.sync = new g.ParkedSync(p.net, flat, p.system);
  }
  /** my position, as the net client sends it with a friend near: on its own, and before a message that the room checks against it */
  where(p, checked) {
    const { x, z } = p.s.player;
    const w = [Math.round(x * 100), 0, Math.round(z * 100), 0, 0, 0, 0, 0, 0, 0, 0, p.s.interior?.id ?? ""];
    if (p.clock.take(w, now, 0, checked)) this.say(p, ["s", ...w]);
  }
  hear(p, m) {
    if (m[0] === "w") {
      p.net.client.isOnline = true;
      p.clock.reset();
      p.net.onParkedAfresh(this.old && m[1].re ? null : (m[1].pk ?? []));
      for (const k of m[1].parked ?? []) p.net.onParked(0, g.validParked(k));
    } else if (m[0] === "K") p.net.onParked(m[1], g.validParked(m, 2));
    else if (m[0] === "l") p.net.onParkedLeave(m[1]);
  }
  say(p, m) {
    if (m[0] === "k") this.said++;
    this.room.webSocketMessage(p.ws, JSON.stringify(m));
  }
  join(p) {
    p.game = this;
    let att = { room: "levi", id: 0, nick: "", look: null, s: null, rx: 0 };
    p.ws = {
      serializeAttachment: (a) => (att = structuredClone(a)),
      deserializeAttachment: () => structuredClone(att),
      send: (s) => p.inbox.push(JSON.parse(s)),
      close() {},
    };
    p.inbox = [];
    this.say(p, ["h", PROTO, p.nick, [1, 2, 3, 4, 5, 0, 0], p.nick.toLowerCase().repeat(3), [0, 0, 0, "dev"], 0xffff]);
  }
  drop(p) {
    p.net.client.isOnline = false;
    p.inbox = [];
    this.room.webSocketClose(p.ws, 1006, "");
  }
  leave(p) {
    this.players.splice(this.players.indexOf(p), 1);
    p.inbox = [];
    this.room.webSocketClose(p.ws, 1000, "");
  }
  run(sec) {
    for (let t = 0; t < sec; t += DT) {
      now += DT * 1000;
      for (const due of timers.filter((q) => q.at <= now)) {
        timers.splice(timers.indexOf(due), 1);
        due.f();
      }
      for (const p of this.players) if (!p.stalled) for (const m of p.inbox.splice(0)) this.hear(p, m);
      for (const p of this.players) {
        p.sync.update(p.s, DT);
        if (p.net.client.isOnline) this.where(p, false);
      }
    }
  }
}
const carOf = (p) => p.d.vehicles.find((v) => v.propId === CAR);
/** where a player sees the car standing; null while it is away with somebody */
const stands = (p) => (p.d.current >= 0 && carOf(p)?.id === p.d.current ? "driving" : p.system.netTaken.has(CAR) ? null : (carOf(p)?.x ?? 0));
const drive = (p, x) => {
  carOf(p).x = x;
  p.s.player.x = x;
};
const enter = (p) => g.applyDriveCommand(p.s, { a: "enterProp", propId: CAR, kind: "car", x: 0, z: 0, yaw: 0, color: "#ffffff" }, flat);
const start = async () => {
  const game = new Game();
  await game.ready;
  const [a, b] = ["Aino", "Boris"].map((n) => game.add(n));
  game.run(1);
  enter(a);
  drive(a, 5);
  game.run(1);
  return { game, a, b };
};

for (const reload of [false, true])
  for (const away of [5, 40])
    for (const parksAway of [false, true]) {
      const what = `${reload ? "page reloaded" : "connection lost"} for ${away} s, ${parksAway ? "parked meanwhile" : "driven on"}`;
      const { game, a, b } = await start();
      ok(stands(b) === null, `${what}: gone from its place while driven`);
      game.drop(a);
      drive(a, 60);
      if (reload) game.load(a);
      if (parksAway) g.applyDriveCommand(a.s, { a: "exit" }, flat);
      game.run(away);
      game.join(a);
      game.run(3);
      if (!parksAway) {
        ok(stands(b) === null, `${what}: still gone for the friend after coming back (${stands(b)})`);
        drive(a, 90);
        game.run(1);
        g.applyDriveCommand(a.s, { a: "exit" }, flat);
        game.run(3);
      }
      // a page that has forgotten the drive takes the room's word for where the car is
      const end = !parksAway ? 90 : reload && away === 40 ? 5 : 60;
      ok(stands(a) === end, `${what}: the driver sees it where it was parked (${stands(a)})`);
      b.s.player.x = 60;
      game.run(3);
      ok(stands(b) === end, `${what}: so does the friend (${stands(b)})`);
      const c = game.add("Cilla");
      c.s.player.x = 60;
      game.run(3);
      ok(stands(c) === end, `${what}: and who comes in later (${stands(c)})`);
    }

{
  const { game, a, b } = await start();
  game.drop(a);
  game.run(40);
  Object.assign(b.s.player, { x: 7 });
  game.run(3);
  g.applyDriveCommand(b.s, { a: "enterOwn", id: carOf(b).id }, flat);
  drive(b, 30);
  game.run(1);
  game.join(a);
  drive(a, 60);
  const c = game.add("Cilla");
  const sent = game.said;
  game.run(10);
  ok(game.said - sent < 5, `two who drive the same car do not argue for ever (${game.said - sent} messages)`);
  for (const p of [b, a]) {
    g.applyDriveCommand(p.s, { a: "exit" }, flat);
    game.run(3);
    ok([a, b, c].filter((q) => stands(q) === "driving").length <= 1, "at most one of them still drives it");
  }
  for (const p of [a, b, c]) p.s.player.x = 60;
  game.run(3);
  ok(
    [a, b, c].every((p) => stands(p) === 60),
    `and once both are out it stands in one place for all (${[a, b, c].map(stands)})`,
  );
}

for (const away of [5, 40])
  for (const [where, interior, x] of [
    ["indoors", { id: "v12" }, 60],
    ["500 m off", null, 560],
  ]) {
    const { game, a, b } = await start();
    game.drop(a);
    drive(a, 60);
    g.applyDriveCommand(a.s, { a: "exit" }, flat);
    a.s.interior = interior;
    a.s.player.x = x;
    game.run(away);
    game.join(a);
    b.s.player.x = 60;
    game.run(3);
    const what = `parked while away for ${away} s, back ${where}`;
    if (away === 40) {
      ok(stands(b) === 5, `${what}: at its old place for the friend`);
      a.s.interior = null;
      a.s.player.x = 70;
      game.run(3);
    }
    ok(stands(a) === 60 && stands(b) === 60, `${what}: where the driver left it in the end (${stands(a)}, ${stands(b)})`);
  }

{
  const { game, a, b } = await start();
  game.old = true;
  game.drop(a);
  drive(a, 60);
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(5);
  game.join(a);
  game.run(3);
  b.s.player.x = 60;
  game.run(3);
  ok(stands(a) === 60 && stands(b) === 60, `parked while away, on an older server: still told (${stands(a)}, ${stands(b)})`);
}

for (const early of [false, true]) {
  const { game, a, b } = await start();
  game.drop(a);
  drive(a, 60);
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  a.s.interior = { id: "v12" };
  const takes = () => {
    b.s.player.x = 7;
    game.run(3);
    g.applyDriveCommand(b.s, { a: "enterOwn", id: carOf(b).id }, flat);
    game.run(1);
  };
  game.run(40);
  if (early) takes();
  game.join(a);
  game.run(3);
  if (!early) takes();
  drive(b, 100);
  g.applyDriveCommand(b.s, { a: "exit" }, flat);
  game.run(3);
  a.s.interior = null;
  a.s.player.x = 90;
  game.run(3);
  ok(
    stands(a) === 100 && stands(b) === 100,
    `a friend who took it ${early ? "before" : "after"} I came back decides where it stands (${stands(a)}, ${stands(b)})`,
  );
}

{
  const { game, a, b } = await start();
  game.drop(a);
  a.s = g.newState();
  a.d = g.driveOf(a.s);
  a.d.seeded = true;
  Object.assign(a.s.player, { mode: "walk", x: 2, z: 0 });
  game.load(a);
  game.run(5);
  game.join(a);
  game.run(3);
  ok(
    stands(a) !== null && stands(b) !== null && Math.abs(stands(a) - stands(b)) < 0.1,
    `a page with a save from before the drive gives the car back (${stands(a)}, ${stands(b)})`,
  );
}

{
  const game = new Game();
  await game.ready;
  const [a, b, c] = ["Aino", "Boris", "Cilla"].map((n) => game.add(n));
  game.run(1);
  enter(a);
  game.run(DT);
  enter(c);
  game.run(1);
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(5);
  ok(stands(c) === "driving" && stands(a) === null && stands(b) === null, "of two who took it at once, the one still in it drives it for all");
}

{
  const { game, a, b } = await start();
  const other = new Game();
  await other.ready;
  const c = other.add("Cilla");
  for (const p of [b, a]) {
    game.leave(p);
    other.players.push(p);
    other.join(p);
    other.run(3);
    if (p === b) ok(stands(b) === 0 || stands(b) === 5, "in another room a car that somebody drives in the old one is back");
  }
  ok(stands(b) === null && stands(c) === null, "a driver who changes rooms takes the car along");
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  other.run(3);
  ok(
    [a, b, c].every((p) => stands(p) === 5),
    "and leaves it there for everybody",
  );
}

const walk = (p, x) => Object.assign(p.s.player, { x });
const parkAt = (game, p, x) => {
  enter(p);
  game.run(1);
  drive(p, x);
  g.applyDriveCommand(p.s, { a: "exit" }, flat);
};
{
  const { game, a, b } = await start();
  drive(a, 64);
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(3);
  const other = new Game();
  await other.ready;
  const c = other.add("Cilla");
  for (const p of [b, a]) {
    game.leave(p);
    walk(p, p === a ? 700 : 60);
    if (p === b) p.d.vehicles = [];
    if (p === b) p.d.taken = [];
    other.players.push(p);
    other.join(p);
    other.run(3);
  }
  walk(c, 60);
  other.run(3);
  ok(stands(c) === 0 && other.said === 0, "a car I moved in another room is not told of from far away");
  walk(a, 70);
  other.run(3);
  ok(
    [a, b, c].every((p) => stands(p) === 64),
    `it stands in one place for all once I am near it (${[a, b, c].map(stands)})`,
  );
  const said = other.said;
  other.run(10);
  ok(said === 1 && other.said === said, `told once (${other.said})`);
}

{
  const game = new Game();
  await game.ready;
  const [a, b] = ["Aino", "Boris"].map((n) => game.add(n));
  game.run(1);
  game.drop(a);
  parkAt(game, a, 56);
  game.load(a);
  game.run(40);
  game.join(a);
  walk(b, 60);
  game.run(3);
  ok(stands(a) === 56 && stands(b) === 56, `a car taken and parked offline before a reload is told of (${stands(a)}, ${stands(b)})`);
}

{
  const game = new Game();
  await game.ready;
  const [a, b] = ["Aino", "Boris"].map((n) => game.add(n));
  game.run(1);
  game.drop(a);
  parkAt(game, a, 56);
  walk(a, 700);
  game.load(a);
  game.run(40);
  game.join(a);
  game.run(3);
  parkAt(game, b, 30);
  game.run(3);
  walk(a, 50);
  game.run(3);
  ok(stands(a) === 30 && stands(b) === 30, `a friend who moves it first decides (${stands(a)}, ${stands(b)})`);
  const c = game.add("Cilla");
  Object.assign(c.d, g.driveOf(structuredClone({ ...a.s, events: [] })));
  carOf(c).x = 90;
  walk(c, 90);
  game.run(3);
  ok(stands(c) === 30 && stands(a) === 30, `a place the room knows is not overruled by one who comes in (${stands(c)})`);
}

{
  const game = new Game();
  await game.ready;
  const [a, b] = ["Aino", "Boris"].map((n) => game.add(n));
  game.run(1);
  game.drop(a);
  parkAt(game, a, 56);
  game.load(a);
  game.run(40);
  a.holdSend = true;
  game.join(a);
  game.run(2);
  a.holdSend = false;
  walk(a, 2000);
  game.run(3);
  ok(game.said === 0, "a message held back at the start is not sent from the place I was moved to");
  for (const p of [a, b]) walk(p, 60);
  game.run(3);
  ok(stands(a) === 56 && stands(b) === 56, `but once I am back at the car (${stands(a)}, ${stands(b)})`);
}

{
  const { game, a, b } = await start();
  walk(b, 1500);
  drive(a, 64);
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(3);
  const other = new Game();
  await other.ready;
  game.leave(b);
  other.players.push(b);
  other.join(b);
  walk(b, 60);
  other.run(3);
  ok(stands(b) === 0 && other.said === 0, `where a car stood in the old room is forgotten if I never came near it (${stands(b)})`);
}

for (const gone of [false, true])
  for (const how of ["parked", "driven on"]) {
    const { game, a, b } = await start();
    game.drop(a);
    drive(a, 60);
    if (how === "parked") g.applyDriveCommand(a.s, { a: "exit" }, flat);
    game.run(40);
    walk(b, 7);
    game.run(3);
    g.applyDriveCommand(b.s, { a: "enterOwn", id: carOf(b).id }, flat);
    game.run(1);
    drive(b, 100);
    g.applyDriveCommand(b.s, { a: "exit" }, flat);
    game.run(3);
    if (gone) game.leave(b);
    game.join(a);
    game.run(3);
    const what = `a friend drove my car and parked it while I was away${gone ? ", then left" : ""}`;
    if (how === "driven on") {
      ok(stands(a) === "driving" && (gone || stands(b) === null), `${what}: I still sit in it, so it is with me`);
      g.applyDriveCommand(a.s, { a: "exit" }, flat);
      game.run(3);
    }
    const end = how === "parked" ? 100 : 60;
    const c = game.add("Cilla");
    for (const p of [a, b, c]) walk(p, end);
    game.run(3);
    const all = (gone ? [a, c] : [a, b, c]).map(stands);
    ok(
      all.every((x) => x === end),
      `${what}, I had ${how}: it stands at ${end} for all (${all})`,
    );
  }

{
  const { game, a, b } = await start();
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(3);
  const say = a.net.sendParked;
  a.net.sendParked = () => true;
  for (let i = 0; i < 100; i++) {
    carOf(a).x += 0.02;
    game.run(0.15);
  }
  g.applyDriveCommand(a.s, { a: "enterOwn", id: carOf(a).id }, flat);
  game.run(1);
  game.drop(a);
  a.net.sendParked = say;
  drive(a, 60);
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(40);
  game.join(a);
  walk(b, 60);
  game.run(3);
  ok(stands(a) === 60 && stands(b) === 60, `my word that I took it was lost with the connection: still believed (${stands(a)}, ${stands(b)})`);
}

for (const again of [false, true]) {
  const { game, a, b } = await start();
  game.leave(a);
  game.leave(b);
  const other = new Game();
  await other.ready;
  for (const [p, x] of [
    [a, 40],
    [b, 64],
  ]) {
    p.d.current = -1;
    p.d.vehicles = [];
    p.d.taken = [];
    g.applyDriveCommand(p.s, { a: "wakeProp", propId: CAR, kind: "car", x: 0, z: 0, yaw: 0, color: "#ffffff" }, flat);
    carOf(p).x = x;
    walk(p, 50);
    other.load(p);
    other.players.push(p);
    other.join(p);
  }
  other.run(1);
  ok(other.said === 2, `both tell where it stands in the same instant (${other.said})`);
  if (again) {
    other.said = 0;
    carOf(a).x = 45;
    carOf(b).x = 70;
    other.run(1);
    ok(other.said === 2, `and once more (${other.said})`);
  }
  const c = other.add("Cilla");
  walk(c, 50);
  other.run(3);
  const end = again ? 70 : 64;
  ok(
    [a, b, c].every((p) => stands(p) === end),
    `two who tell of it at once end with the room's place (${[a, b, c].map(stands)})`,
  );
}

for (const late of [0.5, 25]) {
  const { game, a, b } = await start();
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  walk(b, 7);
  game.run(3);
  const heard = [];
  const hear = b.net.onParked;
  b.net.onParked = (id, p) => (heard.push(id), hear(id, p));
  game.run(60);
  for (let i = 0; i < 40; i++) {
    b.stalled = i > 20;
    carOf(a).x = 5 + i / 10;
    game.run(1);
  }
  game.run(late);
  for (const x of [20, 30]) {
    carOf(b).x = x;
    game.run(1);
  }
  heard.length = 0;
  b.stalled = false;
  game.run(3);
  ok(stands(a) === 30 && stands(b) === 30, `a word ${late} s late does not undo what I said since (${stands(a)}, ${stands(b)})`);
  ok(heard.at(-1) === 0, `the last I hear is the room's own word (${heard.at(-1)})`);
}

{
  const { game, a, b } = await start();
  game.drop(a);
  game.run(40);
  walk(b, 7);
  game.run(3);
  g.applyDriveCommand(b.s, { a: "enterOwn", id: carOf(b).id }, flat);
  game.run(1);
  drive(a, 60);
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(1);
  const said = game.said;
  game.join(a);
  game.run(3);
  ok(stands(a) === null && stands(b) === "driving" && game.said === said, `a friend who sits in my car when I come back keeps it (${stands(a)}, ${stands(b)})`);
}

{
  const { game, a } = await start();
  const heard = [];
  const hear = a.net.onParked;
  a.net.onParked = (id, p) => (heard.push(id), hear(id, p));
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(3);
  ok(heard.length === 0, "a place that crossed no other is not sent back to who told it");
}

const clearAway = (p) => g.applyDriveCommand(p.s, { a: "clearStray", id: carOf(p).id, home: { x: 0, z: 0, yaw: 0 } }, flat);
for (const [from, end, what] of [
  [700, 0, "a car cleared away by somebody 200 m from where it stood goes back to its own place 500 m off"],
  [900, 500, "the room does not believe it from somebody who is near neither place"],
]) {
  const { game, a, b } = await start();
  drive(a, 500);
  game.run(1);
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(3);
  a.s.player.x = from;
  game.run(1);
  clearAway(a);
  game.run(3);
  b.s.player.x = 500;
  const c = game.add("Cilla");
  c.s.player.x = 500;
  game.run(3);
  ok(stands(b) === end && stands(c) === end, `${what} (${stands(b)}, ${stands(c)})`);
}
{
  const { game, a, b } = await start();
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(3);
  const place = () => game.room.parked.get(CAR)?.[2];
  const word = (x, flags) => (game.say(b, ["k", CAR, x, 0, 0, 0, 0, 0, 0, flags]), place());
  ok(word(60000, g.PK.taken) === 500, "nobody takes a car at a place far from them");
  ok(word(60000, g.PK.moving) === 500, "nor pushes one there");
  b.s.interior = { id: "v1" };
  game.run(1);
  ok(word(60000, 0) === 500, "nor clears one away from indoors");
  b.s.interior = null;
  game.run(1);
  word(500, g.PK.moving);
  ok(word(60000, 0) === 500, "a car still being pushed is not cleared away");
  now += 11_000;
  ok(word(60000, 0) === 60000, "but one is that was pushed a while ago and never said to be at rest");
}
{
  const { game, b } = await start();
  game.say(b, ["k", CAR, 60000, 0, 0, 0, 0, 0, 0, 0]);
  const e = game.room.parked.get(CAR);
  ok(e[2] === 500 && e[9] === g.PK.taken, "a car that somebody drives is not cleared away under them");
}
{
  const game = new Game();
  await game.ready;
  const a = game.add("Aino");
  game.run(1);
  game.say(a, ["k", CAR, 60000, 0, 0, 0, 0, 0, 0, 0]);
  ok(!game.room.parked.has(CAR), "the room takes no far place for a car it has never heard of");
}
{
  const { game, a, b } = await start();
  drive(a, 500);
  game.run(1);
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(3);
  b.s.player.x = 500;
  game.run(3);
  game.say(a, ["k", CAR, 50300, 0, 0, 0, 0, 0, 0, g.PK.moving]);
  game.leave(a);
  game.run(12);
  b.s.player.x = 700;
  game.run(1);
  clearAway(b);
  game.run(3);
  ok(stands(b) === 0 && game.room.parked.get(CAR)[2] === 0, "a car whose pusher left before it came to rest can be cleared away");
}
{
  const { game, a, b } = await start();
  drive(a, 500);
  game.run(1);
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(3);
  b.s.player.x = 500;
  game.run(3);
  game.room.parked.delete(CAR);
  a.s.player.x = 700;
  game.run(1);
  a.sync.restate(carOf(a));
  clearAway(a);
  game.run(3);
  ok(stands(a) === 0 && stands(b) === 0, `a car that the room has forgotten goes home for everybody (${stands(a)}, ${stands(b)})`);
}
{
  const { game, a, b } = await start();
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(3);
  game.say(a, ["k", CAR, 900, 0, 0, 0, 0, 0, 0, g.PK.moving]);
  game.run(8);
  clearAway(b);
  game.run(1);
  ok(stands(b) > 8, `a car heard to be moving is not taken for standing before ten seconds are over (${stands(b)})`);
}
{
  const { game, a } = await start();
  ok(a.sync.unreported(CAR), "a car I drive has yet to be reported");
  game.drop(a);
  drive(a, 500);
  g.applyDriveCommand(a.s, { a: "exit" }, flat);
  game.run(40);
  ok(a.sync.unreported(CAR), "also once I have left it while offline");
  game.join(a);
  game.run(3);
  ok(!a.sync.unreported(CAR) && game.room.parked.get(CAR)[2] === 50000, "until I am back and the room has heard");
}

for (const [moved, told] of [
  [0, 0],
  [3, 1],
]) {
  const game = new Game();
  await game.ready;
  const a = game.add("Aino");
  g.applyDriveCommand(a.s, { a: "wakeProp", propId: CAR, kind: "car", x: 0, z: 0, yaw: 0, color: "#ffffff" }, flat);
  carOf(a).z = moved;
  game.run(3);
  ok(game.said === told, `a car ${moved} m from its own place is told of ${told} times (${game.said})`);
}

{
  const net = { remotes: { map: new Map() }, client: { isOnline: true } };
  const drive = { netTaken: new Set(), heardAway: new Set(), queueDrive: () => {} };
  const sync = new g.ParkedSync(net, flat, drive);
  const s = g.newState();
  g.driveOf(s).seeded = true;
  Object.assign(s.player, { x: 900, z: 900 });
  const tick = () => sync.update(s, 0.1);
  ok(!sync.restsAway(CAR, 0, 0, 5), "a car that nobody has told of does not stand away from its place");
  net.onParked(0, [CAR, 5000, -3000, 0, 0, 0, 0, 0, g.PK.moving]);
  ok(!sync.restsAway(CAR, 0, 0, 5), "nor does one heard to be moving");
  net.onParked(3, [CAR, 5000, -3000, 0, 0, 0, 0, 0, g.PK.taken]);
  tick();
  ok(!sync.restsAway(CAR, 0, 0, 5) && !drive.heardAway.size, "nor one that somebody drives");
  net.onParked(0, [CAR, 300, 0, 0, 0, 0, 0, 0, 0]);
  tick();
  ok(!drive.heardAway.size, "a car heard 3 m from its own place is still drawn there");
  net.onParked(0, [CAR, 5000, -3000, 0, 0, 0, 0, 0, 0]);
  tick();
  ok(sync.restsAway(CAR, 0, 0, 5) && !sync.restsAway(CAR, 48, -30, 5), "one that came to rest 58 m from there stands away, but not as seen from 2 m off");
  ok(drive.heardAway.has(CAR), "and is no longer drawn at its own place, though my game has not put it up");
  net.onParked(3, [CAR, 5000, -3000, 0, 0, 0, 0, 0, g.PK.taken]);
  tick();
  ok(!drive.heardAway.size && drive.netTaken.has(CAR), "once somebody drives it, it is hidden as a driven car");
  net.onParked(0, [CAR, 5000, -3000, 0, 0, 0, 0, 0, 0]);
  ok(
    sync.heardAt(50.5, -30, 2, () => false),
    "a car that others moved is known to stand there before my game puts it up",
  );
  ok(
    !sync.heardAt(60, -30, 2, () => false) && !sync.heardAt(50.5, -30, 2, (id, x, z) => id === CAR && x === 50 && z === -30),
    "but not 10 m away, nor when it may be ignored",
  );
}

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
