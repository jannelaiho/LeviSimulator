import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export * as THREE from "three";
export { setPrefs } from "./src/ui/prefs.ts";
export { CameraRig, CLOSEST } from "./src/player/cameraRig.ts";
export { cameraTaken, eyesFit, OwnEyes } from "./src/player/ownEyes.ts";
export { pinchNotch } from "./src/ui/pinch.ts";
export { watches } from "./src/season/skyTilt.ts";
`);
const { THREE } = g;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 1 / 60;
const camera = new THREE.PerspectiveCamera();
const rig = new g.CameraRig(camera);
const eyes = new g.OwnEyes(camera, rig);
const wait = () => {
  for (let i = 0; i < 20; i++) eyes.zoom({ wheel: 0 }, DT);
};
const scroll = (wheel, fits = true) => {
  eyes.step(fits);
  const mouse = { wheel };
  eyes.zoom(mouse, DT);
  return mouse.wheel;
};

ok(!eyes.chosen, "the view behind the player is the default");
rig.dist = 6;
wait();
scroll(-1);
ok(!eyes.chosen, "a scroll in from farther out only zooms");
rig.dist = g.CLOSEST;
scroll(-1);
ok(!eyes.chosen, "one long scroll in stops behind the player");
wait();
scroll(-1, false);
ok(!eyes.chosen, "a scroll while something else has the view, such as a rifle's scope, does not switch");
wait();
scroll(-1);
ok(eyes.chosen, "one more scroll in at the closest zoom looks out of the player's own eyes");
ok(scroll(-1) === 0 && eyes.chosen, "scrolling on changes nothing");
ok(scroll(1, false) === 1 && eyes.chosen, "nor does it switch back");
ok(scroll(1) === 0 && !eyes.chosen, "a scroll out goes back behind the player, at the closest zoom");

const state = (player = {}, more = {}) => ({ interior: null, player: { mode: "walk", yaw: 0, speed: 0, ...player }, ...more });
const free = { aim: 0, focus: null, autoFollow: true };
for (const mode of ["walk", "ski", "lift"]) ok(g.eyesFit(state({ mode }), free, false), `fits: ${mode}`);
for (const mode of ["crashed", "drive", "inside"]) ok(!g.eyesFit(state({ mode }), free, false), `seen from outside: ${mode}`);
ok(!g.eyesFit(state({}, { interior: { id: "bar" } }), free, false), "seen from outside: a room");
ok(!g.eyesFit(state(), { ...free, aim: 0.5 }, false), "seen from outside: aiming");
ok(!g.eyesFit(state(), { ...free, focus: new THREE.Vector3() }, false), "seen from outside: talking to somebody");
ok(!g.eyesFit(state(), { ...free, autoFollow: false }, false), "seen from outside: a selfie or another act with its own camera");
ok(!g.eyesFit(state({}, { heliRide: { seat: 1 } }), free, false), "seen from outside: a helicopter's passenger");
ok(!g.eyesFit(state({}, { happenings: { sled: { t: 0 } } }), free, false), "seen from outside: the reindeer derby");
ok(!g.eyesFit(state({}, { ice: { swim: { t: 0 } } }), free, false), "seen from outside: a swim in the ice hole");
ok(!g.eyesFit(state(), free, true), "seen from outside: a ride or a game");
ok(!g.eyesFit(state({ mode: "ski", trick: { flip: 1, spin: 0 } }), free, false), "seen from outside: a flip");
ok(!g.eyesFit(state({}, { brawl: { heat: 1, downT: 0 } }), free, false), "seen from outside: a fight");

{
  const idle = () => ({
    scene: false,
    phone: { selfie: false },
    choice: { isOpen: false },
    features: {
      ride: { riding: null },
      tours: { riding: false },
      heliFly: { flight: null },
      join: { busy: null },
      minigames: { current: null },
      events: { karaoke: { active: false } },
    },
  });
  const taken = (w) => g.cameraTaken(w.scene, w.phone, { get: (name) => w.features[name] }, w.choice);
  ok(taken(idle()) === false, "nothing has the camera while nothing is going on");
  const takers = {
    "a film or the dream": (w) => (w.scene = true),
    "a selfie": (w) => (w.phone.selfie = true),
    "the bus ride": (w) => (w.features.ride.riding = { t: 0 }),
    "a tour": (w) => (w.features.tours.riding = true),
    "a flown helicopter": (w) => (w.features.heliFly.flight = { t: 0 }),
    "joining somebody": (w) => (w.features.join.busy = { t: 0 }),
    "a mini-game": (w) => (w.features.minigames.current = { id: "molkky" }),
    "the choice wheel": (w) => (w.choice.isOpen = true),
    karaoke: (w) => (w.features.events.karaoke.active = true),
  };
  for (const [name, start] of Object.entries(takers)) {
    const w = idle();
    start(w);
    ok(taken(w) === true, `takes the camera: ${name}`);
  }
}

{
  const stander = { speed: 0, mode: "walk" };
  const fresh = new g.CameraRig(camera);
  ok(!g.watches(fresh, stander), "a camera nobody has stepped yet counts as taken");
  for (const chosen of [false, true]) {
    eyes.chosen = chosen;
    const view = chosen ? "from the player's own eyes" : "from behind the player";
    eyes.step(true);
    ok(rig.free === true && g.watches(rig, stander), `the camera is free for the midnight show while nothing else has it, ${view}`);
    eyes.step(false);
    ok(rig.free === false && !g.watches(rig, stander), `the camera is taken on a ride or in a game, ${view}`);
  }
}

eyes.chosen = true;
eyes.step(true);
{
  const s = state();
  rig.yaw = 2.5;
  for (let i = 0; i < 200; i++) eyes.turnBody(s, DT);
  ok(s.player.yaw > 1.3 && s.player.yaw < 1.6, "the body turns after a look over the shoulder");
  const walking = state({ speed: 2 });
  eyes.turnBody(walking, DT);
  ok(walking.player.yaw === 0, "walking, the legs decide where the body points");
}

function bob(calm) {
  g.setPrefs({ calm: calm ? "on" : "off" });
  const root = new THREE.Group();
  let up = 1.6;
  const avatar = { root, eyesAt: (out) => out.set(0, up, 0).add(root.position) };
  eyes.step(false);
  eyes.step(true);
  let lo = 9;
  let hi = 0;
  for (let i = 0; i < 240; i++) {
    up = 1.6 + 0.04 * Math.sin(i * DT * 12);
    root.position.x += 0.02;
    eyes.look(avatar, null, DT);
    if (i < 60) continue;
    lo = Math.min(lo, camera.position.y);
    hi = Math.max(hi, camera.position.y);
  }
  ok(Math.abs(camera.position.x - root.position.x) < 1e-6, `the eyes keep up with the body${calm ? ", calmer motion" : ""}`);
  return hi - lo;
}
const lively = bob(false);
const calm = bob(true);
ok(
  lively < 0.04 && calm < 0.012 && calm < lively / 2,
  `calmer motion takes the head's bob away (${(lively * 100).toFixed(1)} cm to ${(calm * 100).toFixed(1)} cm)`,
);

ok(
  g.pinchNotch(100, 130) === -1 && g.pinchNotch(100, 80) === 1 && g.pinchNotch(100, 104) === 0,
  "fingers apart zoom in, together out, and a small slip does nothing",
);

if (bad) process.exit(1);
console.log("ALL OK");
