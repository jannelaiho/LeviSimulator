/**
 * Player model: the same jointed procedural character the NPCs use (src/npc/rig.ts), posed from the
 * sim's PlayerState every render frame. Walk/run cycle, drunk stumble, ski stance with tuck and lean,
 * snowplough, flailing in the air, yard-sale crash, seated on chairlifts / gondolas, towed on T-bars.
 */
import { throwPose } from "../combat/weapons";
import * as THREE from "three";
import type { BrawlState, PlayerState, Stats } from "../sim";
import type { WorldFeatures } from "../types";
import { CharacterBatch, newPose, type Pose } from "../npc/rig";
import { buttPose, crashPose, drunkOverlay, idlePose, seatedPose, skiPose, skisOnShoulder, walkPose } from "../npc/anim";
import { playerLook } from "../npc/look";

const NUM_KEYS = [
  "rootPitch", "rootRoll", "rootY", "crouch", "pelvisYaw", "torsoPitch", "torsoRoll", "torsoYaw", "headPitch", "headYaw",
  "hipL", "hipR", "legOutL", "legOutR", "kneeL", "kneeR", "footPitch", "shL", "shR", "armOutL", "armOutR",
  "elbowL", "elbowR", "twistL", "twistR", "poleL", "poleR", "skiYawL", "skiYawR",
] as const;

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
  for (const [x, z] of [[-0.95, -0.95], [0.95, -0.95], [-0.95, 0.95], [0.95, 0.95]]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.95, 0.08), frame);
    post.position.set(x, 0.08, z);
    g.add(post);
  }
  return g;
}

export class Avatar {
  readonly root = new THREE.Group();
  private batch = new CharacterBatch(1, "player");
  private look = playerLook();
  private target: Pose = newPose();
  private pose: Pose = newPose();
  private lean = 0;
  private tuckAmt = 0;
  private prevMode = "";
  private crashStyle = 0;
  private crashSpin = 0;
  /** set by src/player/yardSale.ts: skis are scattered on the snow (don't draw them on the body) */
  gearOff = false;
  /** how long the crash tumble (rolling) lasts, seconds (yardSale.ts makes big crashes roll longer) */
  rollFor = 0.45;
  private chair = chairProp();
  private gondola = gondolaProp();
  private liftTypes = new Map<string, string>();
  /** brawl state (swings, knockdowns); set by main.ts each frame */
  fight: BrawlState | null = null;
  /** emote overlay on the target pose (src/player/wheels.ts) */
  emote: ((t: Pose, mode: string, time: number) => number | null) | null = null;
  /** hands (src/player/carry.ts): drink in the right hand, cigarette in the left; sip / drag 0..1 raise it to the mouth */
  hold = { cup: false, sip: 0, smoke: false, drag: 0, weapon: false, busk: 0, throwAt: -1 };

  constructor(features?: WorldFeatures) {
    this.root.name = "player";
    this.batch.glow.value = 0.12;
    this.root.add(this.batch.group, this.chair, this.gondola);
    this.chair.visible = this.gondola.visible = false;
    if (features) for (const l of features.lifts) this.liftTypes.set(l.id, l.type);
  }

  /** Ski / pole colour (yard sale gear on the snow). */
  get gearColor(): THREE.Color {
    return this.look.gear;
  }

  /** Raise in the dark so the player stays readable (0..1). */
  setNight(n: number): void {
    this.batch.glow.value = 0.1 + 0.25 * n;
  }

