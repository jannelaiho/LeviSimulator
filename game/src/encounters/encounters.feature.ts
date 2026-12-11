/**
 * Street encounters: now and then a passer-by in the village comes up with a small ask (src/encounters/glue.ts,
 * outcomes in sim.ts). Published as "encounters"; debug: window.__levi.encounters (force(state, kind?) starts one).
 */
import { defineFeature } from "../features/context";
import { ENCOUNTERS_ENABLED } from "../flags";
import { Encounters } from "./glue";

declare module "../features/context" {
  interface Handles {
    encounters: Encounters;
  }
}

export default defineFeature(
  "encounters",
  ENCOUNTERS_ENABLED && {
    mount(ctx) {
      const enc = new Encounters({ world: ctx.world, npcs: ctx.npcs });
      ctx.onFrame("player", (f) => enc.update(f.dt, f.state, f.paused || !f.playing));
      ctx.debug("encounters", enc);
      ctx.onDispose(enc.dispose);
      return enc;
    },
  },
);
