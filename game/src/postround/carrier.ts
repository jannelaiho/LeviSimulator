import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { CLOTH, HAT, recast, STANCE } from "../npc/body/cast";
import { type Pose, resetPose } from "../npc/rig";
import { FEAT, type Look } from "../npc/rigTypes";
import { FARM, HIP_H, newArmFrame, newBodyFrame, placeArm, placeFigure } from "../npc/skeleton";
import { rideArmIK, rideLegIK } from "../player/ridePose";
import { HANDLE, letterGeometry, RUNNER_X, RUNNER_Y, satchelGeometry, sledGeometry } from "./things";

/** Thirty winters on the same round: bottle-green loden coat, felt boots, reading glasses, grey plait. */
export function dressCarrier(look: Look): void {
  const c = (hex: string) => new THREE.Color(hex);
  Object.assign(look, {
    jacket: c("#4c6a50"),
    pants: c("#4b4642"),
    hat: c("#d9cfb4"),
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
  });
  look.cast = undefined;
  look.cast = recast(look, {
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
  }).cast;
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
  rideLegIK(p, -1, -RUNNER_X / s, (RUNNER_Y + 0.085) / s - hip, -0.02 / s);
  rideLegIK(p, 1, 0.2 / s, 0.085 / s - hip, 0.26 / s);
  rideArmIK(p, -1, -0.17 / s, (HANDLE[1] + 0.05) / s - hip, (HANDLE[2] - 0.04) / s, look.bulk);
  rideArmIK(p, 1, 0.13 / s, (1.2 + 0.008 * Math.sin(time * 0.9)) / s - hip, -0.4 / s, look.bulk);
}

/** Under way: one long lazy kick, then a glide on the other leg. Fast downhill the free leg only steers. */
function kickingPose(p: Pose, time: number, look: Look, speed: number): void {
  const s = look.scale;
  const coast = smooth(speed, 2.2, 4.5);
  const beat = (time * 0.62) % 1;
  const push = beat < 0.45 ? smooth(beat, 0, 0.45) : 1 - smooth(beat, 0.45, 0.95);
  const lift = beat > 0.45 ? Math.sin(((beat - 0.45) / 0.55) * Math.PI) : 0;
  const dip = beat < 0.45 ? Math.sin((beat / 0.45) * Math.PI) : 0;
  p.crouch = THREE.MathUtils.lerp(0.1 + dip * 0.07, 0.24, coast);
  p.torsoPitch = THREE.MathUtils.lerp(0.42 + dip * 0.16, 0.72, coast);
  p.headPitch = -p.torsoPitch * 0.72;
  p.rootZ = 0.1 * coast;
  const hip = HIP_H - p.crouch;
  rideLegIK(p, -1, -RUNNER_X / s, (RUNNER_Y + 0.085) / s - hip, 0.12 / s);
  const footZ = THREE.MathUtils.lerp(-0.25 + push * 1.0, 0.72, coast);
  const footY = THREE.MathUtils.lerp(0.09 + lift * 0.12, 0.16, coast);
  rideLegIK(p, 1, THREE.MathUtils.lerp(0.2, 0.34, coast) / s, footY / s - hip, footZ / s);
  p.fistL = p.fistR = 0.9;
  for (const side of [-1, 1]) rideArmIK(p, side, (side * HANDLE[0]) / s, HANDLE[1] / s - hip, HANDLE[2] / s, look.bulk);
}

const STANDS_MPS = 0.3;

export function carrierPose(p: Pose, look: Look, speed: number, time: number): void {
  resetPose(p);
  if (speed < STANDS_MPS) readingPose(p, time, look);
  else kickingPose(p, time, look, speed);
}

/** The letter in the right hand while waiting at a door. */
const HELD = new THREE.Matrix4()
  .makeTranslation(0, -FARM - 0.1, -0.03)
  .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.5, 0.5, Math.PI + 0.25)));

export interface Stand {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export class CarrierThings {
  readonly group = new THREE.Group();
  private readonly mat = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  private readonly sled = new THREE.Mesh(sledGeometry(), this.mat);
  private readonly satchel = new THREE.Mesh(satchelGeometry(), this.mat);
  private readonly letter = new THREE.Mesh(letterGeometry(), this.mat);
  private readonly frame = newBodyFrame();
  private readonly arm = newArmFrame();

  constructor() {
    this.group.name = "post-round";
    this.group.visible = false;
    this.group.add(this.sled, this.satchel, this.letter);
    this.sled.rotation.order = "YXZ";
    this.sled.castShadow = true;
    this.satchel.matrixAutoUpdate = this.letter.matrixAutoUpdate = false;
    this.letGo();
  }

  park(at: Stand, pitch: number): void {
    this.sled.position.set(at.x, at.y, at.z);
    this.sled.rotation.set(pitch, at.yaw, 0);
  }

  letGo(): void {
    this.satchel.visible = this.letter.visible = false;
  }

  carry(at: Stand, p: Pose, look: Look, speed: number): void {
    const f = this.frame;
    const m = placeFigure(f, at.x, at.y, at.z, at.yaw, p, look);
    this.hang(this.satchel, f.torso);
    this.letter.visible = speed < STANDS_MPS;
    if (!this.letter.visible) return;
    placeArm(this.arm, f.torso, m.pose, false, look.bulk, m);
    this.hang(this.letter, this.arm.fore);
    this.letter.matrix.multiply(HELD);
  }

  private hang(mesh: THREE.Mesh, on: THREE.Matrix4): void {
    mesh.visible = true;
    mesh.matrix.copy(on);
    mesh.matrixWorldNeedsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.sled, this.satchel, this.letter]) m.geometry.dispose();
    this.mat.dispose();
  }
}
