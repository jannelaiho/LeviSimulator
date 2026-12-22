import { localFightPose } from "../combat/localPose";
import { gunPose, throwPose, type GunId } from "../combat/weapons";
import * as THREE from "three";
import { artModel } from "../art/hooks";
import type { BrawlState, PlayerState, Stats } from "../sim";
import type { WorldFeatures } from "../types";
import { CharacterBatch, newPose, type HandPose, type Pose } from "../npc/rig";
import {
  buttPose,
  crashPose,
  drunkOverlay,
  BOARD_SKID_EDGE,
  BOARD_SKID_YAW,
  BOARD_STANCE_YAW,
  boardOnShoulder,
  boardPose,
  equipmentBoardYaw,
  equipmentPose,
  gaitAir,
  gaitReset,
  gaitTrack,
  jumpPose,
  idlePose,
  locoPose,
  locoWeight,
  newGait,
  seatedPose,
  skiPose,
  skisOnShoulder,
  type Gait,
} from "../npc/anim";
import { snowSoftness } from "../fx/snowDepth";
import { newXcAnim, xcPose, type XcAnim } from "../npc/xcAnim";
import { bareLook, playerLook } from "../npc/look";
import { playerShirt, shirtLook } from "../npc/shirt";
import { FallAnim, groundNormal, type FallInput } from "../npc/ragdoll";
import { downGetUp } from "../sim/fall";
import { jumpLevel } from "../sim/jumpCharge";
import { peePose } from "./emotes";
import { benchPose } from "./sit";
import { NUM_KEYS, ROOT_KEYS } from "./poseKeys";
import { kickSledPose, sledRidePose } from "./ridePose";
import { climbPoseLocal } from "./climbPose";
import { isHotTubSeat } from "../world/seats";
import type { GrabKind } from "../sim/tricks";

const FIN: FallInput = { vx: 0, vz: 0, air: 0, lieYaw: 0, back: null, getUp: -1, roll: false, skiFall: false, nx: 0, ny: 1, nz: 0 };
const _fq = new THREE.Quaternion();
const _fq2 = new THREE.Quaternion();
const _UP = new THREE.Vector3(0, 1, 0);

function chairProp(): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: "#c0392b" });
  const metal = new THREE.MeshLambertMaterial({ color: "#3a3d42" });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.55), mat);
  seat.position.set(0, -0.02, 0.0);
  const back = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.65, 0.08), mat);
  back.position.set(0, 0.33, 0.3);
  const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.5, 0.07), metal);
  hanger.position.set(0, 1.3, 0.3);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.05, 0.05), metal);
  bar.position.set(0, 0.45, -0.5);
  g.add(seat, back, hanger, bar);
  return g;
}
function gondolaProp(): THREE.Group {
  const g = new THREE.Group();
  const frame = new THREE.MeshLambertMaterial({ color: "#d0302a" });
  const glass = new THREE.MeshLambertMaterial({ color: "#9fc4e0", transparent: true, opacity: 0.25, depthWrite: false });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.12, 1.9), frame);
  floor.position.y = -0.9;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.15, 2.0), new THREE.MeshLambertMaterial({ color: "#eeeeee" }));
  roof.position.y = 1.05;
  const win = new THREE.Mesh(new THREE.BoxGeometry(1.88, 1.85, 1.88), glass);
  win.position.y = 0.08;
  const benchMat = new THREE.MeshLambertMaterial({ color: "#333" });
  const bench = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.45), benchMat);
  bench.position.set(0, -0.48, 0.1);
  const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.5, 0.1), benchMat);
  hanger.position.y = 1.85;
  g.add(floor, roof, win, bench, hanger);
  for (const [x, z] of [
    [-0.95, -0.95],
    [0.95, -0.95],
    [-0.95, 0.95],
    [0.95, 0.95],
  ]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.95, 0.08), frame);
    post.position.set(x, 0.08, z);
    g.add(post);
  }
  return g;
}

