import { defineFeature } from "../features/context";
import { XcGlue } from "./xc";

export default defineFeature("xc", {
  after: ["shotski"],
  mount(ctx) {
    const xc = new XcGlue({ world: ctx.world, npcs: ctx.npcs, avatar: ctx.avatar, getState: ctx.state, hudRoot: ctx.hud.root });
    ctx.onFrame("pose", (f) => xc.update(f.dt));
    ctx.onPisteName((s) => xc.trailPiste(s));
    ctx.debug("xc", xc);
  },
});
