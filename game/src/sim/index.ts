/** Simulation entry point: fixed-timestep step function. No three.js. */
import { applyCommand } from "./commands";
import { stepCrashed, stepLift, stepSki, stepWalk } from "./physics";
import { stepBlackout, tickStats } from "./stats";
import type { Command, SimInput, SimState, SimWorld } from "./types";

export * from "./types";
export { newState, serialize, deserialize, clockString, day, hourOfDay, TICK } from "./state";
export { ITEMS, venueMenu } from "./items";
export { BLACKOUT_FADE, BLACKOUT_TOTAL } from "./stats";

/** Advance one fixed step (dt = TICK). Commands are applied first. */
export function step(s: SimState, input: SimInput, commands: Command[], w: SimWorld, dt: number): void {
  for (const c of commands) applyCommand(s, c, w);
  const p = s.player;
  const sub = p.mode === "lift" && p.fastForward ? 5 : 1;
  for (let i = 0; i < sub; i++) {
    if (s.blackout) stepBlackout(s, w, dt);
    else {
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
          break;
      }
    }
    tickStats(s, w, dt);
  }
}
