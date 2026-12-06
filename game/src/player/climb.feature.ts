/**
 * Climbing onto tour buses and police vans, and the heat it brings (src/player/climb.ts). The climbable tops
 * are refreshed on every sim step, before step() reads them.
 */
import { defineFeature } from "../features/context";
import { ClimbGlue } from "./climb";
import { CLIMB_ENABLED } from "../flags";

export default defineFeature(
  "climb",
  CLIMB_ENABLED && {
    mount(ctx) {
      const climb = new ClimbGlue({ world: ctx.world, npcs: ctx.npcs, getState: ctx.state, push: ctx.push });
      ctx.onTick("beforeStep", (t) => climb.update(t.dt));
    },
  },
);
