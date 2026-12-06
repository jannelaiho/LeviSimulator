/**
 * People around the Tuikku panorama restaurant: skiers at the rack, the deck, the terrace (src/tuikku/life.ts).
 * Drawn through the NPC extras after the season's actors.
 */
import { defineFeature } from "../features/context";
import { TUIKKU_ENABLED } from "../flags";
import { mountTuikkuLife } from "./life";

export default defineFeature(
  "tuikku",
  TUIKKU_ENABLED && {
    after: ["season"],
    mount(ctx) {
      const life = mountTuikkuLife({ world: ctx.world, extras: ctx.npcs.extras as unknown as ((c: unknown) => void)[] });
      if (life) ctx.onFrame("sky", (f) => life.update(f.dt, f.state), { after: ["season"] });
    },
  },
);
