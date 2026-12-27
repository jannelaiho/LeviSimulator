import { Layered } from "../features/place";
import { holdLoad, holdTool, loadPose } from "./loadPose";
import type { Load } from "../npc/loads";
import { localFightPose } from "../combat/localPose";
import { gunNeedsBothArms, gunPose, throwPose, type GunId } from "../combat/weapons";
import * as THREE from "three";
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
  boardNotOnYet,
  boardUnderArm,
  bootsOnly,
  boardPose,
  equipmentBoardYaw,
  equipmentPose,
  freeHandBusy,
  holdBoard,
  gaitAir,
  gaitReset,
  gaitTrack,
  jumpPose,
  onSnowGear,
  idlePose,
  locoPose,
  locoWeight,
  newGait,
  seatedPose,
  skiPose,
  skisOnShoulder,
  swapFooting,
  type Gait,
} from "../npc/anim";
import type { FlightAt } from "../npc/body/steps";
import { wadeAt } from "../fx/snowDepth";
import { newXcAnim, xcPose, type XcAnim } from "../npc/xcAnim";
import { riseAcross, riseAhead } from "../npc/skiFeet";
import { SkiSlope } from "../npc/skiSlope";
import { bareLook, playerLook } from "../npc/look";
import { playerShirt, shirtLook } from "../npc/shirt";
import { FallAnim, groundNormal, type FallInput } from "../npc/ragdoll";
import { downGetUp } from "../sim/fall";
import { jumpLevel } from "../sim/jumpCharge";
import { buskPose, peePose } from "./emotes";
import { benchPose, cabinRidePose } from "./sit";
import { ROOT_KEYS } from "./poseKeys";
import { ArmTracks, easeBody } from "../npc/mixPose";
import { ridePose, towPose } from "./ridePose";
import type { VehicleKind } from "../sim/driveTypes";
import { climbPoseLocal } from "./climbPose";
import type { Settle } from "./settle";
import type { ClimbIn } from "./climbIn";
import { heldTow, seatedCabin, seatedChair, towKind } from "../world/liftShapes";
import { isHotTubSeat } from "../world/seats";
import type { GrabKind } from "../sim/tricks";

const FIN: FallInput = { vx: 0, vz: 0, air: 0, lieYaw: 0, back: null, getUp: -1, roll: false, skiFall: false, nx: 0, ny: 1, nz: 0 };
const _fq = new THREE.Quaternion();
const _fq2 = new THREE.Quaternion();
const _UP = new THREE.Vector3(0, 1, 0);

type EmotePose = (t: Pose, mode: string, time: number) => number | null;
type TossPose = (t: Pose, mode: string) => number | null;

