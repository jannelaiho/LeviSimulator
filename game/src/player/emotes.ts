/**
 * Emotes: eight comedic poses / animations layered on a character's pose (local avatar, remote players,
 * indoors and out). Pure pose math + the wire encoding + a per-remote tracker; the input / wheel / bubble
 * glue lives in src/player/wheels.ts.
 *
 * Wire: the emote id (1..EMOTES.length, 0 = none) rides in WireState.flags bits EMOTE_SHIFT.. (see
 * src/net/protocol.ts). Receivers see it start / stop with the sender's state; late joiners see a dance too.
 */
import type { Pose } from "../npc/rig";
import { EMOTE_MASK, EMOTE_SHIFT } from "../net/protocol";
import { TOURS_ENABLED } from "../flags";
import { TOUR_MUSH_EMOTE, TOUR_SEAT_EMOTE, tourEmotePose } from "../tours/pose"; // (tours) wire-only ids 13 / 14: on a dog sled, a passenger on a tour

export interface EmoteDef {
  id: number;
  name: string;
  icon: string;
  /** seconds; 0 = loops until you move */
  dur: number;
  /** speech-bubble lines (one picked at random) */
  say?: string[];
  /** nearby NPCs answer with one of these */
  reply?: string[];
}

/** Slot order on the wheel (clockwise from the top). id = index + 1. */
export const EMOTES: EmoteDef[] = [
  {
    id: 1,
    name: "Moi!",
    icon: "👋",
    dur: 2.4,
    say: ["Moi!", "Moi moi!", "Terve!", "Heippa!", "Moikka!"],
    reply: ["Moi!", "Moi moi!", "Terve terve.", "…moi.", "Päivää!"],
  },
  { id: 2, name: "Point", icon: "👉", dur: 2.6, say: ["Katso! Tuolla!", "Over there!", "THAT one."] },
  {
    id: 3,
    name: "Humppa",
    icon: "🕺",
    dur: 0,
    say: ["Humppa!", "Jenkka time!", "Hum-pa-pa, hum-pa-pa!"],
    reply: ["Oho, humppaa!", "Not at this hour…", "Go go go!", "*claps off-beat*"],
  },
  { id: 4, name: "Jee!", icon: "✊", dur: 2.4, say: ["JEE!", "Hyvä!", "YES!", "Mahtavaa!"], reply: ["Jee!", "Hyvä hyvä!"] },
  { id: 5, name: "Facepalm", icon: "🤦", dur: 2.6, say: ["Voi ei…", "Voi että.", "Why am I like this."] },
  { id: 6, name: "Shrug", icon: "🤷", dur: 2.2, say: ["Emmä tiiä.", "No niin.", "¯\\_(ツ)_/¯"] },
  {
    id: 7,
    name: "Kippis!",
    icon: "🍻",
    dur: 2.8,
    say: ["Kippis!", "Kippis kaikille!", "Skål! …I mean, kippis!"],
    reply: ["Kippis!", "Kippis!", "Hölökyn kölökyn!"],
  },
  { id: 8, name: "The Worm", icon: "🐛", dur: 4.2, say: ["Katsokaa tätä!", "Hold my lonkero."] },
];
export const EMOTE_COUNT = EMOTES.length;
/** (pee) wire-only emote id (not on the wheel): going for a pee (src/player/pee.ts) */
export const PEE_EMOTE = 9;
/** (police) wire-only emote id: cuffed / being booked (src/player/police.ts), so other players see it */
export const CUFF_EMOTE = 10;
/** (conga) wire-only emote ids: in a conga line (hands on the shoulders in front) / leading one (arms up) (src/player/conga.ts) */
export const CONGA_EMOTE = 11;
export const CONGA_HEAD_EMOTE = 12;
/** (conga) beats per second of the shared conga clock (wall clock, so every client kicks together) */
export const CONGA_BPS = 2.2;
/** (conga) the shared conga beat: kicks land on odd beats (1, 3, 5…), left leg then right */
export const congaBeat = (nowMs = congaClock.now()): number => ((nowMs % 3_600_000) / 1000) * CONGA_BPS; // (congamusic) server clock when online
/** (congamusic) the clock the conga beat (and its tune, audio/congaMusic.ts) runs on: the server clock online (player/conga.ts sets it) */
export const congaClock = { now: (): number => Date.now() };

