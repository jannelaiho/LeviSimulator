import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export { default } from "./src/debug/setups.feature.ts";
export { applyDriveCommand, currentVehicle } from "./src/sim/vehicle.ts";
export { newState } from "./src/sim/state.ts";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
installStorageStub();
globalThis.document ??= {
  createElement: () => ({
    getContext: () => ({ createLinearGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    toDataURL: () => "data:image/jpeg;base64,AA",
  }),
};
const {
  default: feature,
  applyDriveCommand,
  currentVehicle,
  newState,
} = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")).catch((e) => {
  console.log("IMPORT FAIL", String(e.message).slice(0, 300));
  process.exit(1);
});

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const pushed = [];
const posed = [];
const extras = [];
const added = new Map();
const groups = new Map();
let selfId = 0;
let revealed = 0;
const debug = {};
const state = { player: { x: 100, z: 200, yaw: 0 }, crime: {} };
const handles = {
  net: {
    id: { nick: "me", look: [0, 0, 0, 0, 0, 0, 0] },
    remotes: { map: added, add: (id, nick) => added.set(id, { nick, push() {} }), remove: (id) => added.delete(id), serverNow: () => 0 },
  },
  phone: { isOpen: false, open() {}, close() {}, feed: { offer: () => true }, camera: { revealSheet: () => revealed++ } },
  quests: {
    coop: {
      groups,
      get self() {
        return selfId;
      },
    },
  },
};
const rules = { active: () => null, clock: () => 0 };
handles.events = { rules };
const entered = [];
handles.interiors = {
  requestEnter: (id) => {
    entered.push(id);
    state.interior = { id, x: 0, z: 0 };
  },
  interiorWorld: (id) => ({ v1: { door: { x: 10, z: 20 } }, cabin: { door: { x: 30, z: 40 } } })[id] ?? null,
  layout: () => ({ points: [{ kind: "bar", x: 3, z: 4 }] }),
};
const mk = (debugOn) => ({
  debugOn,
  state: () => state,
  simWorld: { heightAt: () => 0 },
  npcs: { extras, spawnBear: () => ({}), spawnMoose: () => null, traffic: { pose: (spot, as) => posed.push(spot && { ...spot, as }) } },
  push: (c) => {
    pushed.push(c);
    if (c.type === "teleport") Object.assign(state.player, { x: c.x, z: c.z });
    if (c.type === "interiorWarp") handles.warp ? handles.warp() : Object.assign(state.interior, { x: c.x, z: c.z });
  },
  get: (k) => handles[k],
  onFrame() {},
  debug: (k, v) => (debug[k] = v),
});

feature.mount(mk(false));
ok(!debug.setup, "nothing is published without debug");
feature.mount(mk(true));
const S = debug.setup;
ok(S && typeof S.gun === "function", "published as setup");

{
  ok(/derby is not on/.test(S.derby(1)), "derby: refused while there is none");
  rules.active = () => ({});
  S.derby(3, 40);
  ok(Math.abs(rules.clock() - (3 * 100 + 12 + 40)) < 1, "derby: the shared clock is that second of that heat");
}

S.gun("rifle");
ok(state.crime.guns.rifle > 0, "gun: the player owns it");
ok(pushed.map((c) => c.cmd.op).join() === "loadAll,draw", "gun: loads then draws");
ok(typeof S.gun("nonsense") === "string", "gun: an unknown id is refused with a reason");
S.gun("rifle", false);
ok(pushed.at(-1).cmd.op === "holster", "gun: holsters");

{
  const sim = newState();
  Object.assign(sim.player, { x: 100, z: 200, yaw: 0, mode: "walk" });
  const world = { collide: () => false, heightAt: () => 0, features: { spawns: [], venues: [] } };
  const drive = {};
  const lab = mk(true);
  lab.state = () => sim;
  lab.push = (c) => applyDriveCommand(sim, c.cmd, world);
  lab.debug = (_k, v) => Object.assign(drive, v);
  feature.mount(lab);
  const sitsIn = () => sim.player.mode === "drive" && currentVehicle(sim)?.kind;
  ok(
    (await drive.vehicle("pickup", 5)) === true && sitsIn() === "pickup" && Math.abs(currentVehicle(sim).z - 195) < 1e-6,
    "vehicle: enters one ahead (forward is -z at yaw 0)",
  );
  const first = currentVehicle(sim);
  first.speed = 12;
  ok((await drive.vehicle("van")) === true && sitsIn() === "van", "vehicle: from a moving pickup into a van");
  ok(
    !sim.drive.vehicles.includes(first) && Math.hypot(currentVehicle(sim).x - first.x, currentVehicle(sim).z - first.z) < 1e-6,
    "vehicle: the van takes the pickup's place",
  );
  ok((await drive.vehicle("van")) === true && sitsIn() === "van", "vehicle: the same kind again gives a fresh one");
  const reason = await drive.vehicle("car", 40).catch((e) => e.message);
  ok(/could not get into the car/.test(reason), `vehicle: too far away throws the reason (${reason})`);
}

