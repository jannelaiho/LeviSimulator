import fs from "node:fs";
import { build } from "./helpers/build.mjs";

const flagOn = {
  name: "flag-on",
  setup(b) {
    b.onLoad({ filter: /[\\/]src[\\/]flags\.ts$/ }, ({ path }) => ({
      contents: fs.readFileSync(path, "utf8").replace("CHARACTER_BODY_ENABLED: boolean = false", "CHARACTER_BODY_ENABLED: boolean = true"),
      loader: "ts",
    }));
  },
};
const out = await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export { CharacterBatch, FEAT, newPose, PART } from "./src/npc/rig.ts";`,
      `export * from "./src/npc/skeleton.ts";`,
      `export { loadBody, bodyData, BONE, BONES, TEXELS } from "./src/npc/body/mesh.ts";`,
      `export { drawnMotion, moved } from "./src/npc/body/motion.ts";`,
      `export { idlePose, mixPose, seatedPose, skiPose, walkPose } from "./src/npc/anim.ts";`,
      `export { cleanCharLook, randomCharLook, toRigLook, toWire } from "./src/profiles/look.ts";`,
      `export { toLook } from "./src/net/identity.ts";`,
      `export { guardArms, movePose } from "./src/combat/poses.ts";`,
      `export { localFightPose } from "./src/combat/localPose.ts";`,
      `export { throwPose, THROW_RELEASE } from "./src/combat/weapons.ts";`,
      `export { applyEmote } from "./src/player/emotes.ts";`,
      `export { freeHandBusy, skisOnShoulder } from "./src/npc/equipment.ts";`,
      `export { climbPose } from "./src/player/climbPose.ts";`,
      `export { Avatar } from "./src/player/avatar.ts";`,
      `export { netPose } from "./src/fishnet/pose.ts";`,
      `export { RemotePlayer } from "./src/net/remotes.ts";`,
      `export { NUM_KEYS } from "./src/player/poseKeys.ts";`,
      `export { carRidePose, BACK_ROOF_DROP } from "./src/player/ridePose.ts";`,
      `export { shirtLook } from "./src/npc/shirt.ts";`,
      `export { bareLook, makeLook } from "./src/npc/look.ts";`,
      `export { castLook, castOf, HAT, ownHat, ownJacket } from "./src/npc/body/cast.ts";`,
      `export { lookFromWire, lookToWire } from "./src/npcshare/wire.ts";`,
      `export { Graphics } from "./src/render/index.ts";`,
      `export { Rng } from "./src/npc/rng.ts";`,
      `export { Matrix4, Quaternion, Triangle, Vector3 } from "three";`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.url": '"file:///"' },
  plugins: [flagOn],
});
const file = fs.readFileSync(new URL("../src/npc/body/character.bin", import.meta.url));
Object.assign(globalThis, {
  localStorage: { getItem: () => null, setItem() {} },
  location: { search: "", hash: "", href: "http://x/" },
  fetch: async () => new Response(file),
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

await M.loadBody();
const { joints, levels } = M.bodyData();
const sizes = [
  [joints.hipY, M.HIP_H],
  [joints.hipX, M.HIP_X],
  [joints.thigh, M.THIGH],
  [joints.shin, M.SHIN],
  [joints.torso, M.TORSO_Y],
  [joints.shX, M.SHOULDER_X],
  [joints.shY, M.SHOULDER_Y],
  [joints.ua, M.UARM],
  [joints.fa, M.FARM],
  [joints.neck, M.NECK_Y],
];
ok(
  sizes.every(([a, b]) => a === b),
  "the sculpted body has the skeleton's sizes",
);

let sound = true;
for (const g of levels) {
  const { aBone, aWeight } = g.attributes;
  for (let v = 0; v < aWeight.count; v++) {
    const w = Array.from(aWeight.array.subarray(v * 4, v * 4 + 4));
    const b = Array.from(aBone.array.subarray(v * 4, v * 4 + 4));
    if (w.reduce((s, x) => s + x, 0) !== 255 || b.some((x) => x >= M.BONES)) sound = false;
  }
}
ok(levels.length === 3 && sound, "every vertex's weights add up to one, in all three levels of detail");

const GLOVE = 22;
const SLIM_TOP = 45;
const [armX, armY] = [Math.sin(joints.arm), -Math.cos(joints.arm)];
const rightHand = (g, show, keep) => {
  const { position, aMeta } = g.attributes;
  const points = new Map();
  for (let v = 0; v < position.count; v++) {
    if (aMeta.getY(v) !== show || position.getX(v) < 0) continue;
    const [dx, dy, z] = [position.getX(v) - joints.wrist[0], position.getY(v) - joints.wrist[1], position.getZ(v)];
    const p = { along: dx * armX + dy * armY, up: dy * armX - dx * armY, z };
    if (keep(p)) points.set(v, p);
  }
  return points;
};
const separate = (g, points) => {
  const group = new Map([...points.keys()].map((v) => [v, v]));
  const root = (v) => (group.get(v) === v ? v : root(group.get(v)));
  const index = g.index.array;
  for (let i = 0; i < index.length; i += 3) {
    const own = [index[i], index[i + 1], index[i + 2]].filter((v) => points.has(v));
    for (const v of own) group.set(root(v), root(own[0]));
  }
  return new Set([...points.keys()].map(root)).size;
};
const digits = levels.slice(0, 2).map((g) => [
  separate(
    g,
    rightHand(g, GLOVE, (p) => p.along > joints.fingers.knuckle + 0.03 && p.z > joints.fingers.thumb),
  ),
  separate(
    g,
    rightHand(g, GLOVE, (p) => p.along > joints.fingers.knuckle && p.z < joints.fingers.thumb),
  ),
]);
ok(
  digits.every(([fingers, thumbs]) => fingers === 4 && thumbs === 1),
  `a hand has four fingers and a thumb apart from each other, also on the lighter body (${digits.join(" and ")})`,
);
const thickness = (points) => Math.max(...[...points.values()].map((p) => Math.hypot(p.up, p.z)));
const steps = levels.slice(0, 2).map((g) => {
  const atWrist = (p) => p.along > -0.05 && p.along < 0.005;
  return thickness(rightHand(g, GLOVE, atWrist)) - thickness(rightHand(g, SLIM_TOP, atWrist));
});
ok(
  steps.every((d) => Math.abs(d) < 0.006),
  `a bare arm is as thick as the hand where they meet (${steps.map((d) => (d * 1000).toFixed(1))} mm)`,
);

const BARE_LEGS = 47;
const LEG_MATERIAL = 16;
const TOWEL_HEM = joints.hipY - 0.31;
const drawnAt = (g, batchOfOne, v) => {
  const rows = batchOfOne.body.bones.value.image.data;
  const { position, aBone, aWeight } = g.attributes;
  const rest = new M.Vector3().fromBufferAttribute(position, v);
  const drawn = new M.Vector3();
  for (let k = 0; k < 4; k++) {
    const m = rows.subarray(aBone.getComponent(v, k) * 12);
    const w = aWeight.getComponent(v, k);
    const along = (r) => m[r] * rest.x + m[r + 1] * rest.y + m[r + 2] * rest.z + m[r + 3];
    drawn.add(new M.Vector3(along(0), along(4), along(8)).multiplyScalar(w));
  }
  return drawn;
};
/** How many times a closed surface goes around a point: 0 outside it, 1 inside. */
const windings = (triangles, p) => {
  let angle = 0;
  for (const t of triangles) {
    const [a, b, c] = [t.a.clone().sub(p), t.b.clone().sub(p), t.c.clone().sub(p)];
    const [la, lb, lc] = [a.length(), b.length(), c.length()];
    const under = la * lb * lc + a.dot(b) * lc + b.dot(c) * la + c.dot(a) * lb;
    angle += 2 * Math.atan2(a.dot(b.clone().cross(c)), under);
  }
  return Math.round(Math.abs(angle) / (4 * Math.PI));
};
const furthestOut = (g, batchOfOne) => {
  const { position, aMeta } = g.attributes;
  const index = g.index.array;
  const at = new Map();
  const legs = [];
  const towel = [];
  for (let i = 0; i < index.length; i += 3) {
    const corners = [index[i], index[i + 1], index[i + 2]];
    if (aMeta.getY(corners[0]) !== BARE_LEGS) continue;
    for (const v of corners) if (!at.has(v)) at.set(v, drawnAt(g, batchOfOne, v));
    if (aMeta.getX(corners[0]) === LEG_MATERIAL) legs.push(corners);
    else towel.push(new M.Triangle(...corners.map((v) => at.get(v))));
  }
  const nearest = new M.Vector3();
  let out = 0;
  for (const corners of legs)
    for (const share of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [0.5, 0.5, 0],
      [0, 0.5, 0.5],
      [0.5, 0, 0.5],
    ]) {
      if (corners.reduce((y, v, k) => y + position.getY(v) * share[k], 0) < TOWEL_HEM) continue;
      const p = corners.reduce((sum, v, k) => sum.addScaledVector(at.get(v), share[k]), new M.Vector3());
      if (windings(towel, p) === 0) out = Math.max(out, Math.min(...towel.map((t) => t.closestPointToPoint(p, nearest).distanceTo(p))));
    }
  return out;
};
const strides = Array.from({ length: 6 }, (_, k) => [1.5, 3, 5].map((speed) => M.walkPose(M.newPose(), (k * Math.PI) / 3, speed))).flat();
const standing = [0, 1, 2, 3, 5].map((variant) => M.idlePose(M.newPose(), 2, variant, 1));
const guests = [
  [0.88, 0.8],
  [1, 1],
  [1.1, 1.3],
].map(([scale, limb]) => M.bareLook({ ...M.makeLook(new M.Rng(9), "street"), scale, limb }));
const showing = levels.map((g, level) => {
  let out = 0;
  for (const guest of guests)
    for (const pose of [...standing, ...strides]) {
      const one = new M.CharacterBatch(1, "guest");
      if (level === 1) one.liteR2 = -1;
      one.begin();
      one.add(0, 0, 0, 0, pose, guest, level === 2 ? 1 : 0);
      one.end();
      out = Math.max(out, furthestOut(g, one));
    }
  return out;
});
ok(
  showing.every((d) => d < 0.012),
  `a towel hides the thighs of somebody who stands, walks or runs, on all three bodies (${showing.map((d) => (d * 1000).toFixed(1))} mm)`,
);

const looks = Array.from({ length: 40 }, (_, i) => M.makeLook(new M.Rng(i + 1), "street"));
const poses = looks.map((_, i) => M.walkPose(M.newPose(), i * 0.7, 1.5));
const before = JSON.stringify(poses);
const batch = new M.CharacterBatch(60, "t");
const wall = performance.now();
let clock = wall;
performance.now = () => clock;
for (let frame = 0; frame < 20; frame++) {
  clock = wall + frame * 16;
  batch.begin();
  looks.forEach((l, i) => batch.add(i * 2, 0, 0, i, poses[i], l));
  batch.end();
}
ok(JSON.stringify(poses) === before, "the movement layered on a walk leaves the pose itself alone");

const texture = batch.body.bones.value;
const boneAt = (row, bone) => {
  const e = Array.from(texture.image.data.subarray((row * M.TEXELS + bone * 3) * 4, (row * M.TEXELS + bone * 3 + 3) * 4));
  return new M.Matrix4().set(...e, 0, 0, 0, 1);
};
const halfway = (a, b) => {
  const [qa, qb] = [new M.Quaternion(), new M.Quaternion()];
  const [sa, sb, at] = [new M.Vector3(), new M.Vector3(), new M.Vector3()];
  a.decompose(at, qa, sa);
  b.decompose(at, qb, sb);
  return new M.Matrix4().compose(at, qa.slerp(qb, 0.5), sa.lerp(sb, 0.5)).elements;
};
let apart = 0;
looks.forEach((_, i) => {
  for (const [half, a, b] of [
    [13, 1, 3],
    [16, 5, 6],
    [17, 0, 7],
    [20, 10, 11],
    [21, 1, 2],
    [22, 0, 1],
  ]) {
    const want = halfway(boneAt(i, a), boneAt(i, b));
    boneAt(i, half).elements.forEach((v, k) => {
      if (k < 12) apart = Math.max(apart, Math.abs(v - want[k]));
    });
  }
});
ok(apart < 1e-3, `a joint bends halfway between the bones on its two sides (off by ${apart.toFixed(5)})`);

const fists = (change) => {
  const b = new M.CharacterBatch(1, "fists");
  b.begin();
  b.add(0, 0, 0, 0, Object.assign(M.newPose(), change), looks[0]);
  b.end();
  const row = b.body.bones.value.image.data;
  return [3, 4].map((slot) => row[(M.BONES * 3 + slot) * 4 + 3]);
};
const [open, poling, cup, leftHeld, bars] = [{}, { poles: true }, { cup: true }, { held: 1, heldL: true }, { fistL: 0.9, fistR: 0.9 }].map(fists);
ok(
  open.every((f) => f === 0) &&
    poling.every((f) => f > 0.9) &&
    cup[0] === 0 &&
    cup[1] > 0.3 &&
    leftHeld[0] > 0.3 &&
    leftHeld[1] === 0 &&
    bars.every((f) => f > 0.8),
  "a hand is open until it holds something, and only the hand that holds it closes",
);

const withSkis = (p) => {
  M.skisOnShoulder(p);
  return p;
};
const carried = (change = {}) => {
  const b = new M.CharacterBatch(1, "carried");
  const p = withSkis(M.walkPose(M.newPose(), 1, 1.5));
  b.begin();
  b.add(0, 0, 0, 0, Object.assign(p, change), looks[0]);
  b.end();
  return [b.countOf(M.PART.Ski), b.countOf(M.PART.Pole)].join();
};
ok(
  carried() === "2,2" &&
    carried({ held: 1, heldL: true }) === "2,0" &&
    carried({ cig: 1 }) === "2,0" &&
    carried({ fistL: 1 }) === "2,0" &&
    carried({ fistL: 0.01 }) === "2,2" &&
    carried({ armOutL: 1.02 }) === "2,2",
  "skis on the shoulder leave both poles to the other hand, unless that hand holds something",
);

const polesSeen = (setUp, change = {}) => {
  const avatar = new M.Avatar();
  setUp(avatar);
  const seen = new Set();
  const player = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, speed: 0, steer: 0, grounded: true, mode: "walk", stumbleX: 0, stumbleZ: 0, ...change };
  const stats = { hasSkis: true, intox: 0, warmth: 80 };
  for (let i = 0; i < 360; i++) {
    avatar.update(player, stats, 1 / 60, 0, i / 60);
    if (i > 60) seen.add(avatar.batch.countOf(M.PART.Pole));
  }
  return [...seen].join();
};
const still = polesSeen(() => {});
const shaken = {
  stumbling: { stumbleX: 3 },
  "climbing a snow bank": { climb: 1, speed: 1.5 },
  tripping: { trip: { t: 0.2, dur: 0.6, ang: 0 }, speed: 3 },
  "being bumped": { wobble: 0.9 },
};
ok(still === "2", "the player holds both poles while standing");
for (const [what, change] of Object.entries(shaken)) {
  const seen = polesSeen(() => {}, change);
  ok(seen === "2", `and keeps them while ${what} (${seen})`);
}
const busy = {
  busking: (a) => (a.hold.busk = 1),
  smoking: (a) => (a.hold.smoke = true),
  "lying knocked down": (a) => (a.fight = { downT: 20, downTotal: 20 }),
  hauling: (a) => (a.emote = (t, _mode, time) => M.netPose(t, time)),
};
for (const [job, setUp] of Object.entries(busy)) ok(polesSeen(setUp) === "0", `the poles are away for the whole of ${job}`);

const gearClearance = (look, pose) => {
  const b = new M.CharacterBatch(1, "clearance");
  b.begin();
  b.add(0, 0, 0, 0, pose, look);
  b.end();
  const slot = b.counts.findIndex((n, i) => n === 4 && [1, 1, 0, 0].every((kind, k) => b.col2[i].array[k * 4 + 3] === kind));
  const at = new M.Vector3();
  const m = new M.Matrix4();
  const nearest = (first, from, to, low, high) => {
    let least = Infinity;
    for (let i = first; i < first + 2; i++) {
      m.fromArray(b.meshes[slot].instanceMatrix.array, i * 16);
      for (let u = 0; u <= 1; u += 0.02) {
        at.lerpVectors(from, to, u).applyMatrix4(m).divideScalar(look.scale);
        if (at.y > low && at.y < high) least = Math.min(least, Math.hypot(at.x, at.z));
      }
    }
    return least;
  };
  if (slot < 0) return { poles: 0, skis: 0 };
  return {
    skis: nearest(2, new M.Vector3(0, -0.117, -0.9), new M.Vector3(0, -0.117, 0.8), 1.35, 1.75),
    poles: nearest(0, new M.Vector3(0, 0.05, 0), new M.Vector3(0, -1.1, 0), 0.75, 1.35),
  };
};
const carriers = looks.flatMap((look) => [
  ...[0, 2, 3, 5].map((variant) => gearClearance(look, withSkis(M.idlePose(M.newPose(), 2, variant, 0.4)))),
  ...[0, 0.8, 1.6, 2.4, 3.2, 4, 4.8, 5.6].map((phase) => gearClearance(look, withSkis(M.walkPose(M.newPose(), phase, 1.5)))),
]);
ok(
  carriers.every((c) => c.skis > 0.12),
  "skis on the shoulder stay clear of the neck, standing and walking",
);
ok(
  carriers.every((c) => c.poles > 0.17),
  "carried poles stay clear of the waist, also in the idles with hands on the hips or arms crossed",
);

const hand = new M.Vector3(...joints.wrist);
const held = new M.Vector3();
const body = M.newBodyFrame();
const arm = M.newArmFrame();
let worst = 0;
looks.forEach((l, i) => {
  const at = (i * M.TEXELS + M.BONE.hand[1] * 3) * 4;
  const m = texture.image.data.subarray(at, at + 12);
  const drawn = [0, 4, 8].map((r) => m[r] * hand.x + m[r + 1] * hand.y + m[r + 2] * hand.z + m[r + 3]);
  const motion = M.placeFigure(body, i * 2, 0, 0, i, poses[i], l);
  M.placeArm(arm, body.torso, motion.pose, false, l.bulk, motion);
  held.set(0, -M.FARM, 0).applyMatrix4(arm.fore);
  worst = Math.max(worst, held.distanceTo(new M.Vector3(...drawn)));
});
ok(worst < 1e-4, `a held item sits where the hand is drawn, for a crowd that outgrew the first texture (${worst.toExponential(1)} m)`);

const scene = { traverse: (f) => batch.group.traverse(f) };
M.Graphics.prototype.flagShadows.call({ scene }, new M.Vector3(5000, 0, 5000), true);
ok(
  batch.body.meshes.every((m) => m.castShadow),
  "people cast a sun shadow in every level of detail",
);

const second = new M.CharacterBatch(2, "t2");
second.begin();
second.add(0, 0, 0, 0, M.walkPose(M.newPose(), 2, 1.5), looks[0]);
second.end();
ok(batch.body.motions.get(looks[0]) !== second.body.motions.get(looks[0]), "a look drawn in two places moves on its own in each");

clock += 1000;
ok(M.drawnMotion(poses[0]).pose === poses[0], "someone no longer drawn is placed by the pose alone");

const OUTFIT = (M.BONES * 3 + 10) * 4 + 2;
const outfit = (l) => {
  batch.begin();
  batch.add(0, 0, 0, 0, M.newPose(), l);
  batch.end();
  return batch.body.bones.value.image.data[OUTFIT];
};
ok(outfit(looks[0]) === 0 && outfit({ ...looks[0], knit: true }) === 1 && outfit(M.bareLook(looks[0])) === 2, "jacket, jumper and towel reach the shader");

const people = Array.from({ length: 200 }, (_, i) => M.makeLook(new M.Rng(i + 1), i % 2 ? "street" : "local"));
const committed = (l) => {
  batch.begin();
  batch.add(0, 0, 0, 0, M.newPose(), l);
  batch.end();
  const [feat, hat] = batch.body.bones.value.image.data.slice(OUTFIT - 2, OUTFIT);
  return { hat, ponytail: (feat & M.FEAT.PONYTAIL) !== 0 };
};
const ROOF = (M.BONES * 3 + 7) * 4 + 3;
const roofFor = (seat, kind) => {
  batch.begin();
  batch.add(0, 0, 0, 0, M.carRidePose(M.newPose(), 1, 1, seat, 1.1, kind), looks[0]);
  batch.end();
  return batch.body.array[ROOF];
};
ok(
  ["fistL", "fistR"].every((k) => M.NUM_KEYS.includes(k)),
  "how closed the hands are goes over to the player's and a friend's figure with the rest of the pose",
);
const inFight = [
  ...["jab", "cross", "hook", "haymaker"].map((move) => (p) => M.movePose(p, move, 0.1)),
  (p) => M.guardArms(p, 1),
  (p) => M.localFightPose(p, { downT: 0, calm: 0 }, 0),
];
ok(
  inFight.every((strike) => {
    const p = M.newPose();
    strike(p);
    return p.fistL === 1 && p.fistR === 1;
  }),
  "every punch, the guard and the stance between blows are made with fists",
);
const waving = (armed) => {
  const p = M.newPose();
  M.skisOnShoulder(p);
  if (armed) p.fistR = 0.85;
  M.applyEmote(p, 1, 0.5);
  return p.fistR;
};
ok(waving(false) === 0 && waving(true) === 0.85, "a hand lets go of the skis on the shoulder to wave, but not of a weapon");
const thrown = [M.newPose(), M.newPose()];
M.throwPose(thrown[0], 0);
M.throwPose(thrown[1], M.THROW_RELEASE);
ok(thrown[0].fistR > 0.5 && thrown[1].fistR === 0, "a throwing hand lets go when the thing leaves it");
ok(M.NUM_KEYS.includes("underRoof"), "how low the roof is goes over to a friend's figure with the rest of the pose");
ok(
  roofFor(0, "car") === 1 && Math.abs(roofFor(2, "taxi") - 1 - M.BACK_ROOF_DROP) < 1e-5 && roofFor(2, "van") === 0 && roofFor(0, "snowcat") === 0,
  "the shader hears that the roof is lower over a back seat, and that a van's is out of a hat's reach",
);
const HEM = (M.BONES * 3 + 11) * 4 + 1;
const coat = M.castLook(M.makeLook(new M.Rng(5), "street", null), "street", "pensioner");
const hemIn = (pose) => {
  batch.begin();
  batch.add(0, 0, 0, 0, pose, coat);
  batch.end();
  return batch.body.array[HEM];
};
const long = M.castOf(coat).hem;
ok(
  long > 1 &&
    [M.newPose(), M.walkPose(M.newPose(), 2, 1.5), M.walkPose(M.newPose(), 2, 5), M.skiPose(M.newPose(), 0.35, 1, 0, 0, 1, 1)].every(
      (p) => Math.abs(hemIn(p) - long) < 1e-5,
    ),
  "a long coat keeps its length standing, walking, running and skiing",
);
ok(hemIn(M.seatedPose(M.newPose(), 1, 1, false)) < 0.5, "a long coat does not hang through the seat of somebody who sits");

const hooded = M.castLook({ ...M.makeLook(new M.Rng(5), "street"), hatType: 0, feat: M.FEAT.PONYTAIL }, "street", "teenager");
ok(committed(hooded).hat === M.HAT.hood && !committed(hooded).ponytail, "a hood keeps the ponytail inside");
ok(committed(M.shirtLook(hooded)).ponytail && committed(M.bareLook(hooded)).ponytail, "and the ponytail shows once the coat is off");
const kinds = new Set(people.map((l) => `${l.cast.cloth} ${l.cast.hat} ${l.cast.stance}`));
ok(kinds.size >= 6, `a crowd is made of different people (${kinds.size} kinds)`);
const worker = people.find((l) => l.cast.cloth === 1);
const trousers = worker.pants.getHex();
const mine = M.ownJacket(worker.cast, worker);
worker.jacket.set("#0000ff");
ok(mine && worker.pants.getHex() === trousers && !M.ownJacket(worker.cast, worker), "a uniform put on later replaces somebody's own clothes");

const strangers = people.filter((l) => {
  const e = [];
  M.lookToWire(l, e);
  const other = M.lookFromWire(e, 0);
  const shape = ({ jacketTint, hatTint, ...rest }) => JSON.stringify(rest);
  return (
    shape(other.cast) !== shape(l.cast) || M.ownJacket(other.cast, other) !== M.ownJacket(l.cast, l) || M.ownHat(other.cast, other) !== M.ownHat(l.cast, l)
  );
});
ok(strangers.length === 0, `another player sees the same people (${strangers.length} of ${people.length} differ)`);

const leaner = people.find((l) => l.cast.stance === 1);
const elbow = (edit, variant = 0, count = 40) => {
  let changed = 0;
  for (let i = 0; i < count; i++) {
    clock += 200;
    const p = M.idlePose(M.newPose(), clock / 1000, variant, 1);
    if (edit(p) === false) continue;
    const before = p.elbowR;
    if (Math.abs(M.moved(new WeakMap(), p, leaner, clock / 1000).pose.elbowR - before) > 0.05) changed++;
  }
  return changed;
};
ok(elbow(() => {}) > 5, "somebody idling in the village puts their hands in their pockets between gestures");
ok(elbow((p) => (p.shR = -0.35)) === 0 && elbow((p) => (p.held = 1)) === 0, "an arm that tows or holds something is left alone");

const serving = (p) => Object.assign(p, { shR: 0.9, elbowR: 1, armOutR: 0.1 });
ok(elbow(serving, 0, 600) + elbow(serving, 5, 600) <= 3, "a bartender's serving arm is left alone");
ok(elbow((p) => p.elbowR > 1.2, 5, 600) === 0, "somebody checking a watch lifts the hand out of the pocket");

const states = new WeakMap();
const copy = { target: M.newPose(), pose: M.walkPose(M.newPose(), 1, 1.5) };
const drawnElbow = () => M.moved(states, copy.pose, leaner, (clock += 33) / 1000).pose.elbowR;
let last = drawnElbow();
let jump = 0;
for (let i = 0; i < 90; i++) {
  M.idlePose(copy.target, 2, 5, 1);
  M.RemotePlayer.prototype.blendPose.call(copy, { snap: false, rate: 8, dt: 1 / 30 });
  jump = Math.max(jump, Math.abs(drawnElbow() - last));
  last = drawnElbow();
}
ok(Math.abs(last - copy.pose.elbowR) > 0.05, "a villager another player runs rests their arms here too");
ok(jump < 0.3, `somebody who stops walking eases into it (largest step ${jump.toFixed(2)})`);

const LOOSE = [5, 6].map((slot) => (M.BONES * 3 + slot) * 4 + 3);
const trailing = (seconds, pose) => {
  let most = 0;
  for (let t = 0; t < seconds; t += 0.016) {
    clock += 16;
    batch.begin();
    batch.add(0, 0, 0, 0, pose(t), looks[1]);
    batch.end();
    if (t > seconds - 1) most = Math.max(most, ...LOOSE.map((at) => Math.abs(batch.body.array[at] - 1)));
  }
  return most;
};
const inStep = trailing(3, (t) => M.walkPose(M.newPose(), t * 6, 1.5));
const atRest = trailing(6, () => M.newPose());
ok(inStep > 0.02 && inStep <= 0.5 && atRest < 0.02, `a scarf's end swings with the steps and comes to rest (${inStep.toFixed(3)}, then ${atRest.toFixed(3)})`);