export class Avatar {
  readonly root = new THREE.Group();
  private batch = new CharacterBatch(1, "player");
  look = playerLook();
  private renderedHead = new THREE.Vector3();
  private target: Pose = newPose();
  pose: Pose = newPose();
  private bathing = false;
  private readonly styleDress = artModel("dressPlayer");
  private readonly stylePose = artModel("posePlayer");
  private readonly carries = artModel("playerCarries")?.();
  private lean = 0;
  private tuckAmt = 0;
  private grabAmt = 0;
  private drawYaw = 0;
  private prevMode = "";
  private equipmentT = 1;
  private equipmentOn = false;
  private prevButt = false;
  private fall: FallAnim | null = null;
  private fallKey = "";
  private fallT = 0;
  private prevDownT = 0;
  private lastYaw = 0;
  private airVy = 0;
  private wasGrounded = true;
  private absorbA = 0;
  private absorbT = 9;
  private gt: Gait = newGait();
  heightAt: ((x: number, z: number) => number) | null = null;
  gearOff = false;
  skisAway = false;
  board = false;
  private skid = 0;
  rollFor = 0.45;
  private chair = chairProp();
  private gondola = gondolaProp();
  private liftTypes = new Map<string, string>();
  fight: BrawlState | null = null;
  emote: ((t: Pose, mode: string, time: number) => number | null) | null = null;
  toss: ((t: Pose, mode: string) => number | null) | null = null;
  hands: ((t: Pose, mode: string, yaw: number, busy: boolean) => number | null) | null = null;
  hold = {
    cup: false,
    smoke: false,
    drag: 0,
    weapon: false,
    busk: 0,
    throwAt: -1,
    gun: null as GunId | null,
    aim: 0,
    aimPitch: 0,
    twist: 0,
    legYaw: 0,
    pitchAdj: 0,
  };

  constructor(features?: WorldFeatures) {
    this.root.name = "player";
    this.batch.glow.value = 0.12;
    this.root.add(this.batch.group, this.chair, this.gondola);
    this.chair.visible = this.gondola.visible = false;
    if (this.carries) {
      const { back, hand } = this.carries;
      back.matrixAutoUpdate = hand.matrixAutoUpdate = false;
      this.batch.follow = { torso: back.matrix, hand: hand.matrix };
      this.root.add(back, hand);
    }
    if (features) for (const l of features.lifts) this.liftTypes.set(l.id, l.type);
  }

  get gearColor(): THREE.Color {
    return this.look.gear;
  }

  get equipment(): { skis: 0 | 1 | 2 | 3; poles: boolean; board: boolean; boardCarry: boolean } {
    return { skis: this.pose.skis, poles: this.pose.poles, board: this.pose.board, boardCarry: this.pose.boardCarry };
  }

  get renderedYaw(): number {
    return this.drawYaw;
  }

  get renderedLook() {
    const look = playerShirt.on ? shirtLook(this.look) : this.look;
    return this.bathing ? bareLook(look) : look;
  }

  setNight(n: number): void {
    this.batch.glow.value = 0.1 + 0.25 * n;
  }

  rideKind: string | null = null;
  rideRole = 0;
  rideSteer = 0;
  rideSpeed = 0;
  xc: { tech: number; phase: number; sink: number; tired: number } | null = null;
  private xcAnim: XcAnim = newXcAnim();

