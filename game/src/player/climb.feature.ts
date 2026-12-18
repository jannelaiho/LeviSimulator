import { defineFeature } from "../features/context";
import { ClimbGlue } from "./climb";

export default defineFeature("climb", {
  mount(ctx) {
    const climb = new ClimbGlue({ world: ctx.world, npcs: ctx.npcs, getState: ctx.state, push: ctx.push });
    ctx.onTick("beforeStep", (t) => climb.update(t.dt));
  },
});
