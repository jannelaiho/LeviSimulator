import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { AVERAGE_CAST, CLOTH, HAT, STANCE } from "../../npc/body/cast";
import { resetPose, type Pose } from "../../npc/rig";
import { FEAT, type Look } from "../../npc/rigTypes";
import { FARM, HIP_H, newArmFrame, newBodyFrame, placeArm, placeFigure } from "../../npc/skeleton";
import { rideArmIK, rideLegIK } from "../../player/ridePose";
import { celMaterial } from "./cel";

const WOOD = "#c9a873";
const STEEL = "#4a4d4b";
const HANDLE = [0.21, 0.93, -0.42] as const;
const RUNNER_X = 0.17;
const RUNNER_Y = 0.055;

function part(g: THREE.BufferGeometry, color: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const plain = g.index ? g.toNonIndexed() : g;
  plain.deleteAttribute("uv");
  plain.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
  const c = new THREE.Color(color);
  const n = plain.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  plain.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return plain;
}
const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  part(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
const bar = (from: number[], to: number[], r: number, color: string) => {
  const a = new THREE.Vector3(...from),
    b = new THREE.Vector3(...to);
  const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  const m = a.add(b).multiplyScalar(0.5);
  return part(g, color, m.x, m.y, m.z);
};

/** A family kick sled pressed into service: birch seat, spring-steel runners, and today's parcels tied on with string. */
function sledGeometry(): THREE.BufferGeometry {
  const g: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const x = s * RUNNER_X;
    g.push(box(0.022, 0.03, 1.75, STEEL, x, 0.02, -0.3));
    g.push(bar([x, 0.02, -1.17], [x, 0.13, -1.36], 0.013, STEEL), bar([x, 0.13, -1.36], [x, 0.3, -1.42], 0.013, STEEL));
    g.push(box(0.07, 0.018, 0.34, "#2f2f2d", x, 0.045, 0.2));
    g.push(bar([x, 0.02, -0.16], [x, 0.95, -0.42], 0.017, WOOD));
    g.push(bar([x, 0.3, -1.42], [x, 0.44, -0.98], 0.013, STEEL), bar([x, 0.02, -0.95], [x, 0.44, -0.92], 0.015, WOOD));
  }
  g.push(bar([-0.29, HANDLE[1], HANDLE[2]], [0.29, HANDLE[1], HANDLE[2]], 0.02, "#8d5f3a"));
  for (const z of [-0.93, -0.8, -0.67, -0.54]) g.push(box(0.38, 0.02, 0.1, WOOD, 0, 0.45, z));
  for (const y of [0.62, 0.74]) g.push(box(0.36, 0.06, 0.018, WOOD, 0, y, -0.34 - (y - 0.62) * 0.28, 0.27));

  const crate = "#a98a5c";
  g.push(box(0.4, 0.24, 0.02, crate, 0, 0.59, -0.98), box(0.4, 0.24, 0.02, crate, 0, 0.59, -0.5));
  g.push(box(0.02, 0.24, 0.48, crate, -0.2, 0.59, -0.74), box(0.02, 0.24, 0.48, crate, 0.2, 0.59, -0.74));
  const parcel = (w: number, h: number, d: number, paper: string, x: number, y: number, z: number, ry: number, rz = 0) => {
    g.push(box(w, h, d, paper, x, y, z, 0, ry, rz));
    g.push(box(w + 0.006, h + 0.006, 0.012, "#7d5236", x, y, z, 0, ry, rz), box(0.012, h + 0.006, d + 0.006, "#7d5236", x, y, z, 0, ry, rz));
  };
  parcel(0.28, 0.2, 0.2, "#c79f6c", 0.02, 0.74, -0.86, 0.12);
  parcel(0.2, 0.14, 0.17, "#8fa9a6", -0.06, 0.74, -0.63, -0.25);
  parcel(0.15, 0.1, 0.13, "#d8cdb0", 0.07, 0.89, -0.85, 0.5);
  parcel(0.09, 0.2, 0.09, "#b56a4c", 0.12, 0.76, -0.62, 0.3, -0.1);
  for (let i = 0; i < 7; i++)
    g.push(box(0.15, 0.11, 0.006, i % 3 ? "#ece6d3" : "#c8d3cd", -0.08 + i * 0.004, 0.86 + (i % 2) * 0.012, -0.57 - i * 0.012, -0.18, 0, 0.05));

  // somebody's skis, in brown paper; no wrapping hides what they are
  const skis = (x: number, tilt: number) => {
    const h = 1.32;
    const lean = new THREE.Euler(0.1, 0, tilt);
    const body = new THREE.BoxGeometry(0.078, h, 0.03).translate(0, h / 2, 0);
    const tip = new THREE.BoxGeometry(0.066, 0.2, 0.026).rotateX(-0.6).translate(0, h + 0.075, -0.05);
    const q = new THREE.Quaternion().setFromEuler(lean);
    for (const [k, color] of [
      [body, "#b98f5e"],
      [tip, "#c79f6c"],
    ] as const)
      g.push(part(k.applyQuaternion(q), color, x, 0.46, -0.96));
    for (const y of [0.35, 0.75, 1.15])
      g.push(part(new THREE.BoxGeometry(0.086, 0.02, 0.038).translate(0, y, 0).applyQuaternion(q), "#efe7cf", x, 0.46, -0.96));
  };
  skis(-0.14, 0.2);
  skis(-0.11, 0.1);
  g.push(box(0.07, 0.1, 0.004, "#efe7cf", -0.36, 1.3, -0.82, 0.1, 0.3, 0.4));
  return mergeGeometries(g)!;
}