  headAt(out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.renderedHead);
    return this.root.localToWorld(out);
  }

  update(p: PlayerState, st: Stats, dt: number, slopePitch: number, time: number): void {
    const mode = p.mode;
    this.styleDress?.(this.look);
    this.bathing = mode === "walk" && !!p.bench && isHotTubSeat(p.bench.key);
    this.root.visible = mode !== "inside";
    const trickQ = _fq2.copy(this.root.quaternion);
    this.root.rotation.set(0, 0, 0);
    const drunk = st.intox / 100;
    const k = 1 - Math.exp(-8 * dt);
    const targetLean = mode === "ski" ? p.steer * Math.min(1, p.speed / 12) * 0.6 : 0;
    this.lean += (targetLean - this.lean) * k;
    const skidding = this.board && mode === "ski" && p.plough && !p.butt && p.speed > 1;
    this.skid += ((skidding ? 1 : 0) - this.skid) * k;
    const skiCharge = mode === "ski" && p.jumpCharge ? 0.45 + 0.55 * jumpLevel(p.jumpCharge.t) : 0;
    this.tuckAmt += ((mode === "ski" && p.tuck ? 1 : skiCharge) - this.tuckAmt) * k;
    const liftType = mode === "lift" && p.liftId ? (this.liftTypes.get(p.liftId) ?? "chair_lift") : "";
    const soft = (m: string) => m === "walk" || m === "ski" || m === "crashed";
    const previousMode = this.prevMode;
    const snap = mode !== previousMode && !(soft(mode) && soft(previousMode));
    this.trackMotion(p, st, mode, previousMode, dt);
    const fallen = this.fallFrame(p, dt, trickQ);
    if (!fallen) this.lastYaw = p.yaw;

    const t = this.target;
    this.chair.visible = liftType === "chair_lift";
    this.gondola.visible = liftType === "gondola";
    if (mode !== "walk") gaitReset(this.gt);
    let rate = this.modePose(t, p, st, mode, liftType, drunk, fallen, slopePitch, dt, time);
    const h = this.hold;
    rate = this.holdPose(t, p, mode, time, rate);
    const fr = this.fight;
    if (fr && (mode === "walk" || mode === "ski") && !fallen) rate = this.fightPose(t, fr, time, rate);
    if (fallen && this.fall) {
      const skis = mode === "crashed" ? (this.gearOff || !st.hasSkis || !p.fallWearingSkis || this.board ? 0 : 3) : t.skis === 1 ? 3 : t.skis;
      this.fall.apply(t, p.yaw, 1, time);
      t.skis = skis;
      t.board = false;
      t.boardCarry = false;
      t.poles = false;
      rate = 16;
    }
    if (!fallen && (mode === "walk" || mode === "ski")) rate = this.landingAndWobble(t, p, mode, time, rate);
    if (!fallen) {
      const tr = this.toss?.(t, mode);
      if (tr != null) rate = tr;
    }
    const em = this.emote?.(t, mode, time);
    if (em != null) rate = em;
    const ht = t as HandPose;
    ht.held = 0;
    ht.heldTilt = 0;
    if (!fallen) {
      const hr = this.hands?.(t, mode, p.yaw, em != null || !!p.clm || !!p.pee || (p.climb ?? 0) > 0.05 || h.busk > 0 || h.throwAt >= 0);
      if (hr != null) rate = Math.max(rate, hr);
    }
    if (p.pee && mode === "walk" && !fallen) rate = peePose(t, p.pee.t);
    const equipmentActive = this.equipmentT < 1;
    if (equipmentActive && !fallen && !p.butt && st.hasSkis && (mode === "walk" || mode === "ski")) {
      equipmentPose(t, this.board, this.equipmentOn, this.equipmentT);
      this.equipmentT = Math.min(1, this.equipmentT + dt / 0.82);
    }

    const cur = this.pose;
    const tgt = t;
    const a = snap ? 1 : 1 - Math.exp(-rate * dt);
    for (const key of NUM_KEYS) cur[key] += (tgt[key] - cur[key]) * a;
    if (fallen) for (const key of ROOT_KEYS) cur[key] = tgt[key];
    this.pose.skis = t.skis;
    this.pose.poles = t.poles;
    this.pose.board = t.board;
    this.pose.boardCarry = t.boardCarry;
    this.pose.sled = t.sled;
    this.pose.cup = t.cup;
    this.pose.expr = t.expr;
    this.pose.xc = t.xc;
    const hp = this.pose as HandPose;
    hp.held = ht.held;
    hp.heldL = ht.heldL;
    hp.heldTilt = ht.heldTilt;

    if (!fallen) this.stylePose?.(this.pose, mode, p.speed);

    let yaw = p.yaw;
    if (this.board && !p.butt) {
      const boardRiding = mode === "ski" || (mode === "lift" && liftType && liftType !== "chair_lift" && liftType !== "gondola" && liftType !== "other");
      if (equipmentActive) yaw += equipmentBoardYaw(this.equipmentOn, this.equipmentT);
      else if (boardRiding) yaw += BOARD_STANCE_YAW + this.skid * BOARD_SKID_YAW;
    }
    this.drawYaw = yaw;
    this.chair.rotation.y = this.gondola.rotation.y = yaw;
    this.chair.position.set(0, 0.0, 0);
    this.gondola.position.set(0, 0.2, 0);
    this.batch.begin();
    this.batch.add(0, 0, 0, yaw, this.pose, this.renderedLook, 0, this.renderedHead);
    this.batch.end();
    if (this.carries) {
      const free = mode === "walk" && !fallen && !st.hasSkis && !p.bench && !p.clm && !p.pee && !this.bathing;
      this.carries.back.visible = free || (!!this.carries.back.userData.always && !fallen && !this.bathing);
      const m = this.carries.hand.matrix;
      const { 12: hx, 13: hy, 14: hz } = m.elements;
      m.makeRotationY(yaw).setPosition(hx, hy, hz);
      this.carries.hand.visible = free && em == null && !fr?.swing && !fr?.guard && !ht.held && !h.cup && !h.smoke && !h.weapon && !h.gun && !(p.climb ?? 0);
    }
  }

  private trackMotion(p: PlayerState, st: Stats, mode: string, previousMode: string, dt: number): void {
    const equipmentChange =
      st.hasSkis && ((mode === "ski" && !p.butt && previousMode === "walk") || (mode === "walk" && previousMode === "ski" && !this.prevButt));
    if (equipmentChange) {
      this.equipmentT = 0;
      this.equipmentOn = mode === "ski";
    }
    if (!st.hasSkis || (mode !== "walk" && mode !== "ski")) this.equipmentT = 1;
    this.prevMode = mode;
    // a grab held into a crash must not flash on again when the skier is back up
    if (mode !== "ski") this.grabAmt = 0;
    this.prevButt = !!p.butt;
    if (!p.grounded) this.airVy = Math.min(this.airVy, p.vy);
    else if (!this.wasGrounded && (mode === "walk" || mode === "ski")) {
      this.absorbA = Math.min(1.2, Math.max(0, -this.airVy - 1.5) / 7);
      this.absorbT = 0;
    }
    if (p.grounded) this.airVy = 0;
    this.wasGrounded = p.grounded;
    this.absorbT += dt;
  }

  private modePose(
    t: Pose,
    p: PlayerState,
    st: Stats,
    mode: string,
    liftType: string,
    drunk: number,
    fallen: boolean,
    slopePitch: number,
    dt: number,
    time: number,
  ): number {
    let rate = 14;
    if (mode === "walk") {
      rate = this.walkPose(t, p, st, dt, time, drunk);
    } else if (mode === "ski" && p.butt) {
      buttPose(t, p.speed, p.steer, time);
      rate = 12;
    } else if (mode === "ski" && this.xc && st.xcSkis) {
      const x = this.xc;
      xcPose(
        t,
        this.xcAnim,
        { tech: x.tech, phase: x.phase, lean: this.lean * 0.6, slopePitch, speed: p.speed, time, seed: 0.3, sink: x.sink, tired: x.tired },
        dt,
      );
      if (p.wobble) {
        t.armOutL += 0.6 * Math.min(1, p.wobble);
        t.armOutR += 0.6 * Math.min(1, p.wobble);
      }
      drunkOverlay(t, Math.max(0, drunk - 0.3), time, 0.2);
      rate = 40;
    } else if (mode === "ski") {
      if (this.board) boardPose(t, this.lean + (BOARD_SKID_EDGE - this.lean) * this.skid, slopePitch, time, 0.3, this.tuckAmt, p.speed);
      else skiPose(t, -this.lean, this.tuckAmt, p.plough ? 1 : 0, slopePitch, time, 0.3);
      if (!this.board && p.pole !== undefined && p.grounded) poleStroke(t, p.pole);
      if (!p.grounded) airPose(t, p.airTime, time);
      this.grabAmt += ((p.trick?.grabbing && !p.grounded ? 1 : 0) - this.grabAmt) * (1 - Math.exp(-14 * dt));
      if (this.grabAmt > 0.01) grabPose(t, this.grabAmt, p.trick?.grabKind ?? "mute");
      drunkOverlay(t, Math.max(0, drunk - 0.3), time, 0.2);
      rate = 12;
    } else if (mode === "crashed") {
      if (fallen) rate = 16;
      else crashPose(t, 0, time, 0.15);
      const worn = st.hasSkis && !!p.fallWearingSkis;
      t.skis = this.gearOff || !worn || this.board ? 0 : 3;
      t.board = !this.gearOff && worn && this.board;
      t.boardCarry = false;
      t.poles = false;
    } else if (mode === "lift") {
      this.liftPose(t, st, liftType, slopePitch, time);
      rate = 10;
    } else if (mode === "drive" && this.rideRole === 1 && this.rideKind !== "snowmobile") {
      seatedPose(t, time, 0.9, false);
      t.crouch = 0.5;
      rate = 10;
    } else if (mode === "drive" && this.rideRole === 0 && (this.rideKind === "car" || this.rideKind === "taxi" || this.rideKind === "pickup")) {
      seatedPose(t, time, 0.9, false);
      t.crouch = 0.5;
      t.shL = t.shR = 0.45;
      t.elbowL = t.elbowR = 1.7;
      rate = 10;
    } else if (mode === "drive" && this.rideKind === "kicksled") {
      kickSledPose(t, this.rideSpeed || p.speed, time);
      rate = 10;
    } else if (mode === "drive") {
      sledRidePose(t, { role: this.rideRole, scale: this.look.scale, bulk: this.look.bulk, speed: this.rideSpeed, steer: this.rideSteer, time });
      rate = 14;
    } else {
      idlePose(t, time, 5, 0);
    }
    if (mode === "walk" && p.bench) {
      benchPose(t, time, 0.3, p.bench.h, this.look.scale);
      rate = 9;
    }
    if (mode === "walk" && p.clm) rate = climbPoseLocal(t, p.clm, p.y, time, drunk);

    return rate;
  }

  private walkPose(t: Pose, p: PlayerState, st: Stats, dt: number, time: number, drunk: number): number {
    let rate = 14;
    this.gait(p, dt);
    locoPose(t, this.gt, time, drunk > 0.4 ? 3 : st.warmth < 30 ? 2 : 5, 1.3);
    const charge = p.jumpCharge && p.grounded ? 0.4 + 0.6 * jumpLevel(p.jumpCharge.t) : 0;
    gaitAir(this.gt, p.grounded, p.vy, dt, p.jumpWind ? 1 : charge);
    jumpPose(t, this.gt);
    rate = 22 + 400 * locoWeight(this.gt.speed) ** 4;
    if (st.hasSkis && !this.skisAway) {
      if (this.board) boardOnShoulder(t);
      else skisOnShoulder(t);
    }
    drunkOverlay(t, Math.max(0, drunk - 0.2) * 1.3, time, 0.7);
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    const rx = Math.cos(p.yaw),
      rz = -Math.sin(p.yaw);
    const sf = p.stumbleX * fx + p.stumbleZ * fz;
    const sr = p.stumbleX * rx + p.stumbleZ * rz;
    t.rootPitch += -sf * 0.06;
    t.rootRoll += -sr * 0.06;
    const flail = Math.min(1, Math.hypot(p.stumbleX, p.stumbleZ) / 3);
    t.armOutL += flail * 0.8;
    t.armOutR += flail * 0.8;
    t.shL += flail * 0.45;
    t.shR += flail * 0.35;
    if (p.climb) bankClimb(t, p.climb, time);
    if (p.trip)
      tripStep(
        t,
        p,
        Math.min(1, p.trip.t / p.trip.dur),
        Math.cos(p.trip.ang) * fx + Math.sin(p.trip.ang) * fz,
        Math.cos(p.trip.ang) * rx + Math.sin(p.trip.ang) * rz,
      );
    return rate;
  }

  private liftPose(t: Pose, st: Stats, liftType: string, slopePitch: number, time: number): void {
    if (liftType === "chair_lift" || liftType === "gondola" || liftType === "other" || liftType === "") {
      seatedPose(t, time, 0.9, st.hasSkis && !this.board);
      if (st.hasSkis && this.board && !this.gearOff && liftType !== "gondola") t.board = true;
      t.crouch = 0.85;
      if (liftType === "gondola") {
        t.crouch = 1.15;
        t.skis = 0;
        t.poles = false;
      }
    } else {
      if (this.board && st.hasSkis) boardPose(t, 0, slopePitch, time, 0.5);
      else skiPose(t, 0, 0, 0, slopePitch, time, 0.5);
      if (!st.hasSkis || this.gearOff) {
        t.skis = 0;
        t.poles = false;
        t.board = false;
      }
      t.rootPitch = 0.12;
      t.shR = 2.6;
      t.elbowR = 0.5;
      t.torsoPitch = 0.1;
    }
  }

  private holdPose(t: Pose, p: PlayerState, mode: string, time: number, rateIn: number): number {
    let rate = rateIn;
    const h = this.hold;
    if ((h.cup || h.smoke) && (mode === "walk" || mode === "ski" || mode === "lift")) {
      if (h.cup) {
        t.cup = true;
        t.shR = 0.35;
        t.elbowR = 1.5;
        t.armOutR = 0.22;
        if (mode === "ski") t.poleR = 2.9;
      }
      if (h.smoke) {
        t.shL = 0.25 + h.drag * 0.75;
        t.elbowL = 1.6 + h.drag * 0.95;
        t.armOutL = 0.18 - h.drag * 0.12;
        if (!h.cup) t.headPitch -= h.drag * 0.1;
      }
    }
    if (h.weapon && !h.cup && (mode === "walk" || mode === "ski")) {
      t.shR = 0.45;
      t.elbowR = 1.15;
      t.armOutR = 0.25;
      if (mode === "ski") t.poleR = 2.9;
    }
    if (h.gun && h.weapon && !h.cup && (mode === "walk" || mode === "ski")) {
      gunPose(t, h.gun, h.aim, h.aimPitch + h.pitchAdj);
      t.pelvisYaw += h.legYaw;
      t.torsoYaw += h.twist - h.legYaw;
    }
    if (h.throwAt >= 0 && (mode === "walk" || mode === "ski")) {
      throwPose(t, h.throwAt);
      rate = 24;
    }
    if (h.busk > 0 && mode === "walk") {
      t.shL = t.shR = 1.0 + 0.25 * Math.sin(time * 3);
      t.armOutL = t.armOutR = 0.7;
      t.elbowL = t.elbowR = 0.5;
      t.headPitch -= 0.25;
      t.expr = 1;
      t.rootRoll += Math.sin(time * 2.2) * 0.06;
    }
    return rate;
  }

  private landingAndWobble(t: Pose, p: PlayerState, mode: string, time: number, rateIn: number): number {
    let rate = rateIn;
    if (mode === "ski" && this.absorbA > 0.02 && this.absorbT < 1) {
      const c = this.absorbA * Math.min(1, this.absorbT / 0.07) * Math.exp(-Math.max(0, this.absorbT - 0.07) * 5);
      t.crouch += 0.16 * c;
      t.kneeL += 0.55 * c;
      t.kneeR += 0.55 * c;
      t.hipL += 0.35 * c;
      t.hipR += 0.35 * c;
      t.torsoPitch += 0.3 * c;
      t.shL += 0.35 * c;
      t.shR += 0.35 * c;
      rate = Math.max(rate, 26);
    }
    const wb = Math.min(1, p.wobble ?? 0);
    if (wb > 0 && p.grounded) {
      t.armOutL += 0.9 * wb;
      t.armOutR += 0.9 * wb;
      t.shL += (0.5 + Math.sin(time * 7.5) * 0.6) * wb;
      t.shR += (0.5 + Math.sin(time * 7.5 + Math.PI) * 0.6) * wb;
      t.torsoRoll += Math.sin(time * 5.2) * 0.18 * wb;
      t.rootRoll += Math.sin(time * 4.1 + 1) * 0.05 * wb;
      t.torsoPitch -= 0.1 * wb;
      rate = Math.max(rate, 18);
    }
    return rate;
  }
  private fallFrame(p: PlayerState, dt: number, trickQ: THREE.Quaternion): boolean {
    const b = this.fight;
    const crashed = p.mode === "crashed";
    const down = !crashed && (p.mode === "walk" || p.mode === "ski") && !!b && b.downT > 0;
    if (!crashed && !down) {
      this.fall = null;
      this.fallKey = "";
      this.prevDownT = 0;
      return false;
    }
    const f = p.fall ?? null;
    const key = crashed ? "c" : "d";
    const again = (crashed && !!f && f.t < this.fallT - 1e-3) || (down && b!.downT > this.prevDownT + 0.05);
    if (!this.fall || key !== this.fallKey || again) {
      if (!this.fall) {
        const tricked = Math.abs(trickQ.w) < 0.9999;
        const from = tricked ? _fq.copy(trickQ).multiply(_fq2.setFromAxisAngle(_UP, this.lastYaw)) : null;
        this.fall = new FallAnim(this.lastYaw, Math.random(), from);
      }
      this.fall.kick(Math.min(4, Math.hypot(p.vx, p.vz) * 0.6 + 0.8));
    }
    this.fallKey = key;
    this.fallT = f?.t ?? 0;
    this.prevDownT = b?.downT ?? 0;
    FIN.vx = p.vx;
    FIN.vz = p.vz;
    FIN.air = crashed && !p.grounded && this.heightAt ? Math.max(0, p.y - this.heightAt(p.x, p.z)) : 0;
    FIN.lieYaw = p.yaw;
    if (crashed) {
      FIN.back = f ? f.back : null;
      FIN.hands = false;
      FIN.skiFall = !!p.fallWearingSkis && !this.board;
      FIN.roll = f?.roll ?? false;
      FIN.getUp = f ? (f.phase === 2 ? f.pt / Math.max(0.1, f.up) : -1) : p.crashT < 0.9 ? 1 - p.crashT / 0.9 : -1;
    } else {
      const up = downGetUp(b!.downTotal);
      FIN.back = b!.downBack ?? true;
      FIN.hands = !!b!.downHands;
      FIN.skiFall = false;
      FIN.roll = false;
      FIN.getUp = b!.downT < up ? 1 - b!.downT / up : -1;
    }
    const pos = this.root.position;
    if (this.heightAt) groundNormal(this.heightAt, pos.x, pos.z, FIN as { nx: number; ny: number; nz: number });
    else {
      FIN.nx = FIN.nz = 0;
      FIN.ny = 1;
    }
    this.fall.update(dt, FIN);
    return true;
  }

  private gait(p: PlayerState, dt: number): void {
    if (dt <= 0) return;
    // 120 / 144 Hz display the sim steps 0 or 1 times per frame, which made the stride phase stutter and feet slide
    const soft = Math.max(0, (snowSoftness(p.x, p.z) - 0.45) / 0.5, p.wade ?? 0);
    gaitTrack(this.gt, this.root.position.x, this.root.position.z, p.yaw, dt, soft, Number.isFinite(p.speed) ? p.speed + 0.5 : 0);
  }

  private fightPose(t: Pose, b: BrawlState, time: number, rate: number): number {
    if (b.downT > 0) return rate;
    return localFightPose(t, b, time) ?? rate;
  }
}