const crossed = people.find((l) => l.cast.stance === 4);
const off = new WeakMap();
let step = 0;
let prior = null;
for (let i = 0; i < 60; i++) {
  const p = M.idlePose(M.newPose(), 2, 5, 1);
  if (i > 20) M.mixPose(p, M.walkPose(M.newPose(), (i - 20) * 0.2, 1.5), Math.min(1, (i - 20) / 8));
  const now = M.moved(off, p, crossed, (clock += 16) / 1000).pose.elbowR;
  if (prior !== null) step = Math.max(step, Math.abs(now - prior));
  prior = now;
}
ok(step < 0.25, `somebody with crossed arms sets off without a snap (largest step ${step.toFixed(2)})`);

const broad = people.find((l) => l.cast.wide > 0.9);
const up = Object.assign(M.newPose(), { shL: 2.8, shR: 2.8, elbowL: 0.25, elbowR: 0.25, armOutL: 0.18, armOutR: 0.18 });
const lifted = M.moved(new WeakMap(), up, broad, 1);
const palm = (left) => {
  const a = M.newArmFrame();
  M.placeArm(a, new M.Matrix4(), lifted.pose, left, 1, lifted);
  return new M.Vector3(0, -M.FARM, 0).applyMatrix4(a.fore);
};
ok(palm(true).x < -0.12 && palm(false).x > 0.12, "two raised arms clear the head instead of crossing in front of it");

