import { installBody } from "./helpers/body.mjs";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { ClipMeter, Solid } from "./helpers/clip.mjs";
import { DRAWN_FIGURE, drawFigure } from "./helpers/drawnFigure.mjs";

installBrowserStubs();
const out = await buildArt({
  define: { "import.meta.env": '{"DEV":false}' },
  contents: `
export { installBody, bodyData, TEXELS } from "./src/npc/body/mesh.ts";
export { SAT_ON_HEM, SEAT_DEPTH } from "./src/npc/body/shader.ts";
export * from "./src/interiors/band.ts";
export { buildInterior } from "./src/interiors/build.ts";
export { makeLayout } from "./src/interiors/layout.ts";
export { InteriorLife } from "./src/interiors/life.ts";
export { CharacterBatch, NUMERIC_POSE_KEYS, HELD_MIC, HELD_STICKS } from "./src/npc/rig.ts";
export { LOADS } from "./src/npc/loads.ts";
export * as K from "./src/npc/skeleton.ts";
export * as THREE from "three";
${DRAWN_FIGURE}`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBody(M);
const { K, THREE } = M;

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

ok(![M.HELD_MIC, M.HELD_STICKS].some((code) => M.LOADS[code]), "no load has the code of a microphone or the sticks");

const motions = new WeakMap();
const LATER = 100_000;
let time = LATER;
const drawn = (n) => drawFigure(M, n.pose, n.look, { x: n.dx, y: n.dy, z: n.dz, yaw: n.dyaw, time, motions });
const cm = (m) => (m * 100).toFixed(1);

const FPS = 60;
const STEPS_S = 2.1;
const ARM = /^(sh|elbow|armOut|twist)/;
const NOT_ANGLES = new Set(["expr", "held", "heldTilt", "rest", "restArms", "cig", "cigPuff"]);
const ANGLES = M.NUMERIC_POSE_KEYS.filter((k) => !NOT_ANGLES.has(k) && !ARM.test(k));
/** Hands in the air for four seconds of every six, with the ramp of the DanceClock. */
const hands = (t) => Math.max(0, Math.min(1, Math.min(t % 6, 4 - (t % 6)) / 0.35));
/** Arms are compared by where the hand and the elbow are: near the shoulder their angles turn fast without anything to see. */
function watch(life, seconds, each) {
  const last = new Map();
  for (let f = 0; f < seconds * FPS; f++) {
    const t = 40 + f / FPS;
    time = LATER + t;
    each(t, t * STEPS_S, f);
    for (const n of life.active) {
      if (n.dx === undefined) continue;
      const was = last.get(n);
      const figure = drawn(n);
      const now = { angles: ANGLES.map((k) => figure.motion.pose[k]), points: [] };
      for (const left of [true, false]) now.points.push(figure.hand(left, 0.06), new THREE.Vector3().setFromMatrixPosition(figure.arm(left).fore));
      if (was) {
        for (const [i, k] of ANGLES.entries()) ok(Math.abs(now.angles[i] - was.angles[i]) < 0.5, `${n.spot.role}: ${k} leaps at ${t.toFixed(2)}`);
        for (const [i, p] of now.points.entries()) {
          const d = p.distanceTo(was.points[i]);
          ok(d < 0.1, `${n.spot.role}: ${i < 2 ? "left" : "right"} ${i % 2 ? "elbow" : "hand"} leaps ${cm(d)} cm at ${t.toFixed(2)}`);
        }
      }
      last.set(n, now);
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
const hits = { snare: 9, ride: 9, tomL: 9, tomR: 9, floor: 9 };
const back = new THREE.Matrix4();
life.bandPlaying = true;
watch(life, 20, (t, steps) => {
  life.update(t, 0, steps, 0);
  const singer = drawn(band.mic);
  mouth = Math.max(mouth, singer.hand(false, 0.06).distanceTo(K.MOUTH.clone().applyMatrix4(singer.body.head)));
  const keyboarder = drawn(band.keys);
  const drummer = drawn(band.drums);
  for (const left of [true, false]) {
    const y = keyboarder.hand(left, 0.06).y - band.keys.spot.y;
    above = Math.max(above, y - M.KEYS_UP);
    below = Math.min(below, y - M.KEYS_UP);
    const tip = drummer.hand(left, 0.3);
    for (const k in hits) hits[k] = Math.min(hits[k], tip.distanceTo(drums[k]));
    ok(tip.y > drums.floor.y - 0.02, "a stick goes through the drums");
  }
  const board = lay.props.find((q) => q.t === "keyboard");
  back.makeRotationY(board.yaw).setPosition(board.x, 0, board.z).invert();
  for (const left of [true, false]) {
    const at = keyboarder.hand(left, 0.06).applyMatrix4(back);
    keys = Math.max(keys, Math.abs(at.x) - 0.6, Math.abs(at.z + 0.33) - 0.15);
  }
  for (const act of ["guitar", "bass"]) {
    const player = drawn(band[act]);
    const hand = player.hand(true, 0.06);
    const [a, b] = M.guitarNeck(act).map((v) => v.applyMatrix4(player.body.torso));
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
  life.update(t, 0, steps, hands(t));
});

ok(band.guitar.guitar.group.visible, "the guitar hangs on its player");
life.active = [];
life.update(61, 0, 130, 0);
ok(!band.guitar.guitar.group.visible, "and leaves the stage with them");

for (const [id, name, kind] of [
  ["v3", "Hullu Porsas"],
  ["v18", "Taiga"],
  ["v34", "Hissi"],
  ["v22", "Tuikku", "restaurant"],
]) {
  const club = M.makeLayout({ id, kind: kind ?? "club", name, area: 0 });
  const inside = new M.InteriorLife();
  inside.setLayout(club);
  inside.setHour(23.5);
  const dj = inside.active.find((n) => n.spot.act === "dj");
  inside.active = [dj];
  let near = 9,
    low = 9;
  watch(inside, 30, (t, steps) => {
    inside.update(t, 0, steps, hands(t));
    const figure = drawn(dj);
    for (const left of [true, false]) {
      const hand = figure.hand(left, 0.06);
      low = Math.min(low, hand.y - dj.spot.y - dj.spot.deck.up);
      const ahead = -(hand.x - dj.spot.x) * Math.sin(dj.spot.yaw) - (hand.z - dj.spot.z) * Math.cos(dj.spot.yaw);
      near = Math.min(near, Math.hypot(ahead - dj.spot.deck.ahead, hand.y - dj.spot.y - dj.spot.deck.up));
    }
  });
  ok(near < 0.16 && low > 0, `${name}: the DJ's hands are on the decks (${cm(near)} cm, ${cm(low)} over)`);
  const { spot } = dj;
  const floor = club.points.find((p) => p.kind === "dance");
  const toDecks = { x: -Math.sin(spot.yaw), z: -Math.cos(spot.yaw) };
  ok((floor.x - spot.x) * toDecks.x + (floor.z - spot.z) * toDecks.z > spot.deck.ahead, `${name}: the DJ faces the dance floor`);
  const booth = club.props.find((p) => p.t === "djBooth");
  if (booth) {
    const drawn = M.buildInterior({ ...club, props: [booth] });
    const records = new THREE.Box3();
    const v = new THREE.Vector3();
    drawn.root.updateMatrixWorld(true);
    drawn.root.traverse((m) => {
      const at = m.geometry?.getAttribute("position");
      for (let i = 0; i < (at?.count ?? 0); i++) {
        v.fromBufferAttribute(at, i).applyMatrix4(m.matrixWorld);
        const high = v.y - spot.y - spot.deck.up;
        if (high > -0.04 && high < 0.03 && Math.abs(v.x - booth.x) < 1 && Math.abs(v.z - booth.z) < booth.d / 2) records.expandByPoint(v);
      }
    });
    records.getCenter(v);
    const ahead = (v.x - spot.x) * toDecks.x + (v.z - spot.z) * toDecks.z;
    ok(Math.abs(ahead - spot.deck.ahead) < 0.1, `${name}: the records are drawn where the DJ reaches for them (${cm(ahead)} cm ahead)`);
  }
}

const TOUCH_M = 0.03;
const THRONE_R = 0.2;
const meter = new ClipMeter({ ...THREE, ...M });
for (const [id, name, kind, ...gear] of [
  ["v40", "Hullu Porsas Areena", "club", "drumKit", "keyboard"],
  ["v3", "Hullu Porsas", "club", "retroDj"],
  ["v18", "Taiga", "club", "scaffold"],
  ["v34", "Hissi", "club", "gondola"],
  ["v22", "Tuikku", "restaurant", "djBooth"],
]) {
  const room = M.makeLayout({ id, kind, name, area: 0 });
  const things = gear.map((t) => {
    const { root } = M.buildInterior({ ...room, rooms: [], platforms: [], solids: [], props: [room.props.find((p) => p.t === t)] });
    root.updateMatrixWorld(true);
    return new Solid(THREE, root);
  });
  if (gear[0] === "drumKit") {
    const side = new THREE.Vector3();
    let crossed = 0;
    for (let turn = 0; turn < Math.PI * 2; turn += 0.1)
      for (const r of [0.08, 0.12, 0.16])
        for (const down of [0.02, 0.05, 0.08]) {
          side.copy(drums.snare).add({ x: Math.cos(turn) * r, y: -down, z: Math.sin(turn) * r });
          if (things[0].layers(side) > 1) crossed++;
        }
    ok(!crossed, `the snare stands clear of the other drums (${crossed} places inside both)`);
  }
  const crew = new M.InteriorLife();
  crew.batch.liteR2 = 0;
  crew.setLayout(room);
  crew.setHour(23);
  crew.active = crew.npcs.filter((n) => ["dj", "drums", "keys"].includes(n.spot.act));
  ok(crew.active.length === gear.length, `${name}: everybody is at their gear`);
  const deepest = new Map();
  for (const playing of [true, false]) {
    crew.bandPlaying = playing;
    for (let f = 0; f < 40; f++) {
      const t = 40 + f * 0.37;
      crew.update(t, 0, t * STEPS_S, (f % 3) / 2);
      for (const [i, n] of crew.active.entries())
        for (const { part, at } of meter.limbs(crew.batch.body.array, i, 3)) {
          if (n.spot.act === "drums" && part === "thigh" && Math.hypot(at.x - n.dx, at.z - n.dz) < THRONE_R) continue;
          const deep = Math.max(...things.map((thing) => thing.depth(at)));
          const what = `${n.spot.role}'s ${part}`;
          if (deep > (deepest.get(what) ?? TOUCH_M)) deepest.set(what, deep);
        }
    }
  }
  for (const [what, deep] of deepest) ok(false, `${name}: the ${what} is ${cm(deep)} cm inside the gear`);
}

console.log(bad ? `band: ${bad} FAILED` : "band: ok");
process.exit(bad ? 1 : 0);
