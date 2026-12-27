import { CROSSED, handOnHip, setArms } from "../../../../game/src/npc/arms";
import { IDLE_CALM, IDLE_CHAT, idlePose, walkPose } from "../../../../game/src/npc/anim";
import type { Actor } from "../../../../game/src/events/actors";
import type { Pose } from "../../../../game/src/npc/rig";
import { reachChest } from "../../../../game/src/npc/reach";
import { shovelPose } from "../../../../game/src/player/shovelPose";
import { cutAt, GRIP_UP, sawPose, sawSlide } from "../../../../game/src/fallentree/pose";
import { clamp } from "../../../../game/src/math";

/** What a pose needs to know about its scene. */
export interface Cue {
  /** real seconds since the player last asked */
  since: number;
  /** how many times this visit */
  asked: number;
  /** notes played, to press the keys and squeeze the bellows by */
  beat: number;
}
type Strike = (p: Pose, t: number, a: Actor, cue: Cue, v: number) => void;

const CUT_S = 90;
const SCOOP_S = 1.4;
const SHOVEL_TURN_S = 7;
const FISH_M = [0.12, 0.24, 0.42, 0.62];
export const JAY_BACK_S = 7;
/** Where the jay sits on the open hand, in the chest's own frame. */
export const HAND_OUT = { x: 0.3, y: 0.4, z: -0.5 } as const;

const WATCH_EVERY_S = 11;
const WATCH_S = 2.4;
/** Where the broom is in its stroke, from the left end at -1 to the right end at 1. */
export const sweepAt = (t: number): number => Math.sin(t * 2.3);

/** `t` is the world's seconds here, not the page's: the saw and the hands on it go together. */
export const sawnAt = (t: number): number => cutAt((t / CUT_S) % 1);

const saw =
  (far: number): Strike =>
  (p, t, a) =>
    void sawPose(p, t, sawSlide(t), far, sawnAt(t) + GRIP_UP, a.look.scale, a.look.bulk);

const shovels =
  (off: number): Strike =>
  (p, t, a) => {
    const at = (t + off) % SHOVEL_TURN_S;
    idlePose(p, t, IDLE_CALM, a.seed);
    if (at < SCOOP_S * 2) shovelPose(p, (at / SCOOP_S) % 1, a.look.scale, a.look.bulk);
    else {
      p.shovel = true;
      handOnHip(p, true);
    }
  };

/** The clothes keep the hands this far in front of the chest. */
const hands = (p: Pose, a: Actor, lx: number, ly: number, lz: number, rx: number, ry: number, rz: number): void => {
  reachChest(p, true, lx, ly, lz, 0.28, a.look.bulk);
  reachChest(p, false, rx, ry, rz, 0.28, a.look.bulk);
  p.fistL = p.fistR = 0.7;
};

const stand: Strike = (p, t, a, _cue, v) => void (v > 0.2 ? walkPose(p, a.phase, v) : idlePose(p, t, IDLE_CHAT, a.seed));

