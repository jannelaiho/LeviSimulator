import { FISH_ORDER, FISH_SEE_M } from "../minigames/molkkyWire";
import { FISHNET_QID } from "../net/protocol";
import { FINDS } from "./finds";
import type { Spot } from "./place";
import type { NetItem } from "./simTypes";

const SAME_NET_M = 5;

export interface LiftMessage {
  op: "mark" | "done";
  qid: typeof FISHNET_QID;
  data: number[];
}

export function liftMessage(item: NetItem, at: Spot): LiftMessage {
  const spot = [Math.round(at.x * 100), Math.round(at.z * 100)];
  if ("find" in item) return { op: "mark", qid: FISHNET_QID, data: [...spot, FINDS.findIndex((f) => f.id === item.find)] };
  return { op: "done", qid: FISHNET_QID, data: [...spot, FISH_ORDER.indexOf(item.fish.sp), Math.round(item.fish.kg * 1000)] };
}

/** What a friend lifted, or null when it is not from the net at `net`, is out of sight of `me`, or is not known to this version. */
export function heardLift(op: string, data: readonly unknown[], net: Spot, me: Spot): NetItem | null {
  const [xCm, zCm, what, grams] = data;
  if (typeof xCm !== "number" || typeof zCm !== "number" || typeof what !== "number") return null;
  if (Math.hypot(xCm / 100 - net.x, zCm / 100 - net.z) > SAME_NET_M) return null;
  if (Math.hypot(me.x - net.x, me.z - net.z) > FISH_SEE_M) return null;
  if (op === "mark") {
    const find = FINDS[what];
    return find ? { find: find.id } : null;
  }
  const sp = FISH_ORDER[what];
  return op === "done" && sp && typeof grams === "number" && grams > 0 ? { fish: { sp, kg: grams / 1000 } } : null;
}
