import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  define: { "import.meta.env": '{"DEV":false}' },
  contents: `
export * from "./src/interiors/band.ts";
export { makeLayout } from "./src/interiors/layout.ts";
export { InteriorLife } from "./src/interiors/life.ts";
export { NUMERIC_POSE_KEYS, HELD_MIC, HELD_STICKS } from "./src/npc/rig.ts";
export { LOADS } from "./src/npc/loads.ts";
export * as K from "./src/npc/skeleton.ts";
export * as THREE from "three";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { K, THREE } = M;

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

ok(![M.HELD_MIC, M.HELD_STICKS].some((code) => M.LOADS[code]), "no load has the code of a microphone or the sticks");

const body = K.newBodyFrame();
const arm = K.newArmFrame();
/** Where something `past` metres beyond the wrist is in the room. */
function reachOf(n, left, past) {
  K.placeRoot(body.root, n.dx, n.dy, n.dz, n.dyaw, n.pose, n.look.scale);
  K.placeBody(body, n.pose, n.look.stoop ?? 0);
  K.placeArm(arm, body.torso, n.pose, left, n.look.bulk);
  return new THREE.Vector3(0, -K.FARM - past, 0).applyMatrix4(arm.fore);
}
const cm = (m) => (m * 100).toFixed(1);

const FPS = 60;
const STEPS_S = 2.1;
const NOT_ANGLES = new Set(["expr", "held", "heldTilt", "rest", "restArms", "cig", "cigPuff"]);
const ANGLES = M.NUMERIC_POSE_KEYS.filter((k) => !NOT_ANGLES.has(k));
function watch(life, seconds, each) {
  const last = new Map();
  for (let f = 0; f < seconds * FPS; f++) {
    const t = 40 + f / FPS;
    each(t, t * STEPS_S, f);
    for (const n of life.active) {
      if (n.dx === undefined) continue;
      const was = last.get(n);
      if (was) for (const [i, k] of ANGLES.entries()) ok(Math.abs(n.pose[k] - was[i]) < 0.5, `${n.spot.role}: ${k} leaps at ${t.toFixed(2)}`);
      last.set(
        n,
        ANGLES.map((k) => n.pose[k]),
      );
    }
  }
}

const lay = M.makeLayout({ id: "v40", kind: "club", name: "Hullu Porsas Areena", area: 0 });
const life = new M.InteriorLife();
life.setLayout(lay);
life.setHour(23);
const band = Object.fromEntries(life.active.filter((n) => ["mic", "guitar", "bass", "drums", "keys"].includes(n.spot.act)).map((n) => [n.spot.act, n]));
life.active = Object.values(band);
ok(life.active.length === 5, "the whole band is on the stage");
for (const [act, n] of Object.entries(band)) ok(n.look.hatless && n.look.glove === n.look.skin, `${act}: no winter clothes`);

const kit = lay.props.find((q) => q.t === "drumKit");
const kitAt = new THREE.Matrix4().makeRotationY(kit.yaw).setPosition(kit.x, kit.y, kit.z);
const SPOT_BEHIND_KIT = 0.85;
const drum = ([x, y, ahead]) => new THREE.Vector3(x, y, SPOT_BEHIND_KIT - ahead).applyMatrix4(kitAt);
const drums = Object.fromEntries(Object.entries(M.DRUMS).map(([k, v]) => [k, drum(v)]));

let mouth = 0,
  above = 0,
  below = 9,
  keys = -9,
  neck = 0;
const hits = { snare: 9, ride: 9, floor: 9 };
const back = new THREE.Matrix4();
life.bandPlaying = true;
watch(life, 20, (t, steps) => {
  life.update(t, 0, steps, 0);
  const mic = reachOf(band.mic, false, 0.06);
  mouth = Math.max(mouth, mic.distanceTo(K.MOUTH.clone().applyMatrix4(body.head)));
  for (const left of [true, false]) {
    const y = reachOf(band.keys, left, 0.06).y - band.keys.spot.y;
    above = Math.max(above, y - M.KEYS_UP);
    below = Math.min(below, y - M.KEYS_UP);
    const tip = reachOf(band.drums, left, 0.3);
    for (const k in hits) hits[k] = Math.min(hits[k], tip.distanceTo(drums[k]));
    ok(tip.y > drums.floor.y - 0.02, "a stick goes through the drums");
  }
  const board = lay.props.find((q) => q.t === "keyboard");
  back.makeRotationY(board.yaw).setPosition(board.x, 0, board.z).invert();
  for (const left of [true, false]) {
    const at = reachOf(band.keys, left, 0.06).applyMatrix4(back);
    keys = Math.max(keys, Math.abs(at.x) - 0.6, Math.abs(at.z + 0.33) - 0.15);
  }
  for (const act of ["guitar", "bass"]) {
    const hand = reachOf(band[act], true, 0.06);
    const [a, b] = M.guitarNeck(act).map((v) => v.applyMatrix4(body.torso));
    neck = Math.max(neck, new THREE.Line3(a, b).closestPointToPoint(hand, true, new THREE.Vector3()).distanceTo(hand));
  }
  ok(band.mic.pose.held === M.HELD_MIC && band.drums.pose.held === M.HELD_STICKS, "the singer has a microphone and the drummer sticks");
});
ok(mouth < 0.2, `the microphone is at the mouth (hand up to ${cm(mouth)} cm away)`);
for (const k in hits) ok(hits[k] < 0.04, `a stick reaches the ${k} (${cm(hits[k])} cm)`);
ok(above < 0.15 && below > 0, `fingers play on the keys (${cm(below)} to ${cm(above)} cm over them)`);
ok(keys < 0, `and not beside them (${cm(keys)} cm)`);
ok(neck < 0.06, `the left hand is on the neck of the guitar (${cm(neck)} cm)`);

life.bandPlaying = true;
watch(life, 20, (t, steps, f) => {
  if (f === 5 * FPS || f === 14 * FPS) life.bandPlaying = !life.bandPlaying;
  life.update(t, 0, steps, 0);
});

ok(band.guitar.guitar.group.visible, "the guitar hangs on its player");
life.active = [];
life.update(61, 0, 130, 0);
ok(!band.guitar.guitar.group.visible, "and leaves the stage with them");

for (const [id, name] of [
  ["v3", "Hullu Porsas"],
  ["v18", "Taiga"],
  ["v34", "Hissi"],
]) {
  const club = M.makeLayout({ id, kind: "club", name, area: 0 });
  const inside = new M.InteriorLife();
  inside.setLayout(club);
  inside.setHour(23.5);
  const dj = inside.active.find((n) => n.spot.act === "dj");
  inside.active = [dj];
  let near = 9,
    low = 9;
  watch(inside, 30, (t, steps) => {
    inside.update(t, 0, steps, 0);
    for (const left of [true, false]) {
      const hand = reachOf(dj, left, 0.06);
      low = Math.min(low, hand.y - dj.spot.y - dj.spot.deck.up);
      const ahead = -(hand.x - dj.spot.x) * Math.sin(dj.spot.yaw) - (hand.z - dj.spot.z) * Math.cos(dj.spot.yaw);
      near = Math.min(near, Math.hypot(ahead - dj.spot.deck.ahead, hand.y - dj.spot.y - dj.spot.deck.up));
    }
  });
  ok(near < 0.16 && low > 0, `${name}: the DJ's hands are on the decks (${cm(near)} cm, ${cm(low)} over)`);
}

console.log(bad ? `band: ${bad} FAILED` : "band: ok");
process.exit(bad ? 1 : 0);