  /**
   * @param slopePitch pitch of the terrain along the facing direction (radians, + = uphill)
   */
  update(p: PlayerState, st: Stats, dt: number, slopePitch: number, time: number): void {
    const mode = p.mode;
    this.root.visible = mode !== "inside";
    this.root.rotation.set(0, 0, 0);
    const drunk = st.intox / 100;
    const k = 1 - Math.exp(-8 * dt);
    const targetLean = mode === "ski" ? p.steer * Math.min(1, p.speed / 12) * 0.6 : 0;
    this.lean += (targetLean - this.lean) * k;
    this.tuckAmt += ((mode === "ski" && p.tuck ? 1 : 0) - this.tuckAmt) * k;
    if (mode === "crashed" && this.prevMode !== "crashed") {
      this.crashStyle = Math.floor(Math.random() * 3);
      this.crashSpin = 0;
    }
    const liftType = mode === "lift" && p.liftId ? this.liftTypes.get(p.liftId) ?? "chair_lift" : "";
    const snap = mode !== this.prevMode;
    this.prevMode = mode;

    const t = this.target;
    let rate = 14;
    this.chair.visible = liftType === "chair_lift";
    this.gondola.visible = liftType === "gondola";
    if (mode === "walk") {
      // standing: relaxed (hands on hips when drunk, arms crossed when freezing)
      if (p.speed < 0.25) idlePose(t, time, drunk > 0.4 ? 3 : st.warmth < 30 ? 2 : 5, 1.3);
      else walkPose(t, p.walkPhase, p.speed);
      rate = 22;
      if (st.hasSkis) skisOnShoulder(t);
      // drunk: sway, plus lean into stumbles
      drunkOverlay(t, Math.max(0, drunk - 0.2) * 1.3, time, 0.7);
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
      const sf = p.stumbleX * fx + p.stumbleZ * fz;
      const sr = p.stumbleX * rx + p.stumbleZ * rz;
      t.rootPitch += -sf * 0.06;
      t.rootRoll += -sr * 0.06;
      const flail = Math.min(1, Math.hypot(p.stumbleX, p.stumbleZ) / 3);
      t.armOutL += flail * 1.1;
      t.armOutR += flail * 1.1;
      t.shL += flail * Math.sin(time * 13) * 0.6;
      t.shR -= flail * Math.sin(time * 11) * 0.6;
      if (!p.grounded) {
        // on-foot jump: knees tucked, arms up
        t.kneeL += 0.9;
        t.kneeR += 0.9;
        t.armOutL += 0.5;
        t.armOutR += 0.5;
        t.shL -= 1.2;
        t.shR -= 1.2;
      }
    } else if (mode === "ski" && p.butt) {
      buttPose(t, p.speed, p.steer, time);
      rate = 12;
    } else if (mode === "ski") {
      skiPose(t, this.lean, this.tuckAmt, p.plough ? 1 : 0, slopePitch, time, 0.3);
      if (p.pole !== undefined && p.grounded) poleStroke(t, p.pole);
      if (!p.grounded) {
        // flailing in the air
        const f = Math.min(1, p.airTime * 2);
        t.shL += Math.sin(time * 14) * 1.2 * f;
        t.shR += Math.sin(time * 14 + 2) * 1.2 * f;
        t.armOutL += 0.6 * f;
        t.armOutR += 0.6 * f;
        t.kneeL += Math.sin(time * 9) * 0.3 * f;
        t.rootPitch = Math.sin(time * 6) * 0.12 * f;
      }
      drunkOverlay(t, Math.max(0, drunk - 0.3), time, 0.2);
      rate = 12;
    } else if (mode === "crashed") {
      this.crashSpin += dt;
      if (p.crashT < 0.9) {
        // getting up
        crashPose(t, 2, time, 0.6);
        t.skis = this.gearOff ? 0 : 3;
      } else {
        crashPose(t, this.crashStyle === 2 ? 0 : this.crashStyle, time, this.crashSpin < 1.2 ? 1 : 0.15);
        t.skis = this.gearOff ? 0 : 3;
        if (this.crashSpin < this.rollFor) {
          // tumbling (rolling over and over for big crashes)
          t.rootRoll += this.crashSpin * 14;
          t.rootY = Math.abs(Math.sin(this.crashSpin * 7)) * 0.35;
          rate = 30;
        }
      }
      t.poles = false;
    } else if (mode === "lift") {
      if (liftType === "chair_lift" || liftType === "gondola" || liftType === "other" || liftType === "") {
        seatedPose(t, time, 0.9, st.hasSkis);
        t.crouch = 0.85;
        if (liftType === "gondola") {
          t.crouch = 1.15;
          t.skis = 0;
          t.poles = false;
        }
      } else {
        // T-bar / platter / carpet: standing, towed, leaning back slightly, one hand up on the bar
        skiPose(t, 0, 0, 0, slopePitch, time, 0.5);
        if (!st.hasSkis) {
          t.skis = 0;
          t.poles = false;
        }
        t.rootPitch = 0.12;
        t.shR = 2.6;
        t.elbowR = 0.5;
        t.torsoPitch = 0.1;
      }
      rate = 10;
    } else {
      idlePose(t, time, 5, 0);
    }

    const h = this.hold;
    if ((h.cup || h.smoke) && (mode === "walk" || mode === "ski" || mode === "lift")) {
      if (h.cup) {
        // drink held up in front, raised to the mouth on a sip; on skis the right pole is tucked under the arm
        t.cup = true;
        t.shR = 0.35 + h.sip * 0.95;
        t.elbowR = 1.5 + h.sip * 0.8;
        t.armOutR = 0.22 - h.sip * 0.12;
        t.headPitch -= h.sip * 0.4;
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
      // improvised weapon (src/player/weaponView.ts): carried in the right fist, ready to swing
      t.shR = 0.45;
      t.elbowR = 1.15;
      t.armOutR = 0.25;
      if (mode === "ski") t.poleR = 2.9;
    }
    if (h.throwAt >= 0 && (mode === "walk" || mode === "ski")) {
      // throwing a snowball / bottle (src/player/crime.ts): wind-up, release, follow-through
      throwPose(t, h.throwAt);
      rate = 24;
    }
    if (h.busk > 0 && mode === "walk") {
      // busking: arms out, head back, belting it out (src/player/crime.ts)
      t.shL = t.shR = 1.0 + 0.25 * Math.sin(time * 3);
      t.armOutL = t.armOutR = 0.7;
      t.elbowL = t.elbowR = 0.5;
      t.headPitch -= 0.25;
      t.expr = 1;
      t.rootRoll += Math.sin(time * 2.2) * 0.06;
    }
    const fr = this.fight;
    if (fr && (mode === "walk" || mode === "ski")) rate = this.fightPose(t, fr, time, rate);
    // emote overlay (src/player/wheels.ts sets this; returns the smoothing rate, or null when not emoting)
    const em = this.emote?.(t, mode, time);
    if (em != null) rate = em;

    // smooth towards the target pose (snaps on mode change)
    const cur = this.pose as unknown as Record<string, number>;
    const tgt = t as unknown as Record<string, number>;
    const a = snap ? 1 : 1 - Math.exp(-rate * dt);
    for (const key of NUM_KEYS) cur[key] += (tgt[key] - cur[key]) * a;
    this.pose.skis = t.skis;
    this.pose.poles = t.poles;
    this.pose.board = t.board;
    this.pose.sled = t.sled;
    this.pose.cup = t.cup;
    this.pose.expr = t.expr;

    const yaw = p.yaw;
    this.chair.rotation.y = this.gondola.rotation.y = yaw;
    this.chair.position.set(0, 0.0, 0);
    this.gondola.position.set(0, 0.2, 0);
    this.batch.begin();
    this.batch.add(0, 0, 0, yaw, this.pose, this.look, 0);
    this.batch.end();
  }

  /** Punch / haymaker / shove / guard / knocked-down overlays. Returns the smoothing rate. */
  private fightPose(t: Pose, b: BrawlState, time: number, rate: number): number {
    if (b.downT > 0) {
      // flat on the back, limbs twitching; sits up for the last second
      const up = b.downT < 0.9;
      crashPose(t, up ? 2 : 0, time, up ? 0.6 : 0.25);
      t.skis = t.skis === 1 ? 3 : t.skis;
      t.poles = false;
      return 16;
    }
    const sw = b.swing;
    if (!sw) {
      if (b.calm < 2.5) {
        // fists up, bouncing on the toes
        t.shL = 1.15; t.elbowL = 2.1; t.armOutL = 0.25;
        t.shR = 0.95; t.elbowR = 2.2; t.armOutR = 0.25;
        t.crouch = Math.max(t.crouch, 0.1 + 0.05 * Math.sin(time * 9));
        t.torsoPitch += 0.1;
        return Math.max(rate, 16);
      }
      return rate;
    }
    t.expr = 1; // battle cry
    const u = sw.t / sw.hitAt; // <1 wind-up, >=1 follow-through
    const after = Math.min(1, (sw.t - sw.hitAt) / Math.max(0.05, sw.dur - sw.hitAt));
    // guard arm
    t.shL = 1.1; t.elbowL = 2.0; t.armOutL = 0.2;
    if (sw.kind === "punch") {
      if (u < 1) {
        t.shR = 0.6; t.elbowR = 2.3; t.armOutR = 0.3; t.torsoYaw = 0.3;
      } else {
        const r = 1 - after * 0.7;
        t.shR = 1.55 * r + 0.6 * (1 - r); t.elbowR = 0.1 + 2 * (1 - r); t.armOutR = 0.05; t.torsoYaw = -0.45 * r;
        t.torsoPitch += 0.15 * r;
      }
      return 34;
    }
    if (sw.kind === "haymaker") {
      if (u < 1) {
        // big telegraphed wind-up: arm way back, lean back
        t.shR = -0.4 - 0.4 * u; t.elbowR = 1.2; t.armOutR = 1.3; t.torsoYaw = 0.8 * u; t.torsoPitch -= 0.15 * u;
        t.kneeL += 0.25; t.kneeR += 0.25;
      } else {
        const r = 1 - after;
        t.shR = 1.45; t.elbowR = 0.25; t.armOutR = 0.7 * r + 0.2; t.torsoYaw = -0.95 * (0.3 + 0.7 * r); t.torsoPitch += 0.35 * r;
        if (sw.miss) t.rootRoll += 0.35 * Math.sin(after * Math.PI); // overbalanced
      }
      return 26;
    }
    // shove: both palms out
    if (u < 1) {
      t.shL = t.shR = 1.0; t.elbowL = t.elbowR = 1.9; t.armOutL = t.armOutR = 0.25; t.torsoPitch -= 0.05;
    } else {
      const r = 1 - after * 0.6;
      t.shL = t.shR = 1.5; t.elbowL = t.elbowR = 0.2 + (1 - r) * 1.5; t.armOutL = t.armOutR = 0.12; t.torsoPitch += 0.3 * r;
      t.hipL += 0.4 * r; t.kneeL += 0.3 * r;
    }
    return 30;
  }
}

/** Double-pole stroke overlay on a ski pose (phase 0..1): reach forward, plant, crunch and push both poles back past the hips. Also used for remote players (src/net/remotes.ts). */
export function poleStroke(t: Pose, phase: number): void {
  const c = Math.cos(phase * Math.PI * 2);
  const push = Math.max(0, Math.sin(phase * Math.PI * 2));
  t.shL = t.shR = 0.35 + 0.95 * c;
  t.elbowL = t.elbowR = 0.35 + 0.35 * (1 - push);
  t.poleL = t.poleR = -1.2 - 0.5 * push;
  t.torsoPitch += 0.4 * push;
  t.crouch += 0.05 * push;
}