export function poleStroke(t: Pose, phase: number): void {
  const c = Math.cos(phase * Math.PI * 2);
  const push = Math.max(0, Math.sin(phase * Math.PI * 2));
  t.shL = t.shR = 0.35 + 0.95 * c;
  t.elbowL = t.elbowR = 0.35 + 0.35 * (1 - push);
  t.poleL = t.poleR = -1.2 - 0.5 * push;
  t.torsoPitch += 0.4 * push;
  t.crouch += 0.05 * push;
}

export function airPose(t: Pose, airTime: number, time: number): void {
  const f = Math.min(1, airTime * 3);
  t.shL += 0.35 * f;
  t.shR += 0.35 * f;
  t.armOutL += 0.3 * f;
  t.armOutR += 0.3 * f;
  t.hipL += 0.25 * f;
  t.hipR += 0.25 * f;
  t.kneeL += 0.35 * f;
  t.kneeR += 0.35 * f;
  t.crouch += 0.06 * f;
  const big = Math.min(1, Math.max(0, airTime - 1.1) * 1.5);
  if (big > 0) {
    t.shL += Math.sin(time * 4.2) * 0.45 * big;
    t.shR += Math.sin(time * 4.2 + Math.PI) * 0.45 * big;
    t.armOutL += 0.35 * big;
    t.armOutR += 0.35 * big;
  }
}