function satchelGeometry(): THREE.BufferGeometry {
  const hide = "#8a5a36",
    dark = "#6d4329";
  return mergeGeometries([
    box(0.09, 0.25, 0.32, hide, 0.265, -0.13, 0.02, 0, 0, 0.12),
    box(0.1, 0.15, 0.33, dark, 0.272, -0.07, 0.02, 0, 0, 0.12),
    box(0.012, 0.05, 0.03, "#d3b46a", 0.334, -0.14, 0.02, 0, 0, 0.12),
    box(0.012, 0.13, 0.2, "#ece6d3", 0.24, 0.02, 0.02, 0, 0, 0.12),
    bar([0.24, 0.0, -0.12], [0.02, 0.29, -0.152], 0.013, dark),
    bar([0.02, 0.29, -0.152], [-0.115, 0.49, -0.05], 0.013, dark),
    bar([0.24, 0.0, 0.15], [0.02, 0.29, 0.155], 0.013, dark),
    bar([0.02, 0.29, 0.155], [-0.115, 0.49, -0.05], 0.013, dark),
  ])!;
}

/** Thirty winters on the same round: bottle-green loden coat, felt boots, reading glasses, grey plait. */
export function carrierLook(from: Look): Look {
  const c = (hex: string) => new THREE.Color(hex);
  const jacket = c("#4c6a50"),
    hat = c("#d9cfb4");
  const tint = (k: THREE.Color) => k.r + k.g * 2 + k.b * 4;
  return {
    ...from,
    jacket,
    pants: c("#4b4642"),
    hat,
    glove: c("#9a4f34"),
    boot: c("#8d8676"),
    scarf: c("#d9cfb4"),
    skin: c("#dfb08c"),
    accent: c("#3d5641"),
    hair: c("#8f887c"),
    gear: c("#8a5a36"),
    hatType: 0,
    hatless: false,
    scale: 0.93,
    bulk: 1.12,
    limb: 1.02,
    stoop: 0.05,
    seed: 0.44,
    feat: FEAT.HAIR | FEAT.MITTEN | FEAT.PONYTAIL,
    cast: {
      ...AVERAGE_CAST,
      belly: 0.55,
      hem: 2.35,
      flare: 0.85,
      headWide: 0.07,
      headLong: -0.03,
      jaw: 0.25,
      nose: 0.35,
      lid: 0.35,
      brow: 0.05,
      age: 0.75,
      mouth: 0.12,
      ears: 0.1,
      glasses: 1,
      scarf: 0,
      cloth: CLOTH.shell,
      hat: HAT.headband,
      stance: STANCE.loose,
      jacketTint: tint(jacket),
      hatTint: tint(hat),
    },
  };
}

const smooth = (v: number, a: number, b: number) => THREE.MathUtils.smoothstep(v, a, b);

/** Waiting: a foot on the runner, weight on one elbow, an address held out where the glasses can catch it. */
function readingPose(p: Pose, time: number, look: Look): void {
  const s = look.scale;
  p.crouch = 0.07;
  p.torsoPitch = 0.3;
  p.torsoRoll = 0.15;
  p.torsoYaw = -0.16;
  p.pelvisYaw = 0.12;
  p.headPitch = 0.12 + 0.03 * Math.sin(time * 0.7);
  p.headYaw = -0.3;
  p.rootZ = 0.04;
  const hip = HIP_H - p.crouch;
  rideLegIK(p, -1, (-RUNNER_X * 1.0) / s, (RUNNER_Y + 0.085) / s - hip, -0.02 / s);
  rideLegIK(p, 1, 0.2 / s, 0.085 / s - hip, 0.26 / s);
  rideArmIK(p, -1, -0.17 / s, (HANDLE[1] + 0.05) / s - hip, (HANDLE[2] - 0.04) / s, look.bulk);
  rideArmIK(p, 1, 0.13 / s, (1.2 + 0.008 * Math.sin(time * 0.9)) / s - hip, -0.4 / s, look.bulk);
}

