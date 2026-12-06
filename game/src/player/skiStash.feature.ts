/**
 * Stashed skis (src/player/skiStash.ts): the rack or planted pair, E to take them, the map marker and the
 * relay to other players. Wraps net.onQuest.
 */
import { defineFeature } from "../features/context";
import { SkiStashView } from "./skiStash";

export default defineFeature("skiStash", {
  // registers its E action right after the ski hire's: equal priorities tie in registration order
  after: ["skiHire", "net"],
  mount(ctx) {
    const stash = new SkiStashView({ scene: ctx.scene, world: ctx.world, net: ctx.get("net"), getState: ctx.state });
    ctx.onFrame("beforeNet", (f) => stash.update(f.paused || !f.playing ? 0 : f.dt));
  },
});