export const POSES = {
  stand,
  post(p, t, a, _cue, v) {
    if (v > 0.2) walkPose(p, a.phase, v);
    else idlePose(p, t, IDLE_CALM, a.seed);
    const reach = v > 0.2 ? 0 : clamp(Math.sin(t * 1.6) * 1.6, 0, 1);
    reachChest(p, false, 0.16, 0.36 + 0.1 * reach, -0.3 - 0.2 * reach, 0.15, a.look.bulk);
    p.fistR = 0.8;
    p.headPitch = 0.25;
  },
  phone(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    reachChest(p, false, 0.1, 0.33, -0.36, 0.2, a.look.bulk);
    p.phone = true;
    p.headPitch = 0.4;
    p.rootYaw = Math.sin(t * 0.31) * 0.7;
  },
  kneel(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    p.crouch = 0.55;
    p.hipL = 1.5;
    p.kneeL = 1.5;
    p.hipR = 0.25;
    p.kneeR = 1.75;
    p.torsoPitch = 0.6;
    const dig = Math.sin(t * 5);
    p.shL = 1.15 + dig * 0.22;
    p.shR = 1.15 - dig * 0.22;
    p.elbowL = p.elbowR = 0.5;
    p.headPitch = 0.1;
  },
  count(p, t, a, cue) {
    idlePose(p, t, IDLE_CALM, a.seed);
    p.torsoPitch = 0.22;
    p.headPitch = 0.3;
    hands(p, a, -0.09, 0.62, -0.24, 0.09, 0.62, -0.24);
    p.fistL = p.fistR = 0.1;
    if (cue.since < 3) p.headYaw = Math.sin(cue.since * 2.1) * 0.5;
  },
  stiff(p, t, a) {
    idlePose(p, t * 0.3, IDLE_CALM, a.seed);
    p.shL = p.shR = 0;
    p.armOutL = p.armOutR = 0;
    p.legOutL = p.legOutR = 0;
    p.headPitch = -0.05;
    p.headYaw = Math.sin(t * 0.8) > 0.93 ? 0.5 : 0;
  },
  crouch(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    p.crouch = 0.42;
    p.hipL = p.hipR = 1.75;
    p.kneeL = p.kneeR = 2;
    p.torsoPitch = 0.5;
    p.shL = p.shR = 1;
    p.elbowL = p.elbowR = 1.1;
    p.headPitch = Math.max(0, Math.sin(t * 0.9)) * 0.4;
    p.expr = 1;
  },
  sawNear: saw(1),
  sawFar: saw(-1),
  feed(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    reachChest(p, false, HAND_OUT.x, HAND_OUT.y - 0.06, HAND_OUT.z, 0.2, a.look.bulk);
    p.fistR = 0;
    p.headYaw = -0.4;
    p.expr = 1;
  },
  tuba(p, t, a, cue) {
    idlePose(p, t, IDLE_CALM, a.seed);
    hands(p, a, -0.2, 0.1, -0.22, 0.17, 0.26, -0.3);
    p.torsoPitch = -0.05;
    p.crouch += 0.03 * Math.max(0, Math.cos(cue.beat * Math.PI));
    p.expr = 1;
  },
  clarinet(p, t, a, cue) {
    idlePose(p, t, IDLE_CALM, a.seed);
    hands(p, a, 0.0, 0.32, -0.27, 0.01, 0.2, -0.33);
    p.torsoRoll += Math.sin(cue.beat * 0.8) * 0.06;
    p.headPitch = 0.12;
  },
  accordion(p, t, a, cue) {
    idlePose(p, t, IDLE_CALM, a.seed);
    const pull = squeeze(cue.beat);
    hands(p, a, -0.27 - pull, 0.2, -0.2, 0.26 + pull * 0.3, 0.22, -0.2);
    p.torsoRoll += Math.sin(cue.beat * 0.8) * 0.04;
    p.expr = 1;
  },
  address(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    reachChest(p, false, 0.12, 0.3, -0.34, 0.2, a.look.bulk);
    p.fistR = 0.8;
    p.headPitch = Math.sin(t * 0.5) > 0 ? 0.4 : -0.05;
    p.headYaw = Math.sin(t * 0.5) > 0 ? 0 : -0.5;
  },
  pointing(p, t, a) {
    idlePose(p, t, IDLE_CHAT, a.seed);
    if (Math.sin(t * 0.45 + 1) > 0) {
      reachChest(p, false, 0.2, 0.45, -0.6, 0.1, a.look.bulk);
      p.fistR = 0.6;
    }
  },
  showing(p, t, a) {
    idlePose(p, t, IDLE_CHAT, a.seed);
    const wide = clamp(Math.sin(t * 0.6) * 2, 0, 1);
    p.armOutL += 0.9 * wide;
    p.armOutR += 0.9 * wide;
    p.elbowL = p.elbowR = 0.35;
    p.expr = 1;
  },
  crossed(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    setArms(p, CROSSED, 1);
    p.headYaw = Math.sin(t * 0.4) * 0.35;
  },
  pulling(p, _t, a, _cue, v) {
    walkPose(p, a.phase, Math.max(0.3, v));
    p.torsoPitch += 0.24;
    p.headPitch -= 0.1;
    p.expr = 3;
  },
  fish(p, t, a, cue) {
    idlePose(p, t, IDLE_CALM, a.seed);
    const w = fishWidth(cue);
    hands(p, a, -w, 0.3, -0.38 + w * 0.3, w, 0.3, -0.38 + w * 0.3);
    p.fistL = p.fistR = 0;
    p.headPitch = 0.1;
  },
  waxing(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    p.torsoPitch = 0.32;
    const rub = Math.sin(t * 6) * 0.12 * (Math.sin(t * 0.5) > -0.4 ? 1 : 0);
    hands(p, a, -0.2, 0.0, -0.36, 0.1 + rub, 0.02, -0.4);
    p.headPitch = 0.2;
  },
  shovelA: shovels(0),
  shovelB: shovels(SHOVEL_TURN_S / 2),
  leash(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    const tug = Math.max(0, Math.sin(t * 0.7)) ** 4;
    reachChest(p, false, 0.14, 0.12 + 0.08 * tug, -0.42 + 0.16 * tug, 0.3, a.look.bulk);
    p.fistR = 0.9;
    p.torsoPitch = -0.12 * tug;
    p.headPitch = 0.3;
  },
  onWatch(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    if (t % WATCH_EVERY_S > WATCH_S) return setArms(p, CROSSED, 1);
    reachChest(p, true, -0.02, 0.36, -0.3, 0.9, a.look.bulk);
    handOnHip(p, false);
    p.fistL = 0.8;
    p.headPitch = 0.45;
    p.headYaw = 0.15;
  },
  leaning(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    const puff = Math.sin(t * 1.9);
    p.torsoPitch = 0.3 + 0.03 * puff;
    hands(p, a, -0.19, 0.02, -0.5, 0.19, 0.02, -0.5);
    p.fistL = p.fistR = 0.9;
    p.headPitch = 0.3 - 0.35 * clamp(Math.sin(t * 0.37) * 3, 0, 1);
    p.expr = 3;
  },
  minding(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    reachChest(p, false, 0.13, 0.28, -0.3, 0.2, a.look.bulk);
    p.fistR = 0.8;
    p.headYaw = Math.sin(t * 0.33) * 0.55;
    p.headPitch = 0.12;
    p.expr = 1;
  },
  sparkling(p, t, a) {
    idlePose(p, t, IDLE_CHAT, a.seed);
    const w = t * (3.2 + (a.seed % 1) * 1.6) + a.seed * 6;
    reachChest(p, false, 0.33 + 0.14 * Math.cos(w), 0.38 + 0.13 * Math.sin(w * (a.seed % 1 > 0.5 ? 2 : 1)), -0.5, 0.2, a.look.bulk);
    p.fistR = 0.9;
    p.headYaw = -0.25;
    p.expr = 1;
  },
  sweeping(p, t, a) {
    idlePose(p, t, IDLE_CALM, a.seed);
    const s = sweepAt(t);
    p.torsoPitch = 0.24;
    p.torsoYaw = -0.22 * s;
    reachChest(p, false, 0.1, 0.3, -0.26, 0.5, a.look.bulk);
    reachChest(p, true, -0.04 + 0.16 * s, 0.06, -0.46, 0.2, a.look.bulk);
    p.fistL = p.fistR = 0.9;
    p.headPitch = 0.32;
  },
} as const satisfies Record<string, Strike>;
export type PoseName = keyof typeof POSES;

const HOLDS_S = 25;
/** Half the length of the fish: longer each time it is told. */
export function fishWidth(cue: Cue): number {
  const told = cue.since > HOLDS_S ? 0 : cue.asked;
  const now = FISH_M[Math.min(told, FISH_M.length - 1)];
  const before = FISH_M[Math.min(Math.max(0, told - 1), FISH_M.length - 1)];
  return told ? before + (now - before) * Math.min(1, cue.since * 2) : now;
}
/** How far the bellows are drawn, metres. */
export const squeeze = (beat: number): number => 0.09 * (0.5 - 0.5 * Math.cos(beat * 0.4));
