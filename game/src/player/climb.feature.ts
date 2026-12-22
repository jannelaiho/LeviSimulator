import { defineFeature } from "../features/context";
import { remoteFooting } from "../net/remotes";
import { ClimbGlue } from "./climb";

export default defineFeature("climb", {
  mount(ctx) {
    const climb = new ClimbGlue({ world: ctx.world, npcs: ctx.npcs, getState: ctx.state, push: ctx.push });
    remoteFooting.onVehicle = climb.onVehicle;
    ctx.onTick("beforeStep", (t) => climb.update(t.dt));
  },
});
