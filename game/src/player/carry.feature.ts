import { defineFeature } from "../features/context";
import { CarryView } from "./carry";

declare module "../features/context" {
  interface Handles {
    carry: CarryView;
  }
}

export default defineFeature("carry", {
  mount(ctx) {
    const carry = new CarryView(ctx.scene, ctx.world, ctx.avatar);
    ctx.onFrame("player", (f) => carry.update(f.state, f.dt, f.clock));
    ctx.debug("carry", carry);
    return carry;
  },
});
