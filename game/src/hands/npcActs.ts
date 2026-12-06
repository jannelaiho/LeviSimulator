/**
 * The NPC side of a hand-over with the player: the person handing you something (a bummed cigarette, the outdoor
 * bartender's drink) or taking something from you (your drink, a cigarette, a bribe) reaches out in step with you.
 * NPCs are local to each screen, so this never goes on the wire. The crowds call npcHandPose() while posing.
 */
import type { Body } from "../npc/common";
import type { Pose } from "../npc/rig";
import { clearHeld, handPose, type HandFrame } from "./pose";
import type { Act } from "./timing";

// parallel arrays, not a Map: stepped every frame, and iterating a Map allocates (only a few at a time, so indexOf is fine)
const bodies: Body[] = [];
const acts: Act[] = [];
const FRAME: HandFrame = { yaw: 0, turn: true };

/** Start `a` on NPC `b` (replaces whatever it was doing with its hands). */
export function startNpcHand(b: Body, a: Act): void {
  const i = bodies.indexOf(b);
  if (i >= 0) acts[i] = a;
  else {
    bodies.push(b);
    acts.push(a);
  }
}

/** Advance every NPC hand action (once per frame). */
export function stepNpcHands(dt: number): void {
  for (let i = bodies.length - 1; i >= 0; i--) {
    const a = acts[i];
    a.t += dt;
    if (a.t >= a.dur || bodies[i].fight) {
      // swap-remove: order does not matter
      const last = bodies.length - 1;
      bodies[i] = bodies[last];
      acts[i] = acts[last];
      bodies.length = last;
      acts.length = last;
    }
  }
}

/** Layer NPC `b`'s hand action on its pose. True when it did (the caller clears the channels after drawing). */
export function npcHandPose(b: Body, p: Pose): boolean {
  if (!bodies.length) return false;
  const i = bodies.indexOf(b);
  if (i < 0) return false;
  FRAME.yaw = b.yaw;
  handPose(p, acts[i], FRAME);
  return true;
}

export { clearHeld };

/** tests / debug: how many NPCs are mid hand-over */
export const npcHandCount = (): number => bodies.length;
