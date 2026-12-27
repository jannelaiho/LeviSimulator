import * as THREE from "three";
import { mats } from "./buildKit";
import { GeoBag } from "./geo";
import { smooth01 } from "../math.ts";
import { HELD_MIC, HELD_STICKS, resetPose, type HandPose, type Look, type Pose } from "../npc/rig";
import { recast } from "../npc/body/cast";
import { floorToChest, reachChest, reachFloor } from "../npc/reach";
import { shirtLook } from "../npc/shirt";
import { newBodyFrame, placeFigure } from "../npc/skeleton";
import { chance, groove, onStep } from "./dance";

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

export const DRUM_SEAT = 0.5;
/** What the drummer's own floor is above the one the drums are measured from. */
const RISER = 0.05;
/** Metres the drummer sits behind their spot. */
export const DRUM_BACK = 0.08;
/** Where the sticks land, in metres to the right of the drummer's spot, over the floor of the stage and ahead of the spot. */
export const DRUMS = {
  snare: [-0.2, 0.77, 0.43],
  ride: [0.52, 0.98, 0.45],
  tomR: [0.2, 0.88, 0.72],
  tomL: [-0.28, 0.86, 0.74],
  floor: [0.52, 0.68, 0.24],
} as const;
export const KEYS_UP = 0.92;
export const KEYS_AHEAD = 0.33;

/** The middle of the guitar's body and how steeply its neck climbs, on the chest of the player. */
const GUITAR = { x: 0.08, y: 0.02, z: -0.225, tilt: 0.42 };
const STICK = 0.3;

/** Dressed for the hot lamps, and standing straight enough that the hands find the instrument. */
export const stageLook = (look: Look): Look => recast({ ...shirtLook(look), scale: 1, stoop: 0 }, { slump: 0, leanBack: 0, wide: 0, belly: 0, stance: 0 });

/** Holds a microphone to the mouth, or out to the crowd with `up` 1; the free hand talks along. */
export function singPose(p: Pose, steps: number, seed: number, up: number, bulk = 1): Pose {
  resetPose(p);
  groove(p, steps, 0.05, 0.03);
  const verse = Math.floor(steps / 8);
  const into = smooth01(steps / 8 - verse > 0.9 ? (steps / 8 - verse - 0.9) * 10 : 0);
  p.torsoPitch = 0.03 + 0.04 * onStep(steps / 4);
  p.headPitch = -0.16 + 0.06 * onStep(steps / 2) - up * 0.1;
  p.headYaw = Math.sin(steps * 0.21 + seed) * 0.18;
  reachChest(p, false, mix(0.03, 0.16, up), mix(0.545, 0.62, up), mix(-0.25, -0.52, up), 0.9, bulk);
  const x = mix(gesture(seed, verse, 0), gesture(seed, verse + 1, 0), into);
  const y = mix(gesture(seed, verse, 1), gesture(seed, verse + 1, 1), into);
  const z = mix(gesture(seed, verse, 2), gesture(seed, verse + 1, 2), into);
  const beat = onStep(steps) * 0.03;
  reachChest(p, true, mix(x, -0.24, up) - round(up), mix(y, 0.66, up) - beat, mix(z, -0.12, up), 0.35, bulk);
  p.fistR = 0.85;
  p.expr = up > 0.5 ? 0 : onStep(steps * 0.5 + 0.2) > 0.3 ? 1 : 0;
  const hand = p as HandPose;
  hand.held = HELD_MIC;
  hand.heldL = false;
  hand.heldTilt = mix(0.75, -0.9, up);
  return p;
}
const GESTURES = [
  [-0.3, -0.1, -0.08],
  [-0.12, 0.27, -0.24],
  [-0.46, 0.12, -0.26],
  [-0.28, -0.02, -0.2],
  [-0.42, 0.5, -0.24],
] as const;
const gesture = (seed: number, verse: number, axis: 0 | 1 | 2): number => GESTURES[Math.floor(chance(seed, verse) * GESTURES.length)][axis];

function restingMic(p: Pose, t: number, seed: number, bulk: number): void {
  reachChest(p, false, 0.12, 0.3, -0.27, 0.8, bulk);
  reachChest(p, true, -0.36, 0.2 + Math.sin(t * 1.9 + seed) * 0.08, -0.24, 0.3, bulk);
  p.fistR = 0.85;
  const hand = p as HandPose;
  hand.held = HELD_MIC;
  hand.heldL = false;
  hand.heldTilt = 0.35;
}

