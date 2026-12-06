/**
 * Cigarettes: bumming one off a smoker (src/player/bum.ts, sim/bum.ts) and the NPC smokers' glowing tips and
 * puffs (src/npc/smoking.ts). Published as "bum" for the social extras, which give cigarettes through it.
 */
import { defineFeature } from "../features/context";
import { isSmoker, SmokeFx, smokeBudget, smokeClock, smokeForce, smokingPose } from "../npc/smoking";
import { quality } from "../render/quality";
import { hourOfDay } from "../sim";
import { Bum } from "./bum";

declare module "../features/context" {
  interface Handles {
    bum: Bum;
  }
}

/** Share of NPC smokers lit by hour: most in the dark morning and evening, few around midday. */
function smokerShare(hour: number): number {
  if (hour < 9 || hour > 15) return 1;
  if (hour < 10 || hour > 14) return 0.5;
  return 0.15;
}

export default defineFeature("bum", {
  // registers its E actions right after the built-in ones: equal priorities tie in registration order
  after: ["keys"],
  mount(ctx) {
    const bum = new Bum({ world: ctx.world, npcs: ctx.npcs });
    const smoke = new SmokeFx(ctx.scene);
    ctx.onFrame("player", (f) => bum.update(f.dt, f.state, f.paused));
    ctx.onFrame("afterNpcs", (f) => smoke.update(f.paused ? 0 : f.dt, smokerShare(hourOfDay(f.state)), quality.tier, f.paused));
    ctx.debugGlobal("__leviBum", bum);
    ctx.debugGlobal("__leviSmoke", { isSmoker, smokingPose, smokeBudget, smokeClock, force: smokeForce, fx: smoke });
    return bum;
  },
});
