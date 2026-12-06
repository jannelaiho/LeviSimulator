/**
 * Cross-country skiing (src/player/xc.ts): the poling pose, the course HUD, the kota, NPC XC skiers, and the
 * trail name on the HUD when off the downhill pistes.
 */
import { defineFeature } from "../features/context";
import { XC_ENABLED } from "../flags";
import { XcGlue } from "./xc";

export default defineFeature(
  "xc",
  XC_ENABLED && {
    // registers its E actions and HUD where it always did, after the shot ski: equal priorities tie in order
    after: ["shotski"],
    mount(ctx) {
      const xc = new XcGlue({ world: ctx.world, npcs: ctx.npcs, avatar: ctx.avatar, getState: ctx.state, hudRoot: ctx.hud.root });
      ctx.onFrame("pose", (f) => xc.update(f.dt));
      ctx.onPisteName((s) => xc.trailPiste(s));
      ctx.debug("xc", xc);
    },
  },
);
