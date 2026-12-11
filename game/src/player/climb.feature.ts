/**
 * Climbing onto tour buses and police vans, and the heat it brings (src/player/climb.ts). The climbable tops
 * are refreshed on every sim step, before step() reads them.
 */
import { defineFeature } from "../features/context";
import { ClimbGlue } from "./climb";

export default defineFeature("climb", {
  mount(ctx) {
    const climb = new ClimbGlue({ world: ctx.world, npcs: ctx.npcs, getState: ctx.state, push: ctx.push });
    ctx.onTick("beforeStep", (t) => climb.update(t.dt));
  },
});
