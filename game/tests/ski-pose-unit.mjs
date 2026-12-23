import { build } from "./helpers/build.mjs";

globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
const out = await build({
  stdin: {
    contents: [
      `export { boardNotOnYet, boardPose, boardUnderArm, bootsOnly, equipmentBoardYaw, equipmentPose, locoPose, newGait, skiPose, skisOnShoulder, swapFooting } from "./src/npc/anim.ts";`,
      `export { newPose } from "./src/npc/rig.ts";`,
      `export { NUM_KEYS } from "./src/player/poseKeys.ts";`,
      `export * as THREE from "three";`,
      `export { moved } from "./src/npc/body/motion.ts";`,
      `export { gunPose } from "./src/combat/weapons.ts";`,
      `export { airPose, grabPose } from "./src/player/avatar.ts";`,
      `export { boardOnSnow, footOnSnow, reach, riseAcross, snowPlane, xcSkiUnder } from "./src/npc/skiFeet.ts";`,
      `export { newXcAnim, xcPose, XC_TECHS } from "./src/npc/xcAnim.ts";`,
      `export { loc } from "./src/npc/localMatrix.ts";`,
      `export { newBodyFrame, placeBody, placeRoot, HIP_X, SHIN, THIGH } from "./src/npc/skeleton.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { boardPose, skiPose, newPose } = M;
let failed = 0;
const check = (condition, name) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) failed++;
};
const pose = (lean, tuck = 0, plough = 0) => skiPose(newPose(), lean, tuck, plough, 0, 0, 0);
const left = pose(0.5),
  right = pose(-0.5),
  hardLeft = pose(0.65),
  hardRight = pose(-0.65),
  flat = pose(0),
  wedge = pose(0, 0, 1),
  tuck = pose(0, 1);

check(left.kneeL > left.kneeR && left.hipL > left.hipR, "a left turn flexes the inside leg and leaves the outside leg longer");
check(right.kneeR > right.kneeL && right.hipR > right.hipL, "a right turn mirrors outside-leg loading");
check(hardLeft.kneeL > hardLeft.kneeR && hardRight.kneeR > hardRight.kneeL, "outside-leg loading holds through the maximum turn lean");
check(left.rootRoll > 0 && left.torsoRoll < 0 && left.skiYawL === 0, "turn lean edges the body while the torso counters and skis keep their line");
check(wedge.legOutL > flat.legOutL && wedge.armOutL > flat.armOutL, "snowplough stance widens the skis and arms");
check(tuck.torsoPitch > flat.torsoPitch && tuck.crouch > flat.crouch, "tuck lowers and folds the skier");
const before = pose(0.149),
  after = pose(0.151);
check(Math.abs(before.shL - after.shL) < 0.002 && Math.abs(before.poleL - after.poleL) < 0.002, "arm and pole transitions stay smooth through shallow turns");

const board = (edge, tuck = 0, speed = 0) => boardPose(newPose(), edge, 0, 0, 0, tuck, speed);
const bFlat = board(0),
  bCarve = board(0.5),
  bBack = board(-0.5),
  bTuck = board(0, 1),
  bFast = board(0, 0, 18);
check(Math.abs(bCarve.rootPitch) > 0.2 && bCarve.rootPitch === -bBack.rootPitch, "a carve leans the boarder well into the turn, mirrored both ways");
check(bCarve.kneeL > bFlat.kneeL, "a hard carve loads the knees");
check(bCarve.armOutL > bFlat.armOutL && bCarve.armOutR < bFlat.armOutR, "arms counter-balance the carve");
check(bTuck.torsoPitch > bFlat.torsoPitch && bTuck.kneeL > bFlat.kneeL, "a boarder tucks and sinks like a skier");
check(bFast.kneeL > bFlat.kneeL, "a boarder crouches lower at speed");
check(Number.isFinite(boardPose(newPose(), NaN, 0, 0, 0, NaN, NaN).rootPitch), "bad inputs give a finite pose");

const { THREE } = M;
const RIDES = [];
for (const along of [-0.42, -0.2, 0, 0.2])
  for (const across of [-0.42, 0, 0.3])
    for (const lean of [-0.6, 0, 0.6]) {
      RIDES.push(["ski", skiPose(newPose(), lean, 0, 0, along, 1, 0, 9, across), along, across]);
      RIDES.push(["tuck", skiPose(newPose(), lean, 1, 0, along, 1, 0, 15, across), along, across]);
      RIDES.push(["plough", skiPose(newPose(), lean, 0, 1, along, 1, 0, 6, across), along, across]);
    }
const YAW = 0.7;
/** Feet, skis and hips of a pose that stands on a plane through the origin, as rig.ts draws them. */
function stood(p, left, yaw = YAW) {
  const body = M.newBodyFrame();
  const upright = new THREE.Matrix4().makeRotationY(yaw);
  M.placeRoot(body.root, 0, 0, 0, yaw, p, 1);
  M.placeBody(body, p, 0);
  const snow = new THREE.Matrix4();
  M.snowPlane(snow, upright, body.root, p);
  const ground = p.board ? new THREE.Matrix4() : snow;
  if (p.board) M.boardOnSnow(ground, snow, p);
  const foot = new THREE.Matrix4();
  M.footOnSnow(foot, ground, p, left);
  return { body, foot, ground, leg: M.reach({ hip: 0, out: 0, knee: 0 }, body.pelvis, foot, left) };
}
const surface = (v, along, across) => {
  const ahead = -v.x * Math.sin(YAW) - v.z * Math.cos(YAW),
    right = v.x * Math.cos(YAW) - v.z * Math.sin(YAW);
  return ahead * Math.tan(along) + right * Math.tan(across);
};
let worstSki = 0,
  worstReach = 0;
for (const [, p, along, across] of RIDES)
  for (const left of [true, false]) {
    const { body, foot, leg } = stood(p, left);
    for (const z of [-0.85, 0.7]) {
      const end = new THREE.Vector3(0, -0.128, z).applyMatrix4(foot);
      worstSki = Math.max(worstSki, Math.abs(end.y - p.rootY - surface(end, along, across)));
    }
    const knee = new THREE.Vector3(0, -M.THIGH, 0);
    const ankle = new THREE.Vector3(0, -M.SHIN, 0).applyEuler(new THREE.Euler(-leg.knee, 0, 0)).add(knee);
    ankle.applyEuler(new THREE.Euler(leg.hip, 0, leg.out, "ZXY"));
    ankle.x += left ? -M.HIP_X : M.HIP_X;
    ankle.applyMatrix4(body.pelvis);
    worstReach = Math.max(worstReach, ankle.distanceTo(new THREE.Vector3().setFromMatrixPosition(foot)));
  }
check(worstSki < 0.09, `both ends of both skis lie on the snow on any slope (worst ${worstSki.toFixed(3)} m)`);
check(worstReach < 0.05, `the legs reach the skis on any slope (worst ${worstReach.toFixed(3)} m)`);

let worstBoard = 0;
for (const along of [-0.42, 0, 0.2])
  for (const across of [-0.3, 0, 0.3]) {
    const p = boardPose(newPose(), 0, along, 0, 0, 0, 9, across);
    const { ground } = stood(p, true);
    const nose = new THREE.Vector3(-0.6, 0, 0).applyMatrix4(ground);
    // the rider's frame is a quarter turn to the right of the way they go
    const ahead = -nose.x * Math.sin(YAW + Math.PI / 2) - nose.z * Math.cos(YAW + Math.PI / 2);
    worstBoard = Math.max(worstBoard, Math.abs(nose.y - p.rootY - ahead * Math.tan(along)));
  }
check(worstBoard < 0.04, `the nose of a board follows the slope (worst ${worstBoard.toFixed(3)} m)`);

const flying = skiPose(newPose(), 0, 0, 0, -0.2, 0, 0, 12);
const low = stood(flying, true).leg.knee;
M.airPose(flying, 0.4, 0, 2);
check(stood(flying, true).leg.knee > low + 0.2 && flying.rootY > 0.1, "the legs fold and lift the skis on the way up");
M.grabPose(flying, 1, "mute");
check(stood(flying, true).leg.knee > 1.6 && Object.values(flying).every((x) => typeof x !== "number" || Number.isFinite(x)), "a grab pulls the knees right up");
check(Math.abs(M.riseAcross((x) => x * 0.5, 0, 0, 0) - Math.atan(0.5)) < 1e-9, "the rise across is measured to the right");

/** A right turn after a left one, a hundred frames; answers how far each arm swung ahead of its pose and how low and high the skier went. */
function turns(change = () => {}, tilt = () => 0) {
  const states = new WeakMap(),
    look = { seed: 0.4 };
  const seen = { left: 0, right: 0, low: 0, high: 0 };
  for (let i = 0; i < 100; i++) {
    const lean = 0.55 * Math.cos(Math.PI * Math.min(1, Math.max(0, i - 30) / 30));
    const p = skiPose(newPose(), lean, 0, 0, tilt(i), 0, 0, 10);
    change(p);
    const { pose: drawn } = M.moved(states, p, look, 100 + i / 60);
    seen.left = Math.max(seen.left, drawn.shL - p.shL);
    seen.right = Math.max(seen.right, drawn.shR - p.shR);
    seen.low = Math.max(seen.low, drawn.crouch - p.crouch);
    seen.high = Math.max(seen.high, p.crouch - drawn.crouch);
  }
  return seen;
}
const swung = turns();
check(swung.right > 0.25 && swung.left < 0.01, "the pole for a right turn is planted by the right hand alone");
check(swung.high > 0.03, "the skier rises between two turns");
const over = turns(undefined, (i) => (i < 85 ? -0.35 : 0));
check(over.low > 0.03, "the legs give where a slope flattens");
for (const [what, change] of [
  ["a drink", (p) => Object.assign(p, { cup: true, shR: 0.35, elbowR: 1.5, armOutR: 0.22 })],
  ["a cigarette", (p) => Object.assign(p, { shL: 0.25, elbowL: 1.6, armOutL: 0.18 })],
  ["a lowered rifle", (p) => M.gunPose(p, "rifle", 0)],
  ["an aimed rifle", (p) => M.gunPose(p, "rifle", 1)],
]) {
  const busy = turns(change);
  check(busy.left < 0.01 && busy.right < 0.01, `hands that hold ${what} plant no pole`);
}

/** What a cross-country ski of this pose lies on, as rig.ts works it out. */
function xcGround(p, body, yaw) {
  const snow = new THREE.Matrix4();
  if (p.xcStand > 0.999) M.snowPlane(snow, new THREE.Matrix4().makeRotationY(yaw), body.root, p);
  else M.loc(snow, body.root, 0, 0, 0, p.footPitch, 0, 0, "XYZ");
  return snow;
}
/** A leg of a cross-country skier as rig.ts draws it: the ski, and how high its binding is above the slope. */
function xcLeg(p, left, along, across) {
  const body = M.newBodyFrame(),
    side = left ? -1 : 1;
  M.placeRoot(body.root, 0, 0, 0, YAW, p, 1);
  M.placeBody(body, p, 0);
  const [thigh, shin, boot, ski] = [0, 0, 0, 0].map(() => new THREE.Matrix4());
  const [hip, knee, out, foot, turn] = left ? [p.hipL, p.kneeL, p.legOutL, p.footL, p.skiYawL] : [p.hipR, p.kneeR, p.legOutR, p.footR, p.skiYawR];
  M.loc(thigh, body.pelvis, side * M.HIP_X, 0, 0, hip, 0, side * out, "ZXY");
  M.loc(shin, thigh, 0, -M.THIGH, 0, -knee, 0, 0, "XYZ");
  M.loc(boot, shin, 0, -M.SHIN, 0, knee - hip + p.footPitch + foot, turn, p.footRoll * p.xcStand - side * out, "ZYX");
  if (p.stand > 0) {
    const snow = stood(p, left).foot;
    const [at, turned, size] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
    boot.decompose(at, turned, size);
    at.lerp(new THREE.Vector3().setFromMatrixPosition(snow), p.stand);
    turned.slerp(new THREE.Quaternion().setFromRotationMatrix(snow), p.stand);
    boot.compose(at, turned, size);
  }
  M.xcSkiUnder(ski, boot, xcGround(p, body, YAW), p, left);
  const sole = new THREE.Vector3(0, -0.1, -0.16).applyMatrix4(boot);
  return { up: new THREE.Vector3().setFromMatrixColumn(ski, 1).normalize(), high: sole.y - surface(sole, along, across) };
}
const xcRide = (tech, phase, along, across, lean = 0) =>
  M.xcPose(newPose(), M.newXcAnim(), { tech, phase, lean, slopePitch: along, across, speed: 4, time: 1, seed: 0.4, sink: 0, tired: 0 }, 1);

/** The pair coming off in the walking pose of the game: the furthest the feet, and what is on them, tilt away from the slope, in degrees. */
function takeOff(kind, along, across) {
  const states = new WeakMap(),
    look = { seed: 0.4 },
    gait = M.newGait(),
    board = kind === "board";
  const rise = (x, z) => surface({ x, z }, along, across);
  const normal = new THREE.Vector3(-rise(1, 0), 1, -rise(0, 1)).normalize();
  const cur = board
    ? boardPose(newPose(), 0, along, 0, 0, 0, 0, across)
    : kind === "xc"
      ? xcRide(0, 0, along, across)
      : skiPose(newPose(), 0, 0, 0, along, 0, 0, 0, across);
  let worst = 0,
    onFeet = 0;
  for (let i = 0; i < 70; i++) {
    const u = Math.min(1, i / 49);
    const yaw = YAW + (board && u < 1 ? M.equipmentBoardYaw(false, u) : 0);
    const to = M.locoPose(newPose(), gait, i / 60, 5, 0.3);
    if (board) M.boardUnderArm(to);
    else M.skisOnShoulder(to);
    if (u < 1) M.equipmentPose(to, board, false, u, along, across, cur.xc);
    for (const key of M.NUM_KEYS) cur[key] += (to[key] - cur[key]) * 0.3;
    M.swapFooting(cur, to);
    for (const key of ["skis", "poles", "board", "boardCarry", "xc"]) cur[key] = to[key];
    const { pose: drawn, footRoll } = M.moved(states, cur, look, 100 + i / 60, { groundAt: rise, x: 0, y: 0, z: 0, yaw });
    if (cur.skis === 1 || cur.board) onFeet++;
    if (cur.skis === 1 && (cur.xc !== (kind === "xc") || (i > 15 && (cur.stand < 0.95 || cur.rootY < 0.025)))) worst = 90;
    const up = new THREE.Vector3();
    if (cur.xc) {
      const { foot, body } = stood(drawn, true, yaw);
      const ski = new THREE.Matrix4();
      M.xcSkiUnder(ski, foot, xcGround(drawn, body, yaw), drawn, true);
      worst = Math.max(worst, THREE.MathUtils.radToDeg(up.setFromMatrixColumn(ski, 1).angleTo(normal)));
    }
    if (!cur.xc || cur.stand > 0.95) {
      if (drawn.stand > 0.95 && (cur.skis === 1 || cur.board)) up.setFromMatrixColumn(stood(drawn, true, yaw).foot, 1);
      else up.set(0, 1, 0).applyEuler(new THREE.Euler(drawn.footPitch, yaw, footRoll, "YXZ"));
      worst = Math.max(worst, THREE.MathUtils.radToDeg(up.angleTo(normal)));
    }
  }
  return onFeet > 20 ? worst : 90;
}
const STEEP = (17 * Math.PI) / 180;
for (const kind of ["skis", "xc", "board"]) {
  const worst = Math.max(
    ...[
      [STEEP, 0],
      [-STEEP, 0],
      [0, STEEP],
      [-0.2, -0.2],
    ].map(([along, across]) => takeOff(kind, along, across)),
  );
  check(worst < 3, `feet and ${kind} keep to the slope while they come off (worst ${worst.toFixed(1)} degrees)`);
}

let xcTilt = 0,
  xcGap = 0;
for (let tech = 0; tech < M.XC_TECHS; tech++)
  for (const [along, across] of [
    [0, STEEP],
    [0, -STEEP],
    [STEEP, 0],
    [-STEEP, 0],
    [0.2, -0.2],
  ])
    for (let i = 0; i < 20; i++)
      for (const left of [true, false]) {
        const level = xcLeg(xcRide(tech, i / 20, 0, 0), left, 0, 0);
        const p = xcRide(tech, i / 20, along, across);
        const { up, high } = xcLeg(p, left, along, across);
        const normal = new THREE.Vector3(-surface({ x: 1, z: 0 }, along, across), 1, -surface({ x: 0, z: 1 }, along, across)).normalize();
        const swung = Math.abs(left ? p.xcSkiL : p.xcSkiR);
        xcTilt = Math.max(xcTilt, THREE.MathUtils.radToDeg(up.angleTo(normal) - swung));
        xcGap = Math.max(xcGap, Math.abs(high - level.high));
      }
check(xcTilt < 3, `cross-country skis lie on the slope in every technique (worst ${xcTilt.toFixed(1)} degrees)`);
check(xcGap < 0.07, `cross-country skis are as high above a slope as above level snow (worst ${xcGap.toFixed(3)} m)`);
for (const lean of [0.3, -0.3]) {
  const p = xcRide(0, 0, 0, 0, lean),
    downhill = skiPose(newPose(), lean, 0, 0, 0, 0, 0);
  const { up } = xcLeg(p, true, 0, 0);
  const right = up.x * Math.cos(YAW) - up.z * Math.sin(YAW);
  check(Math.abs(right + Math.sin(lean)) < 0.01, `cross-country skis tip on edge into a ${lean > 0 ? "left" : "right"} turn`);
  check(Math.sign(p.rootRoll) === Math.sign(downhill.rootRoll), "cross-country and downhill skiers lean the same way in a turn");
}
{
  const lying = Object.assign(newPose(), { skis: 1, xc: true, rootPitch: Math.PI / 2 });
  check(Math.abs(xcLeg(lying, true, 0, 0).up.y) < 0.1, "the skis of a skier who lies down lie down with them");
}

/** Boots on a slope while the pair goes on: the steepest they tilt, and the largest step in one frame. */
function putOn(kind, slope) {
  const states = new WeakMap(),
    look = { seed: 0.4 },
    cur = newPose();
  const spot = { groundAt: (_x, z) => -z * Math.tan(slope), x: 0, y: 0, z: 0, yaw: 0 };
  let before = Number.NaN,
    most = 0,
    step = 0;
  for (let i = 0; i < 90; i++) {
    const to = kind === "board" ? boardPose(newPose(), 0, slope, 0, 0) : skiPose(newPose(), 0, 0, 0, slope, 0, 0);
    to.xc = kind === "xc";
    const u = Math.min(1, Math.max(0, i - 20) / 50);
    if (kind === "board") M.boardNotOnYet(to, u);
    M.equipmentPose(to, kind === "board", true, u, slope, 0, false);
    for (const key of M.NUM_KEYS) cur[key] += (to[key] - cur[key]) * (i ? 0.18 : 1);
    M.swapFooting(cur, to);
    cur.skis = to.skis;
    cur.board = to.board;
    cur.xc = to.xc;
    const tilt = M.moved(states, cur, look, 100 + i / 60, spot).pose.footPitch;
    if (i > 0) step = Math.max(step, Math.abs(tilt - before));
    before = tilt;
    most = Math.max(most, Math.abs(tilt));
  }
  return { most, step };
}
for (const slope of [0.44, -0.44]) {
  const seen = ["skis", "xc"].map((kind) => putOn(kind, slope));
  check(Math.max(...seen.map((s) => s.most)) < 0.47 && Math.max(...seen.map((s) => s.step)) < 0.06, "boots keep to the slope while skis go on");
}
/** The largest tilt (degrees) and rise (metres) of a cross-country ski in one frame, while the pair goes on or comes off. */
function xcJump(puttingOn, along, across) {
  const cur = puttingOn ? newPose() : xcRide(0, 0, along, across);
  const gait = M.newGait();
  let last = null,
    tilt = 0,
    rise = 0,
    seen = 0;
  for (let i = 0; i < 90; i++) {
    const to = puttingOn ? xcRide(0, 0, along, across) : M.locoPose(newPose(), gait, i / 60, 5, 0.3);
    if (!puttingOn) M.skisOnShoulder(to);
    const u = i / 49;
    if (u < 1) M.equipmentPose(to, false, puttingOn, u, along, across, !puttingOn);
    for (const key of M.NUM_KEYS) cur[key] += (to[key] - cur[key]) * 0.49;
    M.swapFooting(cur, to);
    cur.skis = to.skis;
    cur.xc = to.xc;
    if (cur.skis !== 1) {
      last = null;
      continue;
    }
    const now = xcLeg(cur, true, along, across);
    if (last) {
      tilt = Math.max(tilt, THREE.MathUtils.radToDeg(now.up.angleTo(last.up)));
      rise = Math.max(rise, Math.abs(now.high - last.high));
    }
    last = now;
    seen++;
  }
  return seen > 20 ? { tilt, rise } : { tilt: 90, rise: 9 };
}
for (const [along, across] of [
  [0, STEEP],
  [0, -STEEP],
  [0.2, -0.2],
])
  for (const puttingOn of [true, false]) {
    const { tilt, rise } = xcJump(puttingOn, along, across);
    check(tilt < 1 && rise < 0.05, `cross-country skis ${puttingOn ? "go on" : "come off"} without a jump (${tilt.toFixed(1)} degrees, ${rise.toFixed(3)} m)`);
  }
const boots = skiPose(newPose(), 0, 0, 0, 0.44, 0, 0);
M.bootsOnly(boots);
check(boots.stand === 0 && boots.footPitch === 0 && boots.footRoll === 0, "boots without skis leave the slope to the walking feet");

if (failed) process.exitCode = 1;