/**
 * (conga) Conga step on top of a walk / idle pose: hands on the shoulders of the one in front (the head waves
 * both arms instead), a hip sway, and a kick out to the side on every other beat. Returns the smoothing rate.
 */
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

/**
 * (police) Cuffed: hands go up for a moment ("OK OK!"), then behind the back; head down, a sheepish nod now
 * and then. at = seconds since it started. Legs are left to the walk / idle pose (the escort walk shows).
 */
export function cuffPose(p: Pose, at: number): number {
  if (at < 0.7) {
    // hands up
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

/**
 * (pee) Standing, feet apart, hands together in front at hip height, a small sway; head down, then a
 * thoughtful look at the sky. at = seconds since it started. Returns the smoothing rate.
 */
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
  p.shL = p.shR = 0.18 * k;
  p.armOutL = p.armOutR = 0.04;
  p.elbowL = p.elbowR = 0.15 + 0.6 * k;
  p.twistL = p.twistR = 0.9 * k;
  p.cup = false;
  p.headPitch = at < 2.2 ? 0.3 * k : -0.25;
  p.headYaw = at < 2.2 ? 0 : 0.2 * Math.sin(at * 0.7);
  p.rootRoll = 0.025 * Math.sin(at * 1.3);
  p.rootPitch = 0;
  p.expr = 0;
  return 8;
}
/**
 * (pee) The pee dance (bursting, standing still / in a WC queue): knees together, weight shifting foot to
 * foot, hands clasped low in front, glancing about. at = seconds (any running clock). Returns the smoothing rate.
 */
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
export const emoteDef = (id: number): EmoteDef | null => EMOTES[id - 1] ?? null;

export const emoteToBits = (id: number): number => (id & 15) << EMOTE_SHIFT;
export const emoteFromBits = (flags: number): number => (flags & EMOTE_MASK) >>> EMOTE_SHIFT;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Layer emote `id` onto pose p (already filled with an idle / standing pose).
 * at = seconds since the emote started, cup = holding a drink, aimPitch = camera pitch for pointing (+ = down).
 * Returns the pose smoothing rate to use.
 */
export function applyEmote(p: Pose, id: number, at: number, cup = false, aimPitch = 0): number {
  if (id === PEE_EMOTE) return peePose(p, at); // (pee)
  if (id === CUFF_EMOTE) return cuffPose(p, at); // (police)
  if (id === CONGA_EMOTE || id === CONGA_HEAD_EMOTE) return congaPose(p, id === CONGA_HEAD_EMOTE); // (conga)
  if (TOURS_ENABLED && (id === TOUR_MUSH_EMOTE || id === TOUR_SEAT_EMOTE)) return tourEmotePose(p, id, at); // (tours)
  const def = emoteDef(id);
  if (!def) return 14;
  // ease out of one-shots during the last 0.3 s (the caller's smoothing does the rest)
  switch (id) {
    case 1: {
      // wave: right arm up and out, forearm swinging; big grin
      p.shR = 2.55;
      p.armOutR = 0.45 + 0.18 * Math.sin(at * 9);
      p.elbowR = 0.55 + 0.4 * Math.sin(at * 9 + 0.6);
      p.twistR = 0.2;
      p.headYaw = 0;
      p.headPitch = -0.08;
      p.torsoRoll = -0.06;
      p.expr = at < 0.9 ? 1 : 2;
      return 16;
    }
    case 2: {
      // point straight ahead (the avatar was turned to face where the camera looks)
      const k = smooth(clamp(at * 3, 0, 1));
      p.shR = 1.55 - clamp(aimPitch * 0.7, -0.5, 0.8) * k;
      p.elbowR = 0.04;
      p.armOutR = 0.04;
      p.twistR = 0;
      p.torsoYaw = -0.15 * k;
      p.torsoPitch = 0.06;
      p.headPitch = clamp(aimPitch * 0.4, -0.3, 0.4);
      p.headYaw = 0;
      // the other hand on the hip, very sure of itself
      p.shL = -0.3;
      p.armOutL = 0.6;
      p.elbowL = 1.7;
      p.twistL = 1.3;
      p.expr = 1;
      return 14;
    }
    case 3: {
      // humppa: bouncy two-step holding an invisible partner, the odd spin of the hips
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
      // left hand out to the partner, right arm round their (imaginary) waist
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
    case 4: {
      // fist pump ×3, then both arms up in a V
      if (at < 1.5) {
        const pump = Math.max(0, Math.sin(at * Math.PI * 4));
        p.shR = 1.7 + pump * 1.0;
        p.elbowR = 2.0 - pump * 1.6;
        p.armOutR = 0.25;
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
    case 5: {
      // facepalm: right hand to the forehead, head down, slow shake
      const k = smooth(clamp(at * 3, 0, 1));
      p.shR = 1.45 * k;
      p.elbowR = 0.2 + 2.15 * k;
      p.armOutR = 0.12;
      p.twistR = 0.35 * k;
      p.headPitch = 0.35 * k;
      p.headYaw = Math.sin(at * 5) * 0.18 * k;
      p.torsoPitch = 0.18 * k;
      p.shL = 0.02;
      p.armOutL = 0.06;
      p.elbowL = 0.1;
      p.crouch = 0.03;
      return 12;
    }
    case 6: {
      // shrug: palms up and out, head tilted, a little bounce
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
    case 7: {
      // Kippis!: drink (or fist) raised high, then a swig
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
        p.shR = 1.3;
        p.elbowR = 2.3;
        p.armOutR = 0.1;
        p.headPitch = -0.45;
        p.expr = 0;
      }
      p.shL = -0.3;
      p.armOutL = 0.6;
      p.elbowL = 1.7;
      p.twistL = 1.3;
      return 14;
    }
    case 8: {
      // the worm: belly-flop into the snow and ripple along it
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
      if (at > def.dur - 0.5) {
        // back up on the feet
        const k = clamp((def.dur - at) / 0.5, 0, 1);
        p.rootPitch *= k;
        p.rootY *= k;
      }
      return 14;
    }
  }
  return 14;
}

/** Per remote player: when did its current emote start? (fresh = it just started this frame) */
const remoteEm = new Map<number, { id: number; t0: number; said: number }>();
/** Hooks for the glue (bubbles when a remote player starts an emote). */
export const emoteEvents: { onRemote: ((playerId: number, emote: number) => void) | null } = { onRemote: null };

/**
 * Apply a remote player's emote (from its wire flags) to its pose. Returns the smoothing rate, or `rate`
 * unchanged when it isn't emoting. `now` in seconds.
 */
export function remoteEmote(playerId: number, flags: number, p: Pose, rate: number, cup: boolean, now = performance.now() / 1000): number {
  const id = emoteFromBits(flags);
  let e = remoteEm.get(playerId);
  if (
    !id ||
    (!emoteDef(id) &&
      id !== PEE_EMOTE &&
      id !== CUFF_EMOTE &&
      id !== CONGA_EMOTE &&
      id !== CONGA_HEAD_EMOTE &&
      !(TOURS_ENABLED && (id === TOUR_MUSH_EMOTE || id === TOUR_SEAT_EMOTE)))
  ) {
    // (tours)
    if (e) e.id = 0;
    return rate;
  }
  if (!e) remoteEm.set(playerId, (e = { id: 0, t0: now, said: 0 }));
  if (e.id !== id) {
    e.id = id;
    e.t0 = now;
    if (now - e.said > 1.5) {
      e.said = now;
      emoteEvents.onRemote?.(playerId, id);
    }
  }
  return applyEmote(p, id, now - e.t0, cup, 0.1);
}