/** Under way: one long lazy kick, then a glide on the other leg. Fast downhill the free leg only steers. */
function kickingPose(p: Pose, time: number, look: Look, speed: number, steer: number): void {
  const s = look.scale;
  const coast = smooth(speed, 2.2, 4.5);
  const beat = (time * 0.62) % 1;
  const push = beat < 0.45 ? smooth(beat, 0, 0.45) : 1 - smooth(beat, 0.45, 0.95);
  const lift = beat > 0.45 ? Math.sin(((beat - 0.45) / 0.55) * Math.PI) : 0;
  const dip = beat < 0.45 ? Math.sin((beat / 0.45) * Math.PI) : 0;
  p.crouch = THREE.MathUtils.lerp(0.1 + dip * 0.07, 0.24, coast);
  p.torsoPitch = THREE.MathUtils.lerp(0.42 + dip * 0.16, 0.72, coast);
  p.torsoRoll = -steer * 0.22 * coast;
  p.headPitch = -p.torsoPitch * 0.72;
  p.headYaw = steer * 0.3;
  p.rootZ = 0.1 * coast;
  p.rootRoll = -steer * 0.16 * coast;
  const hip = HIP_H - p.crouch;
  rideLegIK(p, -1, -RUNNER_X / s, (RUNNER_Y + 0.085) / s - hip, 0.12 / s);
  const footZ = THREE.MathUtils.lerp(-0.25 + push * 1.0, 0.72, coast);
  const footY = THREE.MathUtils.lerp(0.09 + lift * 0.12, 0.16, coast);
  rideLegIK(p, 1, THREE.MathUtils.lerp(0.2, 0.34 + Math.abs(steer) * 0.1, coast) / s, footY / s - hip, footZ / s);
  for (const side of [-1, 1]) rideArmIK(p, side, (side * HANDLE[0]) / s, HANDLE[1] / s - hip, HANDLE[2] / s, look.bulk);
}

export class PostRound {
  readonly group = new THREE.Group();
  private sled: THREE.Mesh;
  private satchel: THREE.Mesh;
  private letter: THREE.Mesh;
  private frame = newBodyFrame();
  private arm = newArmFrame();
  private reading = false;

  constructor() {
    const mat = celMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.sled = new THREE.Mesh(sledGeometry(), mat);
    this.satchel = new THREE.Mesh(satchelGeometry(), mat);
    this.letter = new THREE.Mesh(
      mergeGeometries([
        box(0.17, 0.11, 0.004, "#efe9d6", 0, 0, 0),
        box(0.028, 0.032, 0.006, "#a8543c", 0.062, 0.03, 0),
        box(0.07, 0.006, 0.006, "#6b6a66", -0.02, 0.0, 0),
        box(0.055, 0.006, 0.006, "#6b6a66", -0.028, -0.018, 0),
      ])!,
      mat,
    );
    this.group.add(this.sled, this.satchel, this.letter);
    for (const m of [this.sled, this.satchel, this.letter]) {
      m.frustumCulled = false;
      m.userData.crowd = true;
    }
    this.satchel.matrixAutoUpdate = this.letter.matrixAutoUpdate = false;
  }

  pose(p: Pose, look: Look, speed: number, steer: number, time: number): void {
    const slope = p.footPitch;
    resetPose(p);
    p.footPitch = slope * 0;
    this.reading = speed < 0.3;
    if (this.reading) readingPose(p, time, look);
    else kickingPose(p, time, look, speed, steer);
  }

  place(p: Pose, look: Look, yaw: number, pitch: number, shown: boolean): void {
    this.group.visible = shown;
    if (!shown) return;
    this.sled.rotation.set(pitch, yaw, p.rootRoll, "YXZ");
    const f = this.frame;
    const m = placeFigure(f, 0, 0, 0, yaw, p, look);
    this.satchel.matrix.copy(f.torso);
    this.letter.visible = this.reading;
    placeArm(this.arm, f.torso, m.pose, false, look.bulk, m);
    this.letter.matrix.copy(this.arm.fore).multiply(HELD);
  }
}
const HELD = new THREE.Matrix4()
  .makeTranslation(0.0, -FARM - 0.1, -0.03)
  .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.5, 0.5, Math.PI + 0.25)));
