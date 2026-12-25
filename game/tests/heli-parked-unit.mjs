import { build } from "./helpers/build.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { questNet } from "./helpers/questNet.mjs";
import { fakeContext } from "./helpers/featureCtx.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents:
      'export { default as feature } from "./src/heli/fly.feature.ts"; export { addLiftLine } from "./src/world/liftLines.ts"; export { actionById } from "./src/player/actions.ts"; export { Group, PerspectiveCamera } from "three";',
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  define: { "import.meta.env": "{}" },
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const DT = 1 / 60;
const PAD = { x: 0, y: 100, z: 0, yaw: 0 };
const newState = (x = 0, z = 0) => ({ player: { x, y: 100, z, yaw: 0, mode: "walk", grounded: true }, stats: { money: 1000, intox: 0 }, interior: null });
const load = (s) => JSON.parse(JSON.stringify(s));

let close = noop;
function open(state) {
  close();
  const offs = [];
  close = () => offs.reverse().forEach((f) => f());
  const ticks = {};
  const frames = {};
  const sent = [];
  let lent = false;
  let debug = null;
  const camera = new m.PerspectiveCamera();
  camera.position.set(0, 102, 20);
  const heli = {
    padPose: PAD,
    riding: false,
    selfFly: null,
    lend: (v) => {
      lent = v;
    },
    giveWay: noop,
    standBeside: () => ({ x: 14, z: 0 }),
  };
  const net = {
    client: { isOnline: true },
    selfId: 2,
    remotes: { map: new Map([[7, {}]]) },
    mountBits: null,
    ...questNet(),
    sendQuest: (op, _qid, d) => !!sent.push([op, ...d]),
  };
  const g = { state };
  const handle = m.feature.mount(
    fakeContext({
      get: (id) => ({ heli, net })[id],
      simWorld: { heightAt: () => 100, collide: () => false, pisteAt: () => null, features: { venues: [], roads: [], lifts: [], pistes: [] } },
      world: { root: new m.Group(), meta: { size: 5000 }, collideBuildings: () => false },
      camera,
      rig: { dist: 6, snap: noop, follow: noop },
      avatar: { root: { visible: true } },
      controls: { down: () => false, goingOn: () => false, latches: {} },
      state: () => g.state,
      toast: noop,
      onTick: (at, fn) => (ticks[at] ??= []).push(fn),
      onFrame: (at, fn) => (frames[at] ??= []).push(fn),
      onDispose: (f) => offs.push(f),
      debug: (_n, h) => {
        debug = h;
      },
    }),
  );
  const run = (s, each) => {
    for (let t = 0; t < s; t += DT) {
      for (const f of ticks.steer) f({ state: g.state, dt: DT, input: { forward: 0, right: 0 } });
      for (const f of ticks.afterStep) f({ state: g.state, dt: DT });
      each?.();
      const f = { state: g.state, dt: DT, paused: false, pos: g.state.player };
      for (const at of ["player", "afterRemotes"]) for (const fn of frames[at]) fn(f);
    }
  };
  const press = (id) => m.actionById(id).run(g.state, []);
  return { g, net, press, sent, run, remotes: handle.remotes, heli: () => debug, lent: () => lent };
}

const a = open(newState());
a.run(0.1);
check(a.heli().start() && a.g.state.stats.money === 740, "a helicopter is rented");
a.run(0.1);
const seated = load(a.g.state);
a.heli().out();
a.run(0.1);
check(a.g.state.heliParked?.x === 0 && a.g.state.heliParked.z === 0, "left standing, it is noted in the save");

const saved = load(a.g.state);
const b = open(newState(500, 500));
b.run(0.1);
check(!b.heli().parked && !b.lent(), "a trip without one has none");
b.g.state = load(saved);
b.run(0.1);
check(b.heli().parked?.x === 0 && b.heli().parked.y > 100 && b.heli().parked.landed && b.lent(), "after a reload it stands where it was left, on its skids");
check(
  b.sent.some((q) => q[0] === "mark" && q[1] === 0 && q[2] === 0),
  "and the others are told so again",
);
b.g.state.player.x = 200;
b.run(0.2);
check(!b.heli().parked && !b.g.state.heliParked && !b.lent(), "walking away sends it home, also from the save");

