import { defineFeature } from "../features/context";
import { Encounters } from "./glue";

declare module "../features/context" {
  interface Handles {
    encounters: Encounters;
  }
}

export default defineFeature("encounters", {
  mount(ctx) {
    const enc = new Encounters({ world: ctx.world, npcs: ctx.npcs });
    ctx.onFrame("player", (f) => enc.update(f.dt, f.state, f.paused || !f.playing));
    ctx.debug("encounters", enc);
    ctx.onDispose(enc.dispose);
    return enc;
  },
});
