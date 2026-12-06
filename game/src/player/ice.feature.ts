/**
 * Lake ice (src/player/ice.ts): thin ice, cracks, holes and sinking vehicles. Its prompt replaces the whole
 * prompt line outdoors while there is something to say about the ice underfoot.
 */
import { defineFeature } from "../features/context";
import { IceView } from "./ice";

export default defineFeature("ice", {
  mount(ctx) {
    const ice = new IceView(ctx.scene, ctx.world);
    ctx.onPromptOverride((s) => (s.interior ? null : ice.prompt(s)));
    ctx.onFrame("beforeDrive", (f) => ice.update(f.state, f.paused ? 0 : f.dt, f.clock, ctx.avatar.root));
    ctx.debug("ice", ice);
  },
});
