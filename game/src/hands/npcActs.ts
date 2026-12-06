/**
 * The NPC side of a hand-over with the player: the person handing you something (a bummed cigarette, the outdoor
 * bartender's drink) or taking something from you (your drink, a cigarette, a bribe) reaches out in step with you.
 * NPCs are local to each screen, so this never goes on the wire. The crowds call npcHandPose() while posing.
 */
import type { Body } from "../npc/common";
import type { Pose } from "../npc/rig";
import { clearHeld, handPose, type HandFrame } from "./pose";
import type { Act } from "./timing";

const acts = new Map<Body, Act>();
const FRAME: HandFrame = { yaw: 0, turn: true };

/** Start `a` on NPC `b` (replaces whatever it was doing with its hands). */
export function startNpcHand(b: Body, a: Act): void {
  acts.set(b, a);
}

/** Advance every NPC hand action (once per frame). */
export function stepNpcHands(dt: number): void {
  if (!acts.size) return;
  for (const [b, a] of acts) {
    a.t += dt;
    if (a.t >= a.dur || b.fight) acts.delete(b);
  }
}

/** Layer NPC `b`'s hand action on its pose. True when it did (the caller clears the channels after drawing). */
export function npcHandPose(b: Body, p: Pose): boolean {
  if (!acts.size) return false;
  const a = acts.get(b);
  if (!a) return false;
  FRAME.yaw = b.yaw;
  handPose(p, a, FRAME);
  return true;
}

export { clearHeld };

/** tests / debug: how many NPCs are mid hand-over */
export const npcHandCount = (): number => acts.size;
