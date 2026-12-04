/** Simulation entry point: fixed-timestep step function. No three.js. */
import { applyCommand } from "./commands";
import { stepCrashed, stepInside, stepLift, stepSki, stepWalk } from "./physics";
import { stepBlackout, tickStats } from "./stats";
import { stepDrive, tickDrive } from "./vehicle";
import { stepBrawl } from "./brawl";
import { tickCarry } from "./carry";
import { tickParty } from "./party";
import { stepIce, tickIce } from "./ice";
import type { Command, SimInput, SimState, SimWorld } from "./types";

export * from "./types";
export { newState, serialize, deserialize, clockString, day, hourOfDay, TICK } from "./state";
export { ITEMS, venueMenu } from "./items";
export { BLACKOUT_FADE, BLACKOUT_TOTAL } from "./stats";
export { carryOf, reachable, groundLabel, drinkName, SIPS, type CarryState, type GroundItem } from "./carry";
export { partyOf, sweet, type PartyState } from "./party";
export { iceOf, SWIM_LIMIT, type IceState } from "./ice";
export { POLICE_HEAT, type BrawlState, type SwingKind } from "./brawl";

/** Advance one fixed step (dt = TICK). Commands are applied first. */
export function step(s: SimState, input: SimInput, commands: Command[], w: SimWorld, dt: number): void {
  for (const c of commands) applyCommand(s, c, w);
  const p = s.player;
  const sub = p.mode === "lift" && p.fastForward ? 5 : 1;
  for (let i = 0; i < sub; i++) {
    const stunned = stepBrawl(s, w, dt); // brawls: swings, knockdowns, heat, putka
    const swimming = stepIce(s, input, w, dt); // in a hole in the lake ice (sim/ice.ts)
    if (s.blackout) stepBlackout(s, w, dt);
    else if (!stunned && !swimming) {
      switch (p.mode) {
        case "walk":
          stepWalk(s, input, w, dt);
          break;
        case "ski":
          stepSki(s, input, w, dt);
          break;
        case "lift":
          stepLift(s, w, dt);
          break;
        case "crashed":
          stepCrashed(s, w, dt);
          break;
        case "inside":
          stepInside(s, input, w, dt);
          break;
        case "drive":
          stepDrive(s, input, w, dt);
          break;
      }
    }
    tickStats(s, w, dt);
    tickDrive(s, input, w, dt);
    tickCarry(s, w, dt);
    tickParty(s, w, dt);
    tickIce(s, input, w, dt);
    // No cold, no tiredness: keep it fun. (The fields stay for old saves and code that reads them.)
    s.stats.energy = 100;
    s.stats.warmth = 100;
    if (p.butt && p.mode !== "ski") p.butt = false;
  }
  if (s.interior && p.mode !== "inside") s.interior = null; // blackouts / teleports drop you outside
}