ok(typeof S.coop("group_photo") === "string", "coop: refused without a self id");
selfId = 7;
ok(typeof S.coop("nope") === "string", "coop: refused for a non co-op quest");
ok(S.coop("group_photo", 2) === true && groups.get("7:group_photo").members.length === 3, "coop: a started group of three");
ok(added.size === 2, "coop: the fake members stand in the room");
S.clearRemotes();
ok(added.size === 0, "clearRemotes removes them");

ok(S.bear(30) === true && typeof S.moose(30) === "string", "bear / moose report whether they fit");
S.traffic(-5, 6, 0.3);
S.traffic(null);
ok(posed[0].x === -5 && posed[0].z === 6 && posed[0].yaw === 0.3 && posed[1] === null, "traffic: places the picture car and takes it away");
S.traffic(1, 2, 0, { kind: "plow", speed: 6 });
ok(posed[2].as.kind === "plow" && posed[2].as.speed === 6, "traffic: hands on the kind and the speed");
S.row(5, 0.7);
S.row(6, 0.7);
const drawn = [];
for (const draw of extras) draw({ batch: { add: (x, y, z, _yaw, pose) => drawn.push([x, z, pose.skis === 2, pose.boardCarry]) } });
const at = state.player;
ok(drawn.length === 7 && drawn.every(([, z]) => Math.abs(at.z - 6 - z) < 1e-6), "row: a second one takes the place of the first");
ok(Math.abs(drawn[3][0] - at.x) < 1e-6 && Math.abs(drawn[6][0] - drawn[0][0] - 4.2) < 1e-6, "row: centred ahead, evenly apart");
ok(!drawn.some((d) => d[2] || d[3]), "row: nobody carries anything unless asked");
drawn.length = 0;
S.row(5, 0.7, true);
for (const draw of extras) draw({ batch: { add: (x, y, z, _yaw, pose) => drawn.push([x, z, pose.skis === 2, pose.boardCarry]) } });
ok(drawn.length === 9 && drawn[7][2] && drawn[8][3] && drawn[7][0] > drawn[6][0], "row: one with skis and one with a snowboard stand at its end when asked");
ok(typeof S.chaser() === "string", "chaser: refused before there is a drive state");
state.stats = {};
state.drive = {};
ok(S.chaser(4, 1) === true && state.drive.chaser.itemId === state.drive.skis.itemId, "chaser: comes for the skis the player took");
ok(S.postSheet() === true && revealed === 1, "postSheet offers a photo and shows the sheet");
let shown = true;
let refusal = null;
let posted = 0;
const sheet = {
  classList: { contains: () => shown },
  querySelector: (q) => (q === ".st.bad" ? refusal && { textContent: refusal } : { click: () => (posted++, (shown = !!refusal)) }),
};
globalThis.document.querySelector = (q) => (q === ".fg-sheet" ? sheet : null);
ok((await S.post("hei")) === true && posted === 1, "post presses Post and waits for the sheet to close");
shown = true;
refusal = "One post every 30 s";
ok((await S.post("hei")) === refusal, "post hands back why the server refused");
pushed.length = 0;
ok(typeof (await S.interior("nope")) === "string", "interior: an unknown room is refused");
ok((await S.interior("v1", "bar")) === true && entered[0] === "v1", "interior: walks in and stands on the point");
ok(pushed[0].type === "teleport" && pushed.at(-1).type === "interiorWarp" && pushed.at(-1).x === 3, "interior: teleports to the door, then warps to the point");
ok(typeof (await S.interior("v1", "bed")) === "string", "interior: a missing point kind is refused");
delete state.interior;
ok((await S.interior("cabin")) === true && state.player.x === 30, "interior: a room that is no venue is entered too");
delete state.interior;
state.player.mode = "ski";
ok((await S.interior("v1")) === true && pushed.some((c) => c.type === "toggleSkis"), "interior: takes the skis off first");
state.interior = { id: "v1", x: 9, z: 9 };
let frames = false;
globalThis.__seed = { standsStill: () => !frames };
handles.warp = () => {};
const refused = await S.interior("v1", "bar").catch((e) => e.message);
ok(/__seed\.during/.test(refused), "a setup that has to wait on a standing seeded page throws");
const waiting = S.interior("v1", "bar");
// as `__seed.during(setup.x())` does: the frames start only once the setup has been called
frames = true;
setTimeout(() => Object.assign(state.interior, { x: 3, z: 4 }), 60);
ok((await waiting) === true, "and waits when frames start right after the call");
delete handles.warp;
delete globalThis.__seed;
process.exit(bad ? 1 : 0);
