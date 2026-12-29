import type { WheelIcon } from "./wheelParts";
import { boardUnderLeftArm, CARRY_FIST } from "../npc/equipment";
import { handOnHip } from "../npc/arms";
import type { Look, Pose } from "../npc/rig";
import { EMOTE_EXT_BIT, EMOTE_MASK, EMOTE_SHIFT, POSE_FIRST, poseOf, withPose } from "../net/protocol";
import { CUT_TOP, GRIP_UP, SAW_EMOTE, SAW_FAR_EMOTE, sawPose, sawSlide } from "../fallentree/pose";
import { NET_EMOTE, netPose, PULL_RATE } from "../fishnet/pose";
import { loadOfEmote } from "./loadPose";
import { SHOVEL_EMOTE, shovelPose, STROKE_S } from "./shovelPose";
import { KNOCK_EMOTE, knockPose } from "../snowcannon/pose";
import { PUSH_EMOTE, pushPose } from "../frozencar/pose";
import {
  DRILL_DEEP,
  DRILL_EMOTE,
  DRILL_S,
  DRILL_TURN,
  drillPose,
  fishPose,
  MOLKKY_EMOTE,
  MOLKKY_SWING_S,
  molkkyAimPose,
  molkkyThrowPose,
} from "../minigames/poses";
import { TOOL } from "../npc/loads";
import { CHOP_EMOTE, chopPose } from "../hut/pose";
import { COLD_EMOTE, thermometerPose } from "../coldspot/pose";
import { isListening, listenPose } from "../cutscene/listen";
import { TOUR_MUSH_EMOTE, TOUR_SEAT_EMOTE, tourEmotePose } from "../../../places/levi/content/tours/pose"; // wire-only ids 13 / 14: on a dog sled, a passenger on a tour
import { LADLE_EMOTE, ladlePose, TIN_OUT_EMOTE, tinOutPose } from "../newyeartin/pose";
import { ANGEL_EMOTE, angelPose } from "../snowangel/pose";
import { PIN_EMOTE, pinPose } from "../promises/pose";
import { clamp, smooth } from "../math.ts";

export interface EmoteDef {
  id: number;
  name: string;
  icon: string;
  picture: WheelIcon;
  dur: number;
  say?: string[];
  reply?: string[];
}

export const SIX_SEVEN_EMOTE = 16;

export const EMOTES: EmoteDef[] = [
  {
    id: 1,
    name: "Moi!",
    icon: "👋",
    picture: "wave",
    dur: 2.4,
    say: ["Moi!", "Moi moi!", "Terve!", "Heippa!", "Moikka!"],
    reply: ["Moi!", "Moi moi!", "Terve terve.", "…moi.", "Päivää!"],
  },
  { id: 2, name: "Point", icon: "👉", picture: "point", dur: 2.6, say: ["Katso! Tuolla!", "Over there!", "THAT one."] },
  {
    id: 3,
    name: "Humppa",
    icon: "🕺",
    picture: "dance",
    dur: 0,
    say: ["Humppa!", "Jenkka time!", "Hum-pa-pa, hum-pa-pa!"],
    reply: ["Oho, humppaa!", "Not at this hour…", "Go go go!", "*claps off-beat*"],
  },
  { id: 4, name: "Jee!", icon: "✊", picture: "cheer", dur: 2.4, say: ["JEE!", "Hyvä!", "YES!", "Mahtavaa!"], reply: ["Jee!", "Hyvä hyvä!"] },
  { id: 5, name: "Facepalm", icon: "🤦", picture: "palm", dur: 2.6, say: ["Voi ei…", "Voi että.", "Why am I like this."] },
  { id: 6, name: "Shrug", icon: "🤷", picture: "shrug", dur: 2.2, say: ["Emmä tiiä.", "No niin.", "¯\\_(ツ)_/¯"] },
  {
    id: 7,
    name: "Kippis!",
    icon: "🍻",
    picture: "toast",
    dur: 2.8,
    say: ["Kippis!", "Kippis kaikille!", "Skål! …I mean, kippis!"],
    reply: ["Kippis!", "Kippis!", "Hölökyn kölökyn!"],
  },
  { id: 8, name: "The Worm", icon: "🐛", picture: "worm", dur: 4.2, say: ["Katsokaa tätä!", "Hold my lonkero."] },
  { id: SIX_SEVEN_EMOTE, name: "Six Seven", icon: "⚖️", picture: "scales", dur: 3.6, say: ["6 7", "6… 7!", "SIX SEVEN"], reply: ["…6 7?", "Mitä? Six seven?"] },
];
export const PEE_EMOTE = 9;
export const CUFF_EMOTE = 10;
export const CONGA_EMOTE = 11;
export const CONGA_HEAD_EMOTE = 12;
export const GAME_EMOTE = 15;
export const BUSK_EMOTE = 19;
export const CONGA_BPS = 2.2;
export const congaBeat = (nowMs = congaClock.now()): number => ((nowMs % 3_600_000) / 1000) * CONGA_BPS;
export const congaClock = { now: (): number => Date.now() };