function guitarHands(p: Pose, steps: number, seed: number, bass: boolean, playing: boolean, bulk: number): void {
  const chord = Math.floor(steps / 2);
  const slide = smooth01((steps / 2 - chord) * 6);
  const near = bass ? 0.42 : 0.34,
    span = bass ? 0.14 : 0.1;
  const neck = near + span * mix(chance(seed, chord - 1), chance(seed, chord), slide);
  reachChest(p, true, GUITAR.x - neck * Math.cos(GUITAR.tilt), GUITAR.y + neck * Math.sin(GUITAR.tilt) - 0.03, GUITAR.z - 0.005, 0.5, bulk);
  const strum = playing ? Math.sin(steps * Math.PI * (bass ? 2 : 4)) * (bass ? 0.02 : 0.06) : -0.05;
  reachChest(p, false, GUITAR.x + 0.06, GUITAR.y + strum, GUITAR.z - 0.07, 0.75, bulk);
  p.fistL = 0.6;
  p.fistR = 0.55;
}

type Drum = readonly [number, number, number];
/** Brings the tip of a stick over a drum: `lift` metres up, on its way to the next one with `k`. */
function strike(p: Pose, left: boolean, from: Drum, to: Drum, k: number, lift: number, bulk: number): void {
  const x = mix(from[0], to[0], k),
    y = mix(from[1], to[1], k),
    ahead = mix(from[2], to[2], k);
  reachFloor(p, left, x, y - RISER + lift, lift * 0.3 - ahead - DRUM_BACK, left ? 0.25 : 0, bulk, STICK);
}

function drumPose(p: Pose, steps: number, playing: boolean, bulk: number): void {
  const hand = p as HandPose;
  hand.held = HELD_STICKS;
  p.fistL = p.fistR = 0.9;
  p.legOutL = 0.36;
  p.legOutR = 0.24;
  p.hipL = p.hipR = 1.36;
  p.kneeL = p.kneeR = 1.4;
  p.headYaw *= 0.4;
  if (!playing) {
    p.torsoPitch = 0.05;
    strike(p, true, DRUMS.snare, DRUMS.snare, 0, 0.06, bulk);
    strike(p, false, DRUMS.snare, DRUMS.floor, 0.35, 0.1, bulk);
    return;
  }
  const u = steps - Math.floor(steps / 8) * 8;
  const fill = smooth01((u - 6.1) / 0.8) * (1 - smooth01((u - 7.4) / 0.6));
  const over = smooth01((u - 7) / 0.5);
  p.torsoPitch = 0.12 + onStep(steps) * 0.04;
  p.torsoRoll = Math.cos(steps * Math.PI) * 0.03;
  p.torsoYaw = fill * mix(0.1, -0.15, over);
  p.headPitch = 0.02 + onStep(steps) * 0.18;
  p.kneeR += onStep(steps) * 0.08;
  p.kneeL += onStep(steps * 2) * 0.05;
  const eighth = Math.abs(Math.sin(steps * Math.PI * 2));
  const back = Math.abs(Math.sin((steps + 1) * (Math.PI / 2)));
  drumRight[0] = mix(DRUMS.tomR[0], DRUMS.floor[0], over);
  drumRight[1] = mix(DRUMS.tomR[1], DRUMS.floor[1], over);
  drumRight[2] = mix(DRUMS.tomR[2], DRUMS.floor[2], over);
  strike(p, false, DRUMS.ride, drumRight, fill, mix(0.1, 0.16, fill) * eighth, bulk);
  strike(
    p,
    true,
    DRUMS.snare,
    DRUMS.tomL,
    smooth01((u - 6) / 0.9) * (1 - smooth01((u - 7) / 0.9)),
    mix(0.16 * back, 0.06 * Math.abs(Math.cos(steps * Math.PI * 2)), fill),
    bulk,
  );
}
const drumRight: [number, number, number] = [0, 0, 0];