const far = load(saved);
far.player.x = 200;
b.g.state = far;
b.run(0.1);
check(!b.heli().parked && !far.heliParked && !b.lent(), "a save from far away does not bring it back");

b.g.state = load(saved);
b.run(0.1);
b.g.state = newState();
b.run(0.1);
check(!b.heli().parked && !b.lent(), "another trip does not take over the one parked in the last");
b.g.state = { ...newState(), heliParked: { x: null, z: 0, yaw: "a" } };
b.run(0.1);
check(!b.heli().parked, "an unreadable note is dropped");

b.g.state = load(seated);
b.run(0.1);
const beside = Math.hypot(b.g.state.player.x, b.g.state.player.z);
check(
  b.heli().parked?.x === 0 && b.lent() && !b.g.state.heliFlight && beside > 2 && beside < 5,
  "a save taken in the seat puts the player beside the helicopter",
);

const hotel = load(seated);
hotel.player.x = 60;
b.g.state = hotel;
b.run(0.1);
check(b.heli().parked && Math.hypot(hotel.player.x - 60, hotel.player.z) < 3, "but one who starts at a hotel nearby stays there");

const e = open(newState());
e.run(0.1);
e.heli().start();
e.run(0.1);
e.g.state = load(e.g.state);
e.run(0.1);
check(e.heli().parked && !e.heli().flight && e.lent(), "leaving to the title in the seat and continuing keeps it");
e.g.state = load(seated);
e.run(0.1);
e.heli().start();
e.g.state = newState(5, 0);
e.run(0.1);
check(!e.heli().parked && !e.g.state.heliParked && !e.lent(), "another trip opened while flying does not get it");

const c = open(load(saved));
c.net.hearQuest(7, "Friend", "mark", "heli", [0, 0, 0]);
c.run(1.5);
check(c.heli().parked.x === 14 && c.g.state.heliParked.x === 14, "it makes room for one that was left in its place meanwhile");
const d = open(newState());
d.run(0.1);
d.heli().start();
d.heli().out();
d.net.hearQuest(7, "Friend", "mark", "heli", [0, 0, 0]);
d.run(1.5);
check(d.heli().parked.x === 0, "one that was there all along does not");

const r = open(load(saved));
r.run(0.1);
r.press("heliFly:board");
r.run(0.1);
r.heli().out();
r.net.hearQuest(7, "Friend", "mark", "heli", [0, 0, 0]);
r.run(1.5);
check(r.heli().parked.x === 0, "nor does one flown again after the reload");

const w = open(newState());
w.run(0.1);
w.heli().start();
w.heli().hold({ fwd: 0, turn: 0, lift: 1 });
w.run(9);
w.heli().hold({ fwd: 0, turn: 0, lift: 0 });
w.run(2);
const { flight } = w.heli();
const { x: x0, y: y0, z: z0 } = flight;
const friendAt = (y) => () => w.remotes.see(7, x0 + 1, y, z0 + 2, 0, { pitch: 0, roll: 0, rpm: 1, landed: false }, DT);
w.run(4, friendAt(y0 + 100));
check(y0 > 110 && Math.hypot(flight.x - x0, flight.z - z0) < 0.5, "a friend's helicopter far above leaves it alone");
w.run(5, friendAt(y0));
check(Math.hypot(flight.x - x0 - 1, flight.z - z0 - 2) > 10 && flight.z < z0 - 3, "one in the same place moves it aside, away from the friend");
const wall = flight.z - 80;
m.addLiftLine([-500, flight.y + 3, wall, 500, flight.y + 3, wall], 4.5, 0.7, 3.7);
w.heli().hold({ fwd: 1, turn: 0, lift: 0 });
w.run(8);
check(Math.abs(flight.z - wall - 9.7) < 0.5, `a lift's ropes stop it (${(flight.z - wall).toFixed(1)} m before them)`);

process.exit(failures ? 1 : 0);