export function congaPose(p: Pose, head: boolean, beat = congaBeat()): number {
  const sway = Math.sin(beat * Math.PI);
  p.torsoRoll = sway * 0.14;
  p.rootRoll += sway * 0.05;
  const s = Math.sin(beat * Math.PI * 0.5);
  const kick = Math.abs(s) ** 6;
  if (s > 0) {
    p.legOutL += kick * 0.75;
    p.hipL += kick * 0.25;
    p.kneeL *= 1 - kick * 0.7;
  } else {
    p.legOutR += kick * 0.75;
    p.hipR += kick * 0.25;
    p.kneeR *= 1 - kick * 0.7;
  }
  if (head) {
    p.shL = 2.6 + Math.sin(beat * Math.PI) * 0.3;
    p.shR = 2.6 - Math.sin(beat * Math.PI) * 0.3;
    p.elbowL = p.elbowR = 0.35;
    p.armOutL = p.armOutR = 0.35;
    p.expr = 2;
  } else {
    p.shL = p.shR = 1.35;
    p.elbowL = p.elbowR = 0.35;
    p.armOutL = p.armOutR = -0.12;
    p.twistL = p.twistR = 0;
    p.expr = 2;
  }
  p.cup = false;
  return 16;
}

export function cuffPose(p: Pose, at: number): number {
  if (at < 0.7) {
    p.shL = p.shR = 2.7;
    p.armOutL = p.armOutR = 0.35;
    p.elbowL = p.elbowR = 0.5;
    p.expr = 1;
    return 14;
  }
  p.shL = p.shR = -0.55;
  p.armOutL = p.armOutR = 0.12;
  p.elbowL = p.elbowR = 0.35;
  p.twistL = p.twistR = 0;
  p.torsoPitch = 0.1;
  p.headPitch = 0.28 + 0.12 * Math.max(0, Math.sin(at * 2.2));
  p.headYaw = 0;
  p.expr = 1;
  p.cup = false;
  return 9;
}

export function peePose(p: Pose, at: number): number {
  const k = smooth(clamp(at * 2.5, 0, 1));
  p.crouch = 0.02;
  p.hipL = p.hipR = 0.02;
  p.kneeL = p.kneeR = 0.08;
  p.legOutL = p.legOutR = 0.1;
  p.torsoPitch = 0.08 * k;
  p.torsoRoll = 0;
  p.torsoYaw = 0;
  p.pelvisYaw = 0;
  p.shL = p.shR = 0.42 * k;
  p.armOutL = p.armOutR = 0.04 - 0.08 * k;
  p.elbowL = p.elbowR = 0.15 + 0.67 * k;
  p.twistL = p.twistR = 0.84 * k;
  p.cup = false;
  p.headPitch = at < 2.2 ? 0.3 * k : -0.25;
  p.headYaw = at < 2.2 ? 0 : 0.2 * Math.sin(at * 0.7);
  p.rootRoll = 0.025 * Math.sin(at * 1.3);
  p.rootPitch = 0;
  p.expr = 0;
  return 8;
}
export function peeDancePose(p: Pose, at: number): number {
  const w = Math.sin(at * 7.5);
  const b = Math.abs(Math.sin(at * 7.5));
  p.crouch = 0.04 + 0.03 * b;
  p.hipL = 0.12 + 0.3 * Math.max(0, w);
  p.hipR = 0.12 + 0.3 * Math.max(0, -w);
  p.kneeL = 0.2 + 0.55 * Math.max(0, w);
  p.kneeR = 0.2 + 0.55 * Math.max(0, -w);
  p.legOutL = p.legOutR = -0.06;
  p.torsoPitch = 0.16;
  p.torsoRoll = 0.05 * w;
  p.torsoYaw = 0;
  p.pelvisYaw = 0.06 * w;
  p.shL = p.shR = 0.22;
  p.armOutL = p.armOutR = 0.02;
  p.elbowL = p.elbowR = 0.5;
  p.twistL = p.twistR = 0.9;
  p.cup = false;
  p.headPitch = 0.05;
  p.headYaw = 0.45 * Math.sin(at * 1.1);
  p.rootRoll = 0.03 * w;
  p.rootPitch = 0;
  p.expr = 1;
  return 16;
}
export function emoteDef(id: number): EmoteDef | null {
  // ids are the list position + 1, except the second page, which follows the first-page ids on the wheel
  const d = EMOTES[id - 1];
  if (d?.id === id) return d;
  for (let i = 0; i < EMOTES.length; i++) if (EMOTES[i].id === id) return EMOTES[i];
  return null;
}