const climb = (y) => {
  const p = M.newPose();
  M.climbPose(p, 7, 0, 0, 0, 0, false, y);
  return p;
};
let widest = 0;
for (const l of people)
  for (let y = 0; y < 3; y += 0.1) {
    const m = M.moved(new WeakMap(), climb(y), l, 1);
    for (const left of [true, false]) {
      const a = M.newArmFrame();
      M.placeArm(a, new M.Matrix4(), m.pose, left, l.bulk, m);
      widest = Math.max(widest, Math.abs(new M.Vector3(0, -M.FARM, 0).applyMatrix4(a.fore).x) * l.scale);
    }
  }
ok(widest < 0.22, `hands on a roof ladder stay between its rails (widest ${widest.toFixed(2)} m)`);

const shapeOf = ({ jacketTint, hatTint, ...rest }) => JSON.stringify(rest);
const faces = new Set();
let mismatched = 0;
for (let i = 0; i < 100; i++) {
  const mine = M.cleanCharLook(M.randomCharLook());
  const seen = shapeOf(M.castOf(M.toLook(M.toWire(mine))));
  if (seen !== shapeOf(M.castOf(M.toRigLook(mine)))) mismatched++;
  faces.add(seen);
}
const made = M.cleanCharLook(M.randomCharLook());
const taller = { ...made, height: 0.93, build: 1.1 };
ok(shapeOf(M.castOf(M.toRigLook(made))) === shapeOf(M.castOf(M.toRigLook(taller))), "the height and build sliders leave the face alone");
ok(mismatched === 0 && faces.size > 40, `friends see the face a player made, and players differ (${mismatched} wrong, ${faces.size} faces)`);

const source = fs.readFileSync("src/npc/body/shader.ts", "utf8");
const read = /int bits = int\(wear\.x( \+ [\d.]+)?\)/.exec(source);
const asShaderReads = (bits) => Math.trunc(Math.fround(Math.fround(bits) + Number(read[1]?.slice(3) ?? 0)));
const laced = M.FEAT.LACES | M.FEAT.TWO_TONE;
const garments = source.match(/if \((mat == 1 [^)]*)\) \{\s*mat4 hips/)?.[1] ?? "";
ok(
  ["mat == 1", "show == 44", "show == 45"].every((part) => garments.includes(part)),
  "trousers, coat and jumper all end at the seat of somebody who sits",
);
ok(read && asShaderReads(laced) === laced && asShaderReads(0xffffff) === 0xffffff, "laces and a two-tone jacket do not grow a beard in the shader");
process.exit(failed ? 1 : 0);
