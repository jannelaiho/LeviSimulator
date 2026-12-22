import { defineFeature } from "../features/context";
import { Unstuck } from "../sim/unstuck";

export default defineFeature("unstuck", {
  mount(ctx) {
    const unstuck = new Unstuck();
    ctx.onTick("afterStep", (t) => {
      unstuck.tick(t.state, t.input, ctx.simWorld, t.dt);
    });
  },
});