/** What a feature gives to net.emoteBits. An id from POSE_FIRST up does not survive `|`: return the result as it is. */
export function emoteToBits(id: number): number {
  if (id >= POSE_FIRST) return withPose(0, id);
  return id > 15 ? EMOTE_EXT_BIT | ((id - 16) << EMOTE_SHIFT) : id << EMOTE_SHIFT;
}
export const emoteFromBits = (flags: number): number => poseOf(flags) || ((flags & EMOTE_MASK) >>> EMOTE_SHIFT) + (flags & EMOTE_EXT_BIT ? 16 : 0);

export function ridesTour(flags: number): boolean {
  const id = emoteFromBits(flags);
  return id === TOUR_MUSH_EMOTE || id === TOUR_SEAT_EMOTE;
}

export function buskPose(p: Pose, at: number): void {
  p.shL = p.shR = 1.0 + 0.25 * Math.sin(at * 3);
  p.armOutL = p.armOutR = 0.7;
  p.elbowL = p.elbowR = 0.5;
  p.headPitch -= 0.25;
  p.expr = 1;
  p.rootRoll += Math.sin(at * 2.2) * 0.06;
}

function wavePose(p: Pose, at: number): number {
  p.shR = 2.55;
  p.armOutR = 0.45 + 0.18 * Math.sin(at * 9);
  p.elbowR = 0.55 + 0.4 * Math.sin(at * 9 + 0.6);
  p.twistR = -0.4;
  p.headYaw = 0;
  p.headPitch = -0.08;
  p.torsoRoll = -0.06;
  p.expr = at < 0.9 ? 1 : 2;
  boardUnderLeftArm(p);
  return 16;
}

function pointPose(p: Pose, at: number, aimPitch: number): number {
  const k = smooth(clamp(at * 3, 0, 1));
  p.shR = 1.55 - clamp(aimPitch * 0.7, -0.5, 0.8) * k;
  p.elbowR = 0.04;
  p.armOutR = 0.04;
  p.twistR = 0;
  p.torsoYaw = -0.15 * k;
  p.torsoPitch = 0.06;
  p.headPitch = clamp(aimPitch * 0.4, -0.3, 0.4);
  p.headYaw = 0;
  handOnHip(p, true);
  p.expr = 1;
  boardUnderLeftArm(p);
  return 14;
}

