/**
 * The narikka: hand in and collect your jacket at a club's coat check (src/player/coatCheck.ts, sim/coat.ts),
 * the jacketless look on the wire, jackets on the rack and the ticket / freezing lines on the HUD.
 */
import { defineFeature } from "../features/context";
import type { Look } from "../npc/rig";
import { CoatGlue } from "./coatCheck";

export default defineFeature("coat", {
  // after pee: its lines are appended to the top-left HUD panel, whose order follows mount order
  after: ["interiors", "net", "pee"],
  mount(ctx) {
    const coat = new CoatGlue({
      interiors: ctx.get("interiors"),
      net: ctx.get("net"),
      hudRoot: ctx.hud.root,
      getState: ctx.state,
      push: ctx.push,
      avatarLook: () => (ctx.avatar as unknown as { look?: Look }).look,
    });
    ctx.onFrame("afterRemotes", (f) => coat.update(f.paused ? 0 : f.dt), { after: ["pee"] });
    ctx.debug("coat", coat);
  },
});
