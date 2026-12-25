import { CHEST_LOAD, LOAD, type Load, TOOL } from "../npc/loads";
import type { HandPose, Pose } from "../npc/rig";
import { TORSO_Y } from "../npc/skeleton";
import { rideArmIK } from "./ridePose";

/** Second-page emote ids: what a friend is seen carrying on foot. */
export const LOAD_EMOTE: Readonly<Record<Load, number>> = { pizzas: 24, groceries: 25, skiBag: 26 };
export const loadOfEmote = (id: number): Load | null => (id === 24 ? "pizzas" : id === 25 ? "groceries" : id === 26 ? "skiBag" : null);

/** the bent elbow's twist would lean the drill away from the body */
const AUGER_UPRIGHT = -0.17;
/** the mallet lies forward from a low hand and tips back over the shoulder with a raised one */
const MALLET_AHEAD = -1.35;
const MALLET_BACK = 0.6;
const MALLET_LOW = 1.45;
const MALLET_HIGH = 2.65;
const BAG_FIST = 0.9;
const PALM_FIST = 0.25;
const UNDER_BOXES = { x: 0.13, y: CHEST_LOAD.y - 0.11, z: CHEST_LOAD.z + 0.07 };

export const rightTaken = (p: Pose): boolean => p.cup || p.phone || p.skis === 2 || p.boardCarry || p.fistR > 0.8;

function underBoxes(p: Pose, side: number, x: number, bulk: number): void {
  const { y, z } = UNDER_BOXES;
  const c = Math.cos(p.torsoPitch);
  const s = Math.sin(p.torsoPitch);
  rideArmIK(p, side, side * x, TORSO_Y + y * c + z * s, z * c - y * s, bulk);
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
    underBoxes(p, -1, alone ? 0.02 : UNDER_BOXES.x, bulk);
    p.fistL = PALM_FIST;
    if (!alone) {
      underBoxes(p, 1, UNDER_BOXES.x, bulk);
      p.fistR = PALM_FIST;
    }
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
  h.heldL = code === TOOL.auger;
  h.heldTilt = h.heldL ? AUGER_UPRIGHT : 0;
  if (code !== TOOL.mallet) return;
  const up = Math.min(1, Math.max(0, (p.shR - MALLET_LOW) / (MALLET_HIGH - MALLET_LOW)));
  h.heldTilt = MALLET_AHEAD + (MALLET_BACK - MALLET_AHEAD) * up;
  p.fistR = BAG_FIST;
}