function humppaPose(p: Pose, at: number): number {
  const ph = at * Math.PI * 2 * 1.15;
  const s = Math.sin(ph),
    b = Math.abs(Math.sin(ph));
  p.crouch = 0.05 + b * 0.09;
  p.hipL = 0.15 + Math.max(0, s) * 0.55;
  p.hipR = 0.15 + Math.max(0, -s) * 0.55;
  p.kneeL = 0.2 + Math.max(0, s) * 0.8;
  p.kneeR = 0.2 + Math.max(0, -s) * 0.8;
  p.legOutL = p.legOutR = 0.08;
  p.pelvisYaw = Math.sin(ph * 0.5) * 0.45;
  p.torsoYaw = -Math.sin(ph * 0.5) * 0.25;
  p.torsoRoll = s * 0.1;
  p.torsoPitch = 0.05;
  p.shL = 1.25 + 0.1 * s;
  p.armOutL = 0.85;
  p.elbowL = 1.3;
  p.twistL = -0.2;
  p.shR = 0.95;
  p.armOutR = 0.35;
  p.elbowR = 1.9;
  p.twistR = 1.1;
  p.headYaw = Math.sin(ph * 0.25) * 0.5;
  p.headPitch = -0.12 + b * 0.1;
  p.rootRoll = s * 0.05;
  p.expr = Math.sin(at * 0.9) > 0.3 ? 1 : 2;
  return 18;
}

function cheerPose(p: Pose, at: number): number {
  if (at < 1.5) {
    const pump = Math.max(0, Math.sin(at * Math.PI * 4));
    p.shR = 1.7 + pump * 1.0;
    p.elbowR = 1.9 - pump * 1.5;
    p.armOutR = 0.1;
    p.twistR = -0.1;
    p.shL = 0.4;
    p.elbowL = 1.6;
    p.crouch = 0.04 + (1 - pump) * 0.06;
    p.kneeL = p.kneeR = 0.15 + (1 - pump) * 0.2;
  } else {
    p.shL = p.shR = 2.75;
    p.armOutL = p.armOutR = 0.55;
    p.elbowL = p.elbowR = 0.15;
    p.headPitch = -0.35;
    p.crouch = -0.01;
  }
  p.expr = 1;
  return 24;
}

function facepalmPose(p: Pose, at: number): number {
  const k = smooth(clamp(at * 3, 0, 1));
  p.shR = 1.3 * k;
  p.elbowR = 0.2 + 1.54 * k;
  p.armOutR = 0.12 - 0.27 * k;
  p.twistR = 0.52 * k;
  p.headPitch = 0.35 * k;
  p.headYaw = Math.sin(at * 5) * 0.18 * k;
  p.torsoPitch = 0.18 * k;
  p.shL = 0.11;
  p.armOutL = 0.13;
  p.elbowL = 0.2;
  p.crouch = 0.03;
  boardUnderLeftArm(p);
  return 12;
}

function shrugPose(p: Pose, at: number): number {
  const k = smooth(clamp(at * 4, 0, 1));
  const bounce = Math.max(0, Math.sin(at * 6)) * (at < 1.2 ? 1 : 0);
  p.shL = p.shR = 0.3 * k;
  p.elbowL = p.elbowR = 1.45 * k;
  p.armOutL = p.armOutR = 0.25 + 0.45 * k + bounce * 0.12;
  p.twistL = p.twistR = -0.7 * k;
  p.torsoRoll = 0.1 * k;
  p.headPitch = -0.05;
  p.headYaw = 0.15 * k;
  p.crouch = -0.015 * bounce;
  p.expr = 2;
  return 16;
}

function toastPose(p: Pose, at: number, cup: boolean): number {
  p.cup = cup;
  if (at < 1.7) {
    const k = smooth(clamp(at * 3, 0, 1));
    p.shR = 0.35 + 2.0 * k;
    p.elbowR = 1.5 - 1.0 * k;
    p.armOutR = 0.25;
    p.twistR = 0;
    p.headPitch = -0.2 * k;
    p.expr = at > 0.3 && at < 1.2 ? 1 : 2;
  } else {
    p.shR = 1.46;
    p.elbowR = 2.11;
    p.armOutR = 0.5;
    p.twistR = 0.15;
    p.headPitch = -0.45;
    p.expr = 0;
  }
  handOnHip(p, true);
  boardUnderLeftArm(p);
  return 14;
}

function sixSevenPose(p: Pose, at: number): number {
  const k = smooth(clamp(at * 4, 0, 1));
  const w = Math.sin(at * 8.5) * k;
  p.shL = 1.0 + 0.32 * w;
  p.shR = 1.0 - 0.32 * w;
  p.elbowL = p.elbowR = 1.15;
  p.armOutL = p.armOutR = 0.36;
  p.twistL = p.twistR = 1.35 * k;
  p.torsoPitch = 0.04;
  p.torsoRoll = 0.04 * w;
  p.headPitch = 0.06;
  p.headYaw = 0.12 * Math.sin(at * 4.25);
  p.crouch = 0.02 + 0.015 * Math.abs(w);
  p.expr = 2;
  return 16;
}

