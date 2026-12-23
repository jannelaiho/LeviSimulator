import { build } from "./helpers/build.mjs";

const load = async (contents) => {
  const out = await build({
    stdin: { contents, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    nodePaths: [new URL("../node_modules", import.meta.url).pathname],
    define: { "import.meta.env.DEV": "false", "import.meta.env.VITE_FLAGS": '""' },
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}#${Math.random()}`);
};

let bad = 0;
const check = (ok, msg) => {
  if (!ok) bad++;
  console.log(ok ? "PASS" : "FAIL", msg);
};

const device = { matches: true, addEventListener: (_, f) => (device.changed = f) };
globalThis.matchMedia = () => device;
const m = await load(`
  export { calmMotion, swayOn } from "./src/comfort/motion.ts";
  export { prefs, setPrefs } from "./src/ui/prefs.ts";
  export { CameraRig } from "./src/player/cameraRig.ts";
  export { PerspectiveCamera, Vector3 } from "three";
  export { LampPulse, MAX_FLASHES_A_SECOND, CALM_PULSE, CALM_BAR_S, CALM_PACE } from "./src/comfort/flashes.ts";
  export { lampFrame } from "./src/interiors/lamps.ts";
  export { strobeLevel } from "./src/interiors/clubFx.ts";
  export { biggerPx, biggerStyle } from "./src/comfort/bigText.ts";
  export { RUN_SHAPE, TARGET_SHAPE } from "./src/comfort/shapes.ts";
  export { mountPoleShapes } from "./src/world/pisteShapes.ts";
  export { Group } from "three";
  export { comesUnseen, sideOf, soundLine, wordsFor } from "./src/comfort/soundWords.ts";
  export { KeepGoing } from "./src/comfort/keepGoing.ts";
  export { subtitles } from "./src/ui/subtitles.ts";
`);

check(m.calmMotion() && !m.swayOn(), "a device that asks for less movement gets it without a visit to Settings");
device.matches = false;
device.changed();
check(!m.calmMotion() && m.swayOn(), "and the game follows when the device changes its mind");
m.setPrefs({ calm: "on" });
check(m.calmMotion(), "Calmer motion can be on whatever the device says");
device.matches = true;
device.changed();
m.setPrefs({ calm: "off" });
check(!m.calmMotion(), "and off");

const ride = (intox, speed) => {
  const cam = new m.PerspectiveCamera(65);
  const rig = new m.CameraRig(cam);
  rig.autoFollow = false;
  const p = { mode: speed ? "ski" : "walk", yaw: 0, speed, vx: 0, vz: -speed, vy: 0, steer: speed ? 1 : 0, grounded: true, butt: false, airTime: 0 };
  let tilt = 0;
  let last = null;
  let moved = 0;
  for (let i = 0; i < 600; i++) {
    rig.update(0, 0, 0, p, { dx: 0, dy: 0, wheel: 0 }, 1 / 60, i / 60, intox, () => 0);
    if (i < 300) continue;
    tilt = Math.max(tilt, Math.abs(new m.Vector3(1, 0, 0).applyQuaternion(cam.quaternion).y));
    if (last) moved = Math.max(moved, cam.position.distanceTo(last));
    last = cam.position.clone();
  }
  return { tilt, moved, fov: cam.fov };
};
const drunk = ride(90, 0);
const fast = ride(0, 25);
check(drunk.tilt > 0.1 && fast.fov > 75, `by default a drunk camera tilts (${drunk.tilt.toFixed(2)} rad) and speed widens the view (${fast.fov.toFixed(0)}°)`);
m.setPrefs({ shake: false });
const steady = ride(90, 0);
check(steady.tilt < 1e-6 && steady.moved < 1e-6, "without drunk camera sway the camera neither drifts nor tilts");
m.setPrefs({ shake: true, calm: "on" });
const calm = ride(90, 25);
check(
  calm.tilt < 1e-6 && calm.moved < 1e-3 && calm.fov === 65,
  `calmer motion stills sway, shake, banking and the widening view at speed (${calm.tilt.toFixed(4)} rad, ${calm.moved.toFixed(4)} m, ${calm.fov}°)`,
);
m.setPrefs({ calm: "off" });

/** Flashes in the worst second: pairs of opposing changes of a tenth of full light or more, as WCAG counts them. */
const flashes = (levelAt) => {
  const turns = [];
  let from = levelAt(0);
  let dir = 0;
  for (let i = 1; i < 60 * 80; i++) {
    const v = levelAt(i / 60);
    if (Math.sign(v - from) === dir) from = v;
    else if (Math.abs(v - from) >= 0.1) {
      dir = Math.sign(v - from);
      from = v;
      turns.push(i / 60);
    }
  }
  let worst = 0;
  for (const [i, t] of turns.entries()) worst = Math.max(worst, turns.filter((q, j) => j >= i && q < t + 1).length);
  return worst / 2;
};
/** Drums at each time in `kicks` of a loop, as SongPlayer.beat() gives them, through the limiter the rooms use. */
const lamps = (loop, kicks) => {
  const raw = (t) => Math.max(0, ...kicks.map((k) => 1 - (((t % loop) - k + loop) % loop) * 5));
  const pulse = new m.LampPulse();
  const levels = Array.from({ length: 60 * 80 }, (_, i) => pulse.level(raw(i / 60), 1 / 60));
  return { raw, held: (t) => levels[Math.round(t * 60)] };
};
const every = (n, gap) => Array.from({ length: n }, (_, i) => i * gap);
for (const [what, loop, kicks] of [
  ["techno, four to the floor", 240 / 130, every(4, 60 / 130)],
  ["humppa at 200 beats a minute", 240 / 200, every(4, 60 / 200)],
  ["a double kick drum at 168", 240 / 168, every(8, 30 / 168)],
  ["kicks on and beside the beat", 240 / 142, [0, 0.25, 0.42, 0.7, 1.05, 1.3]],
]) {
  const { raw, held } = lamps(loop, kicks);
  const lamp = (level) => (t) => 0.3 + 0.7 * level(t);
  const n = flashes(lamp(held));
  check(n >= 1 && n <= m.MAX_FLASHES_A_SECOND, `lamps: ${n} flashes in the worst second, ${flashes(lamp(raw))} without the limit (${what})`);
  const s = flashes((t) => m.strobeLevel(t / loop, held(t)));
  check(s >= 1 && s <= m.MAX_FLASHES_A_SECOND, `strobe: ${s} flashes in the worst second (${what})`);
}
check(flashes((t) => m.strobeLevel(t / m.CALM_BAR_S, m.CALM_PULSE)) < 1, "and never with calmer motion");
const lampReach = (pace) => {
  const light = { color: { setHSL() {} }, position: { x: 0 }, intensity: 0 };
  let far = 0;
  for (let t = 0; t < 120; t += 1 / 60) {
    m.lampFrame([{ fx: "disco", phase: 0, base: 1, light }], t, 1 / 60, m.CALM_PULSE, 0, 1, pace);
    far = Math.max(far, Math.abs(light.position.x));
  }
  return far;
};
check(lampReach(m.CALM_PACE) < lampReach(1) + 0.1, "slowed disco lamps stay over the floor");

check(
  m.biggerPx(11) === 14 && m.biggerPx(13) === 16 && m.biggerPx(16) === 20 && m.biggerPx(26) === 26,
  "bigger text grows small text and leaves headings alone",
);

const style = (props) => ({
  getPropertyValue: (p) => props[p] ?? "",
  getPropertyPriority: () => "",
  *[Symbol.iterator]() {
    yield* Object.keys(props);
  },
});
check(m.biggerStyle(style({ "font-size": "12px" })) === "font-size:15px", "a plain size grows");
check(m.biggerStyle(style({ font: "600 14px/1.1 var(--f-body)" })) === "font-size:18px", "so does one inside a font that names a variable");
check(m.biggerStyle(style({ font: "600 var(--t-small)/1 var(--f-body)" })) === "", "a size from a token is left to the token");
check(m.biggerStyle(style({ "--t-small": "12px", "--r": "8px" })) === "--t-small:15px", "and only text tokens grow");

const line = (d) => `${m.RUN_SHAPE[d].width} ${m.RUN_SHAPE[d].dash}`;
const grades = ["novice", "easy", "intermediate", "advanced"];
check(new Set(grades.map(line)).size === 4, "every grade of a run has a line of its own");
check(new Set(grades.map((d) => m.RUN_SHAPE[d].shape)).size === 4, "and a shape of its own");
check(new Set(Object.values(m.TARGET_SHAPE)).size === Object.keys(m.TARGET_SHAPE).length, "and so has every kind of target");

const poles = new m.Group();
m.mountPoleShapes(
  poles,
  grades.flatMap((difficulty, i) => [0, 1].map((x) => ({ x, y: 0, z: i, yaw: 0, difficulty, color: "#1f5fd1" }))),
);
check(poles.children.length === 0, "slope poles carry no plates by default");
m.setPrefs({ shapes: true });
const plates = poles.children[0];
check(plates?.visible && plates.children.length === 4 && plates.children.every((p) => p.count === 2), "with shapes on every pole has the plate of its grade");
const size = (p) => (p.geometry.computeBoundingBox(), p.geometry.boundingBox);
check(
  plates.children.every((p) => size(p).min.y > 1.2 && size(p).max.y < 2.2),
  "at the top of the pole",
);
check(new Set(plates.children.map((p) => p.geometry.index.count + ":" + size(p).max.y.toFixed(2))).size === 4, "each in a shape of its own");
m.setPrefs({ shapes: false });
check(!plates.visible && poles.children.length === 1, "and they go when it is off again");

const north = [0, -1];
check(m.sideOf(0, 30, ...north) === "behind you" && m.sideOf(0, -30, ...north) === "ahead", "sounds are told ahead or behind");
check(m.sideOf(30, 0, ...north) === "to the right" && m.sideOf(-30, 0, ...north) === "to the left", "and to the right side");
check(m.sideOf(1, 1, ...north) === "" && m.soundLine("Horn", "") === "[Horn]", "a sound at your ear has no side");
check(m.comesUnseen(0, 30, 0, -10, ...north), "a car that comes from behind is told");
check(!m.comesUnseen(0, 30, 0, 10, ...north) && !m.comesUnseen(0, -30, 0, 10, ...north), "one that drives away or is in the picture is not");
m.setPrefs({ subtitles: "off" });
check(m.subtitles.offer("Moi!", "Teemu", 2, 2) === null, "subtitles off shows no line");

const feet = new m.KeepGoing();
feet.press("KeyW");
check(!feet.on, "a tap forward goes nowhere by itself by default");
m.setPrefs({ keepGoing: true });
feet.press("KeyW");
check(feet.on, "with the setting one press goes on");
feet.press("KeyD");
check(feet.on, "steering does not stop it");
feet.press("KeyE");
check(!feet.on, "using something does, so a seat or a bar game is not left again at once");
feet.press("KeyW");
feet.press("KeyW");
check(!feet.on, "the next press stops");
feet.press("ArrowUp");
feet.press("KeyS");
check(!feet.on, "and so does a press back");
feet.press("KeyW");
m.setPrefs({ keepGoing: false });
check(!feet.on, "switching the setting off stops too");

process.exit(bad ? 1 : 0);