export class Avatar {
  readonly root = new THREE.Group();
  private batch = new CharacterBatch(1, "player");
  look = playerLook();
  private renderedHead = new THREE.Vector3();
  private target: Pose = newPose();
  pose: Pose = newPose();
  private readonly armTracks = new ArmTracks();
  private bathing = false;
  private lean = 0;
  private tuckAmt = 0;
  private grabAmt = 0;
  private drawYaw = 0;
  turnLag = 0;
  private prevMode = "";
  private equipmentT = 1;
  private equipmentOn = false;
  private prevButt = false;
  private fall: FallAnim | null = null;
  private fallKey = "";
  private fallT = 0;
  private prevDownT = 0;
  private loadCode = 0;
  /** A blow, a guard, a gun or a throw has the arms this frame: no pose of work may cover that. */
  armsUsed = false;
  acting = false;
  private lastYaw = 0;
  private airVy = 0;
  private wasGrounded = true;
  private absorbA = 0;
  private absorbT = 9;
  private gt: Gait = newGait();
  heightAt: ((x: number, z: number) => number) | null = null;
  set flightAt(at: FlightAt | null) {
    this.batch.flightAt = at;
  }
  gearOff = false;
  skisAway = false;
  board = false;
  private skid = 0;
  /** the rise of the snow to the right, radians */
  across = 0;
  /** what the skis are laid on, which in a jump is not the snow below */
  readonly slope = new SkiSlope();
  paused = false;
  rollFor = 0.45;
  private chair = seatedChair();
  private tows = { tbar: heldTow("tbar"), platter: heldTow("platter") };
  private gondola = seatedCabin();
  private liftTypes = new Map<string, string>();
  /** to the right: a chair shared with friends is not centred on me */
  chairSide = 0;
  fight: BrawlState | null = null;
  private readonly emoteLayers = new Layered<EmotePose>((under) => (t, mode, time) => under()?.(t, mode, time) ?? null);
  get emote(): EmotePose | null {
    return this.emoteLayers.get();
  }
  set emote(fn: EmotePose | null) {
    this.emoteLayers.set(fn);
  }
  private readonly tossLayers = new Layered<TossPose>((under) => (t, mode) => under()?.(t, mode) ?? null);
  get toss(): TossPose | null {
    return this.tossLayers.get();
  }
  set toss(fn: TossPose | null) {
    this.tossLayers.set(fn);
  }
  hands: ((t: Pose, mode: string, yaw: number, busy: boolean) => number | null) | null = null;
  reachingForWeapon: () => boolean = () => false;
  weaponCarried: () => number = () => 1;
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
    load: null as Load | null,
    /** a TOOL in the hand while an activity poses the body */
    tool: 0,
  };

  constructor(features?: WorldFeatures) {
    this.root.name = "player";
    this.batch.glow.value = 0.12;
    this.root.add(this.batch.group, this.chair, this.gondola, this.tows.tbar, this.tows.platter);
    this.chair.visible = this.gondola.visible = this.tows.tbar.visible = this.tows.platter.visible = false;
    if (features) for (const l of features.lifts) this.liftTypes.set(l.id, l.type);
  }

  /** Draws the player without a head, for a camera at the player's own eyes. */
  set headless(on: boolean) {
    this.batch.headless = on;
  }

  get headless(): boolean {
    return this.batch.headless;
  }

  eyesAt(out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.batch.eye);
    return this.root.localToWorld(out);
  }

  get gearColor(): THREE.Color {
    return this.look.gear;
  }

  get equipment(): { skis: 0 | 1 | 2 | 3; poles: boolean; board: boolean; boardCarry: boolean } {
    return { skis: this.pose.skis, poles: this.pose.poles, board: this.pose.board, boardCarry: this.pose.boardCarry };
  }

  /** True until the skis or the board have left the feet, a moment after walking has begun. */
  get onSnowGear(): boolean {
    return onSnowGear(this.pose);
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

  rideKind: VehicleKind | null = null;
  rideSeat = 0;
  rideSteer = 0;
  rideSpeed = 0;
  xc: { tech: number; phase: number; sink: number; tired: number } | null = null;
  private xcAnim: XcAnim = newXcAnim();
  climbing: ClimbIn | null = null;
  private readonly satPose = newPose();
  private satKind: VehicleKind = "car";

  headAt(out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.renderedHead);
    return this.root.localToWorld(out);
  }

  settle: Settle | null = null;
  private readonly sat = newPose();
  private benchH = 0.45;

  update(p: PlayerState, st: Stats, dt: number, slopePitch: number, time: number): void {
    const mode = p.mode;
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
    if (mode === "ski" && !p.grounded && this.heightAt) this.slope.inAir(this.heightAt, p, this.paused ? 0 : dt);
    else this.slope.onSnow(slopePitch, this.across);

    const t = this.target;
    this.chair.visible = liftType === "chair_lift";
    this.gondola.visible = liftType === "gondola";
    const tow = towKind(liftType);
    this.tows.tbar.visible = tow === "tbar";
    this.tows.platter.visible = tow === "platter";
    if (mode !== "walk") gaitReset(this.gt);
    let rate = this.modePose(t, p, st, mode, liftType, drunk, fallen, this.slope.ahead, dt, time);
    if (this.board && this.equipmentOn && this.equipmentT < 1 && st.hasSkis && mode === "ski" && !p.butt) boardNotOnYet(t, this.equipmentT);
    this.loadCode = 0;
    const h = this.hold;
    rate = this.holdPose(t, p, mode, time, rate);
    const fr = this.fight;
    this.armsUsed = fallen || !!h.gun || h.throwAt >= 0;
    if (fr && (mode === "walk" || mode === "ski") && !fallen) {
      const fought = localFightPose(t, fr, time);
      if (fought != null) {
        rate = fought;
        this.armsUsed = true;
        t.boardCarry = false;
      }
    }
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
      if (tr != null) {
        rate = tr;
        this.armsUsed = true;
      }
    }
    h.tool = 0;
    const ht = t as HandPose;
    ht.steady = 0;
    const em = this.emote?.(t, mode, time);
    if (em != null) rate = em;
    this.acting = em != null || h.busk > 0 || !!p.pee;
    ht.held = 0;
    ht.heldTilt = 0;
    let handAt = 0;
    if (!fallen) {
      const hr = this.hands?.(t, mode, p.yaw, em != null || !!p.clm || !!p.pee || (p.climb ?? 0) > 0.05 || h.busk > 0 || h.throwAt >= 0);
      if (hr != null) {
        rate = Math.max(rate, hr);
        freeHandBusy(t);
        handAt = ht.heldL ? -1 : 1;
      }
    }
    if (em != null || h.busk > 0 || h.smoke || h.tool || p.pee || this.armsUsed) freeHandBusy(t);
    if (p.pee && mode === "walk" && !fallen) rate = peePose(t, p.pee.t);
    const loaded = this.loadCode !== 0 && em == null && !this.armsUsed && !p.pee;
    if (loaded) holdLoad(t, this.loadCode);
    if (h.tool && !ht.held && !this.armsUsed && !p.pee) holdTool(t, h.tool);
    if (mode === "drive") this.satKind = this.rideKind ?? "car";
    if (this.climbing?.moving && !fallen) {
      if (mode === "drive") idlePose(t, time, 5, 0);
      ridePose(this.satPose, this.satKind, this.climbing.seat, time, 0.9, this.look.scale, this.look.bulk, this.rideSpeed, this.rideSteer);
      this.climbing.pose(t, this.satPose, this.look.scale);
      t.boardCarry = false;
      rate = 40;
    }
    if ((em != null && !t.boardLeft) || h.busk > 0 || p.pee) t.boardCarry = false;
    holdBoard(t, h.cup || h.weapon || h.throwAt >= 0 || handAt > 0, h.smoke || loaded || handAt < 0);
    const equipmentActive = this.equipmentT < 1;
    if (equipmentActive && !fallen && !p.butt && st.hasSkis && (mode === "walk" || mode === "ski")) {
      const { x, z } = this.root.position;
      const { slope, heightAt } = this;
      if (mode === "walk" && heightAt) slope.onSnow(riseAhead(heightAt, x, z, p.yaw), riseAcross(heightAt, x, z, p.yaw));
      equipmentPose(t, this.board, this.equipmentOn, this.equipmentT, slope.ahead, slope.across, !this.equipmentOn && !!st.xcSkis);
      this.equipmentT = Math.min(1, this.equipmentT + dt / 0.82);
    }

    const cur = this.pose;
    const tgt = t;
    const a = snap && !this.climbing?.moving ? 1 : 1 - Math.exp(-rate * dt);
    easeBody(cur, tgt, a, this.armTracks);
    if (fallen) for (const key of ROOT_KEYS) cur[key] = tgt[key];
    swapFooting(cur, tgt);
    this.pose.skis = t.skis;
    this.pose.poles = t.poles;
    this.pose.board = t.board;
    this.pose.boardCarry = t.boardCarry;
    this.pose.boardLeft = t.boardLeft;
    this.pose.aloft = t.aloft;
    this.pose.sled = t.sled;
    this.pose.cup = t.cup;
    this.pose.shovel = t.shovel;
    this.pose.expr = t.expr;
    this.pose.xc = t.xc;
    const hp = this.pose as HandPose;
    hp.held = ht.held;
    hp.heldL = ht.heldL;
    hp.heldTilt = ht.heldTilt;

    let yaw = p.yaw + this.turnLag;
    if (this.board && !p.butt) {
      const boardRiding = mode === "ski" || (mode === "lift" && liftType && liftType !== "chair_lift" && liftType !== "gondola" && liftType !== "other");
      if (equipmentActive) yaw += equipmentBoardYaw(this.equipmentOn, this.equipmentT);
      else if (boardRiding) yaw += BOARD_STANCE_YAW + this.skid * BOARD_SKID_YAW;
    }
    this.drawYaw = yaw;
    this.chair.rotation.y = this.gondola.rotation.y = yaw;
    this.tows.tbar.rotation.y = this.tows.platter.rotation.y = p.yaw;
    this.chair.position.set(Math.cos(yaw) * this.chairSide, 0, -Math.sin(yaw) * this.chairSide);
    this.gondola.position.copy(this.chair.position);
    this.batch.groundAt = mode === "drive" || this.climbing?.moving ? null : (this.heightAt ?? null);
    this.batch.origin.copy(this.root.position);
    if (this.headless) this.pose.headYaw = 0;
    this.batch.begin();
    this.batch.add(0, 0, 0, yaw, this.pose, this.renderedLook, 0, this.renderedHead);
    this.batch.end();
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
        {
          tech: x.tech,
          phase: x.phase,
          lean: -this.lean * 0.6,
          slopePitch,
          across: this.slope.across,
          speed: p.speed,
          time,
          seed: 0.3,
          sink: x.sink,
          tired: x.tired,
        },
        dt,
      );
      if (p.wobble) {
        t.armOutL += 0.6 * Math.min(1, p.wobble);
        t.armOutR += 0.6 * Math.min(1, p.wobble);
      }
      drunkOverlay(t, Math.max(0, drunk - 0.3), time, 0.2);
      rate = 40;
    } else if (mode === "ski") {
      if (this.board)
        boardPose(
          t,
          this.lean + (BOARD_SKID_EDGE - this.lean) * this.skid,
          slopePitch,
          time,
          0.3,
          this.tuckAmt,
          p.speed,
          this.slope.across,
          this.skid * BOARD_SKID_YAW,
        );
      else skiPose(t, -this.lean, this.tuckAmt, p.plough ? 1 : 0, slopePitch, time, 0.3, p.speed, this.slope.across);
      if (!this.board && p.pole !== undefined && p.grounded) poleStroke(t, p.pole);
      if (!p.grounded) airPose(t, p.airTime, time, p.vy);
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
    } else if (mode === "drive") {
      const kind = this.rideKind ?? "car";
      ridePose(t, kind, this.rideSeat, time, 0.9, this.look.scale, this.look.bulk, this.rideSpeed || (kind === "kicksled" ? p.speed : 0), this.rideSteer);
      rate = kind === "snowmobile" ? 14 : 10;
    } else {
      idlePose(t, time, 5, 0);
    }
    if (mode === "walk" && p.bench) this.benchH = p.bench.h;
    if (mode === "walk" && this.settle) {
      benchPose(this.sat, time, 0.3, this.benchH, this.look.scale);
      this.settle.pose(t, this.sat);
      rate = 30;
    } else if (mode === "walk" && p.bench) {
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
      if (this.board) boardUnderArm(t);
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
      if (liftType === "gondola") cabinRidePose(t, time, 0.9, this.look.scale);
      else {
        seatedPose(t, time, 0.9, st.hasSkis && !this.board);
        if (st.hasSkis && this.board && !this.gearOff) t.board = true;
        t.crouch = 0.85;
      }
    } else {
      if (this.board && st.hasSkis) boardPose(t, 0, slopePitch, time, 0.5, 0, undefined, this.across);
      else skiPose(t, 0, 0, 0, slopePitch, time, 0.5, undefined, this.across);
      if (!st.hasSkis || this.gearOff) {
        bootsOnly(t);
        t.skis = 0;
        t.poles = false;
        t.board = false;
      }
      t.torsoPitch = 0.1;
      if (towKind(liftType)) towPose(t);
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
      t.fistR = 0.85;
      t.shR = 0.45;
      t.elbowR = 1.15;
      t.armOutR = 0.25;
      if (mode === "ski") t.poleR = 2.9;
    }
    if (h.gun && h.weapon && !h.cup && (mode === "walk" || mode === "ski")) {
      gunPose(t, h.gun, h.aim, h.aimPitch + h.pitchAdj);
      if (gunNeedsBothArms(h.gun, h.aim)) t.boardCarry = false;
      t.pelvisYaw += h.legYaw;
      t.torsoYaw += h.twist - h.legYaw;
    }
    if (h.throwAt >= 0 && (mode === "walk" || mode === "ski")) {
      throwPose(t, h.throwAt);
      rate = 24;
    }
    if (h.busk > 0 && mode === "walk") {
      buskPose(t, time);
    }
    if (h.load && mode === "walk" && !p.bench && !p.clm && !h.gun && !h.busk && h.throwAt < 0) this.loadCode = loadPose(t, h.load, this.look.bulk);
    return rate;
  }

  private landingAndWobble(t: Pose, p: PlayerState, mode: string, time: number, rateIn: number): number {
    let rate = rateIn;
    if (mode === "ski" && this.absorbA > 0.02 && this.absorbT < 1) {
      const c = this.absorbA * Math.min(1, this.absorbT / 0.07) * Math.exp(-Math.max(0, this.absorbT - 0.07) * 5);
      t.crouch += 0.24 * c;
      t.torsoPitch += 0.4 * c;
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

  get walkGait(): Gait {
    return this.gt;
  }

  get stepPhase(): number {
    return this.gt.phase;
  }

  private gait(p: PlayerState, dt: number): void {
    if (dt <= 0) return;
    // 120 / 144 Hz display the sim steps 0 or 1 times per frame, which made the stride phase stutter and feet slide
    const soft = Math.max(wadeAt(p.x, p.z), p.wade ?? 0);
    gaitTrack(
      this.gt,
      this.root.position.x,
      this.root.position.z,
      p.yaw + this.turnLag,
      dt,
      soft,
      Number.isFinite(p.speed) ? p.speed + 0.5 : 0,
      this.root.position.y,
    );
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

/** Legs stretch as the snow falls away, fold on the way up and reach for the landing on the way down. */
export function airPose(t: Pose, airTime: number, time: number, vy = 0): void {
  const f = Math.min(1, airTime * 3);
  const fold = f * Math.min(1, Math.max(0, 0.75 + vy * 0.12));
  t.rootY += 0.16 * fold;
  t.crouch += 0.2 * fold - 0.05 * (f - fold);
  t.torsoPitch += 0.16 * fold;
  if (t.board) t.footRoll -= 0.16 * f;
  else t.footPitch += 0.14 * f;
  t.edge *= 1 - f;
  t.shL += 0.2 * f;
  t.shR += 0.2 * f;
  t.armOutL += 0.42 * f;
  t.armOutR += 0.42 * f;
  const big = Math.min(1, Math.max(0, airTime - 1.1) * 1.5);
  if (big > 0) {
    t.shL += Math.sin(time * 4.2) * 0.45 * big;
    t.shR += Math.sin(time * 4.2 + Math.PI) * 0.45 * big;
    t.armOutL += 0.35 * big;
    t.armOutR += 0.35 * big;
  }
}

export function grabPose(t: Pose, g: number, kind: GrabKind): void {
  t.crouch += (0.46 - t.crouch) * g;
  t.rootY += (0.34 - t.rootY) * g;
  t.torsoPitch += 0.45 * g;
  t.headPitch -= 0.2 * g;
  t.poleL += 0.6 * g;
  t.poleR += 0.6 * g;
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
