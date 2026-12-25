import { CHEST_LOAD, LOAD, type Load, TOOL } from "../npc/loads";
import type { HandPose, Pose } from "../npc/rig";
import { chestArmIK } from "./ridePose";

/** Second-page emote ids: what a friend is seen carrying on foot. */
export const LOAD_EMOTE: Readonly<Record<Load, number>> = { pizzas: 24, groceries: 25, skiBag: 26 };
export const loadOfEmote = (id: number): Load | null => (id === 24 ? "pizzas" : id === 25 ? "groceries" : id === 26 ? "skiBag" : null);

/** the mallet lies forward from a low hand and tips back over the shoulder with a raised one */
const MALLET_AHEAD = -1.35;
const MALLET_BACK = 0.6;
const MALLET_LOW = 1.45;
const MALLET_HIGH = 2.65;
const BAG_FIST = 0.9;
const PALM_FIST = 0.25;
/** how far out an arm with a cup is held to pass beside the boxes */
const CUP_BESIDE_BOXES = 0.5;
/** where a palm carries the boxes: out from the middle, up and forward from the waist */
const TWO_PALMS = { x: 0.16, y: CHEST_LOAD.y - 0.1, z: CHEST_LOAD.z + 0.11 };
const ONE_PALM = { x: 0.08, y: CHEST_LOAD.y - 0.09, z: CHEST_LOAD.z + 0.12 };

export const rightTaken = (p: Pose): boolean => p.cup || p.phone || p.skis === 2 || p.boardCarry || p.fistR > 0.8;

function underBoxes(p: Pose, side: number, at: typeof TWO_PALMS, bulk: number): void {
  chestArmIK(p, side, side * at.x, at.y, at.z, bulk);
}

function hang(p: Pose, left: boolean, out: number): void {
  if (left) {
    p.shL *= 0.3;
    p.elbowL = 0.1;
    p.armOutL = out;
    p.twistL = 0;
    p.fistL = BAG_FIST;
  } else {
    p.shR *= 0.3;
    p.elbowR = 0.1;
    p.armOutR = out;
    p.twistR = 0;
    p.fistR = BAG_FIST;
  }
}

/** Lays the arms of somebody walking round what they carry, and returns the code to hold. The left hand takes it all when the right one is busy. */
export function loadPose(p: Pose, load: Load, bulk: number): number {
  const alone = rightTaken(p);
  if (load === "pizzas") {
    p.torsoPitch -= 0.06;
    underBoxes(p, -1, alone ? ONE_PALM : TWO_PALMS, bulk);
    p.fistL = PALM_FIST;
    if (!alone) {
      underBoxes(p, 1, TWO_PALMS, bulk);
      p.fistR = PALM_FIST;
    } else if (p.cup) p.armOutR = Math.max(p.armOutR, CUP_BESIDE_BOXES);
    return LOAD.pizzas;
  }
  if (load === "skiBag") {
    hang(p, true, 0.2);
    p.torsoRoll += 0.08;
    if (!alone) p.armOutR += 0.12;
    return LOAD.skiBag;
  }
  hang(p, true, 0.19);
  if (alone) return LOAD.groceriesLeft;
  hang(p, false, 0.19);
  return LOAD.groceries;
}

/** Puts what is carried in the hands, unless they hold something else at the moment, such as a drink on its way to the mouth. */
export function holdLoad(p: Pose, code: number): void {
  const h = p as HandPose;
  if (!code || h.held) return;
  h.held = code;
  h.heldL = true;
  h.heldTilt = 0;
}

export function holdTool(p: Pose, code: number): void {
  const h = p as HandPose;
  h.held = code;
  h.heldL = false;
  h.heldTilt = 0;
  if (code !== TOOL.mallet) return;
  const up = Math.min(1, Math.max(0, (p.shR - MALLET_LOW) / (MALLET_HIGH - MALLET_LOW)));
  h.heldTilt = MALLET_AHEAD + (MALLET_BACK - MALLET_AHEAD) * up;
  p.fistR = BAG_FIST;
}