function wormPose(p: Pose, at: number, dur: number): number {
  if (at < 0.45) {
    const k = at / 0.45;
    p.rootPitch = (-Math.PI / 2) * smooth(k);
    p.rootY = 0.16 * k;
    p.shL = p.shR = 2.6 * k;
    p.armOutL = p.armOutR = 0.3;
    p.expr = 1;
    return 20;
  }
  const w = (at - 0.45) * 7;
  p.rootPitch = -Math.PI / 2 + Math.sin(w) * 0.12;
  p.rootY = 0.17 + Math.max(0, Math.sin(w)) * 0.16;
  p.torsoPitch = -0.35 * Math.sin(w + 0.9);
  p.hipL = p.hipR = -0.35 * Math.sin(w - 1.1);
  p.kneeL = p.kneeR = 0.5 + 0.5 * Math.sin(w - 2.2);
  p.legOutL = p.legOutR = 0.05;
  p.shL = p.shR = 0.5 + 0.35 * Math.sin(w + 1.6);
  p.armOutL = p.armOutR = 0.35;
  p.elbowL = p.elbowR = 1.3;
  p.headPitch = -0.6;
  p.headYaw = 0;
  p.crouch = 0;
  p.expr = 2;
  if (at > dur - 0.5) {
    const k = clamp((dur - at) / 0.5, 0, 1);
    p.rootPitch *= k;
    p.rootY *= k;
  }
  return 14;
}

type Build = Readonly<Pick<Look, "scale" | "bulk">>;
const AVERAGE: Build = { scale: 1, bulk: 1 };

interface SharedPose {
  /** `rate`: how fast the body was moving into its pose; returns how fast it moves into this one */
  pose: (p: Pose, at: number, rate: number, build: Build) => number;
  /** the TOOL held meanwhile */
  tool?: number;
}
/**
 * What a player is seen doing, by emote id, apart from the wheel's EMOTES and the loads they carry (loadPose.ts).
 * A new activity takes the next free id: 31, then POSE_FIRST and up. Ids are never reused.
 */
export const POSES: Readonly<Record<number, SharedPose>> = {
  [PEE_EMOTE]: { pose: peePose },
  [CUFF_EMOTE]: { pose: cuffPose },
  [CONGA_EMOTE]: { pose: (p) => congaPose(p, false) },
  [CONGA_HEAD_EMOTE]: { pose: (p) => congaPose(p, true) },
  [TOUR_MUSH_EMOTE]: { pose: (p, at, _, build) => tourEmotePose(p, TOUR_MUSH_EMOTE, at, build) },
  [TOUR_SEAT_EMOTE]: { pose: (p, at, _, build) => tourEmotePose(p, TOUR_SEAT_EMOTE, at, build) },
  [GAME_EMOTE]: { pose: (p, at, _, { scale, bulk }) => fishPose(p, at, 0, 0, "rest", scale, bulk), tool: TOOL.fishingRod },
  [NET_EMOTE]: { pose: (p, at, _, { scale, bulk }) => netPose(p, at, PULL_RATE, scale, bulk), tool: TOOL.fishnet },
  [CHOP_EMOTE]: { pose: (p, at, _, { scale, bulk }) => chopPose(p, at, scale, bulk), tool: TOOL.axe },
  [BUSK_EMOTE]: {
    pose: (p, at, rate) => {
      buskPose(p, at);
      return rate;
    },
  },
  [SAW_EMOTE]: { pose: (p, at, _, build) => sawingPose(p, at, 1, build) },
  [SAW_FAR_EMOTE]: { pose: (p, at, _, build) => sawingPose(p, at, -1, build) },
  [COLD_EMOTE]: { pose: thermometerPose },
  [PUSH_EMOTE]: { pose: (p, at, _, { scale, bulk }) => pushPose(p, at, at % 1.1, scale, bulk) },
  [DRILL_EMOTE]: {
    pose: (p, at, _, { scale, bulk }) => drillPose(p, at, DRILL_DEEP * Math.min(1, at / DRILL_S), at * DRILL_TURN, scale, bulk),
    tool: TOOL.auger,
  },
  [MOLKKY_EMOTE]: { pose: (p, at) => molkkyAimPose(p, at, 2, 0.5), tool: TOOL.molkkyStick },
  [KNOCK_EMOTE]: { pose: (p, at) => knockPose(p, at, at), tool: TOOL.mallet },
  [SHOVEL_EMOTE]: { pose: (p, at, _, { scale, bulk }) => shovelPose(p, (at / STROKE_S) % 1, scale, bulk) },
  [LADLE_EMOTE]: { pose: ladlePose },
  [TIN_OUT_EMOTE]: { pose: tinOutPose },
  [ANGEL_EMOTE]: { pose: angelPose },
  [PIN_EMOTE]: { pose: pinPose },
};

