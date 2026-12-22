import { build } from "esbuild";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: 'export { default as feature } from "./src/heli/fly.feature.ts"; export { Group, PerspectiveCamera } from "three";',
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  define: { "import.meta.env": "{}" },
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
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

function open(state) {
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
    onQuest: null,
    sendQuest: (op, _qid, d) => !!sent.push([op, ...d]),
  };
  const g = { state };
  m.feature.mount({
    get: (id) => ({ heli, net })[id],
    simWorld: { heightAt: () => 100, collide: () => false, pisteAt: () => null, features: { venues: [], roads: [], lifts: [], pistes: [] } },
    world: { root: new m.Group(), meta: { size: 5000 } },
    camera,
    rig: { dist: 6, snap: noop, follow: noop },
    avatar: { root: { visible: true } },
    controls: { down: () => false },
    state: () => g.state,
    toast: noop,
    onTick: (at, fn) => (ticks[at] ??= []).push(fn),
    onFrame: (at, fn) => (frames[at] ??= []).push(fn),
    onPromptOverride: noop,
    onDispose: noop,
    debug: (_n, h) => {
      debug = h;
    },
  });
  const run = (s, each) => {
    for (let t = 0; t < s; t += DT) {
      for (const f of ticks.afterStep) f({ state: g.state, dt: DT });
      each?.();
      const f = { state: g.state, dt: DT, paused: false, pos: g.state.player };
      for (const at of ["player", "afterRemotes"]) for (const fn of frames[at]) fn(f);
    }
  };
  return { g, net, sent, run, heli: () => debug, lent: () => lent };
}

const a = open(newState());
a.run(0.1);
check(a.heli().start() && a.g.state.stats.money === 740, "a helicopter is rented");
a.run(0.1);
check(!a.g.state.heliParked, "nothing is noted while it is flown");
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

const c = open(load(saved));
c.net.onQuest(7, "Friend", "mark", "heli", [0, 0, 0]);
c.run(1.5);
check(c.heli().parked.x === 14 && c.g.state.heliParked.x === 14, "it makes room for one that was left in its place meanwhile");
const d = open(newState());
d.run(0.1);
d.heli().start();
d.heli().out();
d.net.onQuest(7, "Friend", "mark", "heli", [0, 0, 0]);
d.run(1.5);
check(d.heli().parked.x === 0, "one that was there all along does not");

process.exit(failures ? 1 : 0);
