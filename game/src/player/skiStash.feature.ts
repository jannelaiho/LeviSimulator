import { defineFeature } from "../features/context";
import { SkiStashView } from "./skiStash";

export default defineFeature("skiStash", {
  after: ["skiHire", "net"],
  mount(ctx) {
    const stash = new SkiStashView({ scene: ctx.scene, world: ctx.world, net: ctx.get("net"), getState: ctx.state });
    ctx.onFrame("beforeNet", (f) => stash.update(f.paused || !f.playing ? 0 : f.dt));
  },
});