function keysPose(p: Pose, steps: number, seed: number, playing: boolean, bulk: number): void {
  p.torsoPitch = playing ? 0.2 : 0.06;
  const chord = Math.floor(steps / 4);
  const move = smooth01((steps / 4 - chord) * 8);
  for (const left of HANDS) {
    const at = mix(chance(seed, chord * 2 - (left ? 2 : 1)), chance(seed, chord * 2 + (left ? 0 : 1)), move);
    const press = playing ? 0.035 * (1 - onStep(steps * (left ? 1 : 2))) : 0.02;
    const lifted = 0.03 * Math.sin(move * Math.PI);
    reachFloor(p, left, (left ? -1 : 1) * (0.14 + at * 0.2), KEYS_UP + 0.06 + press + lifted, 0.02 - KEYS_AHEAD, 0.25, bulk);
  }
  p.fistL = p.fistR = 0.3;
  (p as HandPose).steady = 1;
}
const HANDS = [true, false] as const;

/** For act "drums" the pose is already seated, DRUM_SEAT high. */
export function bandPose(p: Pose, act: string, t: number, steps: number, seed: number, up: number, playing: boolean, bulk = 1): Pose {
  if (act === "drums") {
    drumPose(p, steps, playing, bulk);
    return p;
  }
  if (act === "mic" && playing) return singPose(p, steps, seed, up, bulk);
  resetPose(p);
  if (playing) groove(p, steps + chance(seed, 2) * 0.08, 0.035, 0.035);
  else groove(p, t * 0.35, 0.03, 0.004);
  p.headYaw = Math.sin(t * 0.33 + seed * 5) * 0.35;
  if (act === "mic") restingMic(p, t, seed, bulk);
  else if (act === "keys") keysPose(p, steps, seed, playing, bulk);
  else {
    p.torsoPitch = playing ? 0.1 - 0.22 * up : 0.02;
    p.headPitch += playing ? 0.18 - 0.4 * up : 0.05;
    guitarHands(p, steps, seed, act === "bass", playing, bulk);
  }
  return p;
}

export interface Deck {
  /** metres from the DJ's spot to the middle of the records, and from their feet up to them */
  ahead: number;
  up: number;
}
const DECK: Deck = { ahead: 0.6, up: 1.03 };
/** Metres from the DJ to the middle of the records: as far as the arms reach, so that the knees stay out of the desk. */
const DECK_REACH = 0.61;
/** Metres from the middle of a hand to the record its fingers rest on. */
const HAND_OVER = 0.1;
/** Metres a DJ stands ahead of their spot to reach the records. */
export const djStep = (deck: Deck = DECK): number => Math.max(0, deck.ahead - DECK_REACH);

/** Works the decks: a hand on a record and one on the mixer, then the headphone, then an arm for the crowd. */
export function djPose(p: Pose, steps: number, seed: number, up: number, deck: Deck = DECK, bulk = 1): Pose {
  resetPose(p);
  groove(p, steps, 0.03, 0.035);
  p.torsoPitch = 0.17 - up * 0.1;
  p.headPitch += 0.24 - up * 0.3;
  const phrase = Math.floor(steps / 8);
  const into = smooth01((steps / 8 - phrase) * 6);
  const now = chance(seed, phrase),
    was = chance(seed, phrase - 1);
  const ear = (c: number): number => (c < 0.4 ? 1 : 0);
  const listens = mix(ear(was), ear(now), into) * (1 - up);
  p.headYaw = mix(Math.sin(steps * 0.13 + seed) * 0.3, 0.12, listens);
  p.headPitch += listens * 0.08;
  const z = djStep(deck) - deck.ahead + 0.1;
  const turn = Math.sin(steps * Math.PI) * 0.03;
  const reach = mix(was, now, into);
  floorToChest(p, hand.set(mix(0.05, 0.4, reach) + turn, deck.up + HAND_OVER + 0.02 * onStep(steps), z + turn));
  const wide = mix(hand.x, RAISED.x, smooth01(up * 2.5)) + round(up);
  hand.lerp(RAISED, up).x = wide;
  reachChest(p, false, hand.x, hand.y + up * onStep(steps) * 0.08, hand.z, mix(0.3, 0, up) - Math.sin(up * Math.PI) * 1.05, bulk);
  floorToChest(p, hand.set(-0.34 - turn, deck.up + HAND_OVER, z));
  hand.lerp(EAR, listens).x -= round(listens);
  reachChest(p, true, hand.x, hand.y, hand.z, mix(0.3, 0.4, listens), bulk);
  p.fistL = 0.25 + listens * 0.3;
  p.fistR = 0.3 + up * 0.6;
  (p as HandPose).steady = 1;
  return p;
}
const hand = new THREE.Vector3();
/** Takes a hand round the shoulder and not through it. */
const round = (k: number): number => Math.sin(k * Math.PI) * 0.3;
const RAISED = new THREE.Vector3(0.3, 0.86, -0.16);
const EAR = new THREE.Vector3(-0.17, 0.62, 0.05);

