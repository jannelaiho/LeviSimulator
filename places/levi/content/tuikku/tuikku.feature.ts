import { defineFeature } from "../../../../game/src/features/context";
import { mountTuikkuLife } from "./life";

export default defineFeature("tuikku", {
  after: ["season"],
  mount(ctx) {
    const life = mountTuikkuLife({ world: ctx.world, extras: ctx.npcs.extras });
    if (life) ctx.onFrame("sky", (f) => life.update(f.dt, f.state), { after: ["season"] });
  },
});