export function grabPose(t: Pose, g: number, kind: GrabKind): void {
  t.hipL += 0.9 * g;
  t.hipR += 0.9 * g;
  t.kneeL += 1.1 * g;
  t.kneeR += 1.1 * g;
  t.crouch += 0.1 * g;
  t.torsoPitch += 0.45 * g;
  t.headPitch -= 0.2 * g;
  if (kind === "mute") reachArm(t, g, true, 0.95, 0.35, 0.15);
  else if (kind === "japan") {
    reachArm(t, g, false, 1.05, -0.1, 0.25);
    t.torsoRoll += 0.25 * g;
    t.legOutL += 0.15 * g;
  } else if (kind === "safety") reachArm(t, g, false, 0.25, 0.45, 0.05);
  else {
    reachArm(t, g, true, 0.85, 0.3, 0.1);
    reachArm(t, g, false, 0.85, 0.3, 0.1);
  }
}

function reachArm(t: Pose, g: number, left: boolean, sh: number, out: number, elbow: number): void {
  if (left) {
    t.shL += (sh - t.shL) * g;
    t.armOutL += (out - t.armOutL) * g;
    t.elbowL += (elbow - t.elbowL) * g;
  } else {
    t.shR += (sh - t.shR) * g;
    t.armOutR += (out - t.armOutR) * g;
    t.elbowR += (elbow - t.elbowR) * g;
  }
}