const sawingPose = (p: Pose, at: number, side: 1 | -1, { scale, bulk }: Build): number =>
  sawPose(p, at, sawSlide(performance.now() / 1000), side, CUT_TOP + GRIP_UP - 0.08, scale, bulk);

const isShown = (id: number): boolean => id in POSES || emoteDef(id) !== null;

/** Whether somebody is seen doing something. An id from a newer version of the game says nothing: they stand or walk as usual. */
export function isEmoting(flags: number): boolean {
  const id = emoteFromBits(flags);
  return id !== 0 && (isShown(id) || loadOfEmote(id) !== null);
}

export function applyEmote(p: Pose, id: number, at: number, cup = false, aimPitch = 0, rate = 14, build = AVERAGE): number {
  const shared = POSES[id];
  if (shared) return shared.pose(p, at, rate, build);
  const def = emoteDef(id);
  if (!def) return 14;
  if (p.fistR === CARRY_FIST) p.fistR = 0;
  switch (id) {
    case 1:
      return wavePose(p, at);
    case 2:
      return pointPose(p, at, aimPitch);
    case 3:
      return humppaPose(p, at);
    case 4:
      return cheerPose(p, at);
    case 5:
      return facepalmPose(p, at);
    case 6:
      return shrugPose(p, at);
    case 7:
      return toastPose(p, at, cup);
    case SIX_SEVEN_EMOTE:
      return sixSevenPose(p, at);
    case 8:
      return wormPose(p, at, def.dur);
  }
  return 14;
}

const remoteEm = new Map<number, { id: number; t0: number; said: number; seen: number; threw: number; tool: number }>();

/** Seconds another player has been doing `id`, or -1 when they are not. */
export function remoteEmoteFor(playerId: number, id: number, now = performance.now() / 1000): number {
  const e = remoteEm.get(playerId);
  return e?.id === id ? now - e.t0 : -1;
}
/** The TOOL a friend holds in the activity they are seen at. */
export const toolInHand = (playerId: number): number => remoteEm.get(playerId)?.tool ?? 0;
export const emoteEvents: { onRemote: ((playerId: number, emote: number) => void) | null } = { onRemote: null };

export function remoteEmote(playerId: number, flags: number, p: Pose, rate: number, cup: boolean, now = performance.now() / 1000, build = AVERAGE): number {
  const id = emoteFromBits(flags);
  let e = remoteEm.get(playerId);
  if (!id || !isShown(id)) {
    if (!e) return rate;
    if (e.id === MOLKKY_EMOTE && now - e.seen < MOLKKY_SWING_S) e.threw = now;
    e.id = e.tool = 0;
    const at = now - e.threw;
    return at < MOLKKY_SWING_S ? molkkyThrowPose(p, now, 2, at) : rate;
  }
  if (!e) remoteEm.set(playerId, (e = { id: 0, t0: now, said: 0, seen: now, threw: -Infinity, tool: 0 }));
  if (e.id !== id) {
    e.id = id;
    e.t0 = now;
    if (now - e.said > 1.5) {
      e.said = now;
      emoteEvents.onRemote?.(playerId, id);
    }
  }
  e.seen = now;
  e.tool = 0;
  if (isListening(flags, "walk")) return listenPose(p, now - e.t0);
  e.tool = POSES[id]?.tool ?? 0;
  return applyEmote(p, id, now - e.t0, cup, 0.1, rate, build);
}
