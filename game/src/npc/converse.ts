import { clamp01, smooth } from "../math.ts";
import { type Arm, armsAt, setArms } from "./arms";
import type { Pose, RestPose } from "./rig";

interface Gesture {
  lead: Arm;
  other: Arm | null;
  /** how much the lead forearm marks the words */
  beat: number;
  nod: number;
}

const GESTURES: readonly (Gesture | null)[] = [
  null,
  { lead: [0.22, 1.3, 0.16, -0.15], other: null, beat: 0.22, nod: 0.05 },
  { lead: [0.34, 1.35, 0.16, 0.35], other: [0.3, 1.3, 0.16, 0.35], beat: 0.16, nod: 0.08 },
  { lead: [0.02, 1.45, 0.24, -0.6], other: [0.0, 1.4, 0.24, -0.6], beat: 0.05, nod: -0.08 },
  { lead: [0.3, 2.0, 0.12, 1.0], other: null, beat: 0.08, nod: 0.1 },
  { lead: [0.75, 0.55, 0.6, -0.3], other: null, beat: 0.1, nod: 0 },
  null,
];

/** Seconds one person holds the floor; two phrases long, so that hands are down when somebody else begins. */
const TURN_S = 5.8;
const PHRASE_S = TURN_S / 2;
const SOLO_SHARE = 0.45;
const LOOK_S = 0.45;
const MAX_HEAD = 1;
const SIDES: [Arm | null, Arm | null] = [null, null];

const hash = (a: number, b: number): number => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Which of `n` people talking together has the floor. */
function speakerAt(t: number, group: number, n: number, ago = 0): number {
  return Math.floor(hash(Math.floor(t / TURN_S) - ago, group) * n);
}

/** Whom somebody looks at: the listeners at the speaker, the speaker at one listener after another. */
function lookedAt(t: number, group: number, n: number, me: number, ago = 0): number {
  const speaker = speakerAt(t, group, n, ago);
  if (speaker !== me) return speaker;
  return (me + 1 + Math.floor(hash(Math.floor(t / TURN_S) - ago, group + 9.1) * (n - 1))) % n;
}

/** Where in a circle of `n` people somebody looks now: what `angleTo` gives for a person, eased from the one before. */
function gaze(t: number, group: number, n: number, me: number, at: readonly Placed[], from: number, x: number, z: number, yaw: number): number {
  const now = angleTo(at[from + lookedAt(t, group, n, me)], x, z, yaw);
  const k = turning(t);
  if (k >= 1) return now;
  const was = angleTo(at[from + lookedAt(t, group, n, me, 1)], x, z, yaw);
  return was + (now - was) * k;
}

export interface Placed {
  x: number;
  z: number;
}

export function angleTo(o: Placed, x: number, z: number, yaw: number): number {
  const a = Math.atan2(x - o.x, z - o.z) - yaw;
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Somebody's part in a talk among `n` people, who are `at[from]` and on; `me` counts from there. */
export function takePart(
  p: RestPose,
  t: number,
  group: number,
  at: readonly Placed[],
  from: number,
  n: number,
  me: number,
  yaw: number,
  seed: number,
  seated = false,
): void {
  if (n < 2) return;
  const here = at[from + me];
  lookAside(p, gaze(t, group, n, me, at, from, here.x, here.z, yaw));
  if (speakerAt(t, group, n) === me) speak(p, t, seed, seated);
  else listen(p, t, seed);
}

/** 0 to 1 over the first moments of a turn, while heads go from the one before to the one now. */
const turning = (t: number): number => smooth(clamp01((t - Math.floor(t / TURN_S) * TURN_S) / LOOK_S));

/** Turns the head, and a little of the back, by an angle from straight ahead. */
export function lookAside(p: Pose, angle: number): void {
  const a = Math.max(-MAX_HEAD, Math.min(MAX_HEAD, angle));
  p.torsoYaw += a * 0.25;
  p.headYaw = a * 0.75 + p.headYaw * 0.12;
}

function moveArm(p: Pose, left: boolean, to: Arm, k: number, beat: number): void {
  SIDES[0] = left ? to : null;
  SIDES[1] = left ? null : to;
  setArms(p, SIDES, k);
  if (left) {
    p.elbowL += beat;
    p.fistL *= 1 - k;
  } else {
    p.elbowR += beat;
    p.fistR *= 1 - k;
  }
}

const SEATED_LIFT = 0.35;
const RAISED: [number, number, number, number] = [0, 0, 0, 0];
function above(a: Arm, lift: number): Arm {
  RAISED[0] = a[0] + lift;
  RAISED[1] = a[1] + lift * 0.4;
  RAISED[2] = a[2];
  RAISED[3] = a[3];
  return RAISED;
}

/** Words with now and then a movement of the hands, over whatever pose the arms are in; a full right hand stays still. */
export function speak(p: RestPose, t: number, seed: number, seated = false): void {
  const phrase = Math.floor(t / PHRASE_S);
  const at = t - phrase * PHRASE_S;
  const g = GESTURES[Math.floor(hash(phrase, seed) * GESTURES.length)];
  if (Math.sin(t * 9.3 + seed * 3) > 0.1 && Math.sin(t * 2.3 + seed) > -0.7) p.expr = 1;
  const stress = Math.max(0, Math.sin(t * 6.1 + seed)) ** 2;
  p.headPitch += stress * 0.05;
  if (!g) return;
  const k = smooth(clamp01(at / 0.45)) * smooth(clamp01((PHRASE_S - 0.15 - at) / 0.65));
  const full = p.cup || p.phone || p.skis === 2;
  const left = full || hash(phrase, seed + 4.7) < 0.42;
  const lift = seated ? SEATED_LIFT : 0;
  const free = !!p.rest && Math.abs(armsAt(p) - (p.restArms ?? 0)) < 1e-3;
  moveArm(p, left, above(g.lead, lift), k, -stress * g.beat * k);
  if (g.other && !full) moveArm(p, !left, above(g.other, lift), k, -stress * g.beat * k * 0.7);
  p.headPitch += g.nod * k;
  if (!free) return;
  p.rest = Math.min(p.rest!, 1 - k);
  p.restArms = armsAt(p);
}

export function listen(p: Pose, t: number, seed: number): void {
  const at = t * 0.21 + seed * 1.7;
  const u = (at - Math.floor(at)) / 0.21;
  if (u < 1.1 && hash(Math.floor(at), seed) < 0.7) p.headPitch += Math.sin((u / 1.1) * Math.PI * 2) ** 2 * 0.14;
}

/** Somebody in company whose friends are not known: speaks a part of the time. */
export function chat(p: RestPose, t: number, seed: number): void {
  if (hash(Math.floor(t / TURN_S), seed) < SOLO_SHARE) speak(p, t, seed);
  else listen(p, t, seed);
}