export function tripStep(t: Pose, _p: PlayerState, u: number, sf: number, sr: number): void {
  const k = Math.sin(Math.min(1, u) * Math.PI);
  const lean = 0.3 * k;
  t.rootPitch -= sf * lean;
  t.rootRoll -= sr * lean;
  t.torsoPitch += 0.2 * k * Math.max(0, sf);
  const right = sr > 0.2 || (Math.abs(sr) <= 0.2 && u < 0.5);
  const step = 0.75 * k * Math.max(0.3, Math.abs(sf));
  if (right) {
    t.hipR += step * Math.sign(sf || 1);
    t.kneeR += 0.5 * k;
    t.legOutR += Math.max(0, sr) * 0.4 * k;
    t.kneeL += 0.25 * k;
  } else {
    t.hipL += step * Math.sign(sf || 1);
    t.kneeL += 0.5 * k;
    t.legOutL += Math.max(0, -sr) * 0.4 * k;
    t.kneeR += 0.25 * k;
  }
  t.shL += 0.9 * k;
  t.shR += 0.8 * k;
  t.armOutL += 0.6 * k;
  t.armOutR += 0.6 * k;
  t.elbowL += 0.3 * k;
  t.elbowR += 0.3 * k;
  t.headPitch -= 0.2 * k;
}

export function bankClimb(t: Pose, k: number, time: number): void {
  const c = Math.min(1, k);
  const ph = Math.sin(time * 7);
  t.torsoPitch += 0.55 * c;
  t.headPitch -= 0.25 * c;
  t.crouch = Math.max(t.crouch, 0.18 * c);
  t.hipL += (0.7 + 0.5 * Math.max(0, ph)) * c;
  t.hipR += (0.7 + 0.5 * Math.max(0, -ph)) * c;
  t.kneeL += (0.8 + 0.6 * Math.max(0, ph)) * c;
  t.kneeR += (0.8 + 0.6 * Math.max(0, -ph)) * c;
  t.shL += (0.9 + 0.3 * Math.max(0, -ph)) * c;
  t.shR += (0.9 + 0.3 * Math.max(0, ph)) * c;
  t.elbowL += 0.3 * c;
  t.elbowR += 0.3 * c;
  t.armOutL += 0.2 * c;
  t.armOutR += 0.2 * c;
}