const frame = newBodyFrame();
const point = new THREE.Vector3();
/** From the horn of the guitar over the left shoulder and down the back to its end, on the chest. */
const STRAP = [
  [-0.13, 0.16, -0.2],
  [-0.12, 0.42, -0.13],
  [-0.09, 0.49, 0],
  [0.05, 0.25, 0.15],
  [0.2, 0.0, 0.08],
  [0.23, -0.06, -0.2],
] as const;
const HANG = new THREE.Matrix4().makeRotationZ(-GUITAR.tilt).setPosition(GUITAR.x, GUITAR.y, GUITAR.z);

const GUITAR_COLOR = { guitar: "#c8202a", bass: "#2a5ad8" } as const;

const NECK_FROM = 0.12;
const neckLong = (kind: "guitar" | "bass"): number => (kind === "bass" ? 0.74 : 0.6);
/** Both ends of the neck, on the chest of the player. */
export const guitarNeck = (kind: "guitar" | "bass"): [THREE.Vector3, THREE.Vector3] => [
  new THREE.Vector3(-NECK_FROM, 0, 0).applyMatrix4(HANG),
  new THREE.Vector3(-NECK_FROM - neckLong(kind), 0, 0).applyMatrix4(HANG),
];

/** A guitar or bass that hangs on its player and moves with the chest. */
export class Guitar {
  readonly group: THREE.Group;

  constructor(kind: "guitar" | "bass") {
    const b = new GeoBag();
    const bass = kind === "bass";
    const color = GUITAR_COLOR[kind];
    const long = neckLong(kind);
    const wood = "#6a4122",
      steel = "#b8bcc2",
      ink = "#16161a";
    const disc = (x: number, y: number, r: number): void => b.cyl(x, y - 0.0225, 0, r, 0.045, color, 18, "solid", 1, Math.PI / 2);
    disc(0.09, 0, 0.165);
    disc(-0.09, 0.012, 0.125);
    b.boxC(0, 0, 0, 0.2, 0.2, 0.0445, color);
    b.boxC(-0.17, 0.11, 0, 0.12, 0.05, 0.04, color, "solid", 0, 0, -0.35);
    b.boxC(0.03, -0.05, -0.025, 0.2, 0.09, 0.004, "#efe8d8");
    for (const x of [-0.06, 0.03]) b.boxC(x, 0, -0.027, 0.03, 0.075, 0.012, ink);
    b.boxC(0.13, 0, -0.027, 0.025, 0.09, 0.014, steel);
    b.boxC(-NECK_FROM - long / 2, 0, -0.02, long, 0.05, 0.026, wood);
    b.boxC(-NECK_FROM - long / 2, 0, -0.035, long, 0.044, 0.004, "#2a1a12");
    b.boxC(-0.2 - long, 0.008, -0.014, 0.17, 0.075, 0.022, bass ? ink : wood);
    for (let i = 0; i < (bass ? 4 : 3); i++) b.boxC(-0.15 - long - i * 0.045, 0.056, -0.014, 0.014, 0.032, 0.014, steel);
    const back = HANG.clone().invert();
    const at = (p: readonly number[]): [number, number, number] => point.fromArray(p).applyMatrix4(back).toArray();
    for (let i = 1; i < STRAP.length; i++) b.rod(at(STRAP[i - 1]), at(STRAP[i]), 0.014, "#1b1b1f", 5);
    this.group = b.build(mats());
    for (const m of this.group.children) (m as THREE.Mesh).geometry.applyMatrix4(HANG), ((m as THREE.Mesh).frustumCulled = false);
    this.group.matrixAutoUpdate = false;
  }

  hang(x: number, y: number, z: number, yaw: number, pose: Pose, look: Look): void {
    placeFigure(frame, x, y, z, yaw, pose, look);
    this.group.matrix.copy(frame.torso);
    this.group.matrixWorldNeedsUpdate = true;
    this.group.visible = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.group.children) (m as THREE.Mesh).geometry.dispose();
  }
}
