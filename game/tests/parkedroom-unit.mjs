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
    p.net.sendParked = (w) => p.net.client.isOnline && (p.game.say(p, ["k", ...w]), true);
    p.system = { netTaken: new Set(), queueDrive: (cmd) => g.applyDriveCommand(p.s, cmd, flat) };
    p.sync = new g.ParkedSync(p.net, flat, p.system);
  }
  hear(p, m) {
    if (m[0] === "w") {
      p.net.client.isOnline = true;
      p.net.onParkedAfresh(m[1].pk ?? []);
      for (const k of m[1].parked ?? []) p.net.onParked(0, g.validParked(k));
    } else if (m[0] === "K") p.net.onParked(m[1], g.validParked(m, 2));
    else if (m[0] === "l") p.net.onParkedLeave(m[1]);
  }
  say(p, m) {
    this.said++;
    if (m[0] === "k") {
      const c = this.room.conns.get(p.ws);
      c.a.s = [Math.round(p.s.player.x * 100), 0, Math.round(p.s.player.z * 100), 0, 0, 0, 0, 0, 0, 0, 0, ""];
    }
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
      for (const p of this.players) {
        for (const m of p.inbox.splice(0)) this.hear(p, m);
        p.sync.update(p.s, DT);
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

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
