/**
 * What vehicles do to people and things they hit (src/drive/impacts.ts), and the hits other players report.
 * Runs right after the vehicles move.
 */
import { defineFeature } from "../features/context";
import { Impacts } from "./impacts";

declare module "../features/context" {
  interface Handles {
    impacts: Impacts;
  }
}

export default defineFeature("impacts", {
  after: ["net", "ride"],
  mount(ctx) {
    const impacts = new Impacts({
      scene: ctx.scene,
      world: ctx.world,
      simWorld: ctx.simWorld,
      npcs: ctx.npcs,
      drive: ctx.drive,
      avatar: ctx.avatar,
      getState: ctx.state,
    });
    impacts.connectNet(ctx.get("net"));
    impacts.ride = ctx.get("ride");
    ctx.onFrame("afterVehicles", (f) => impacts.update(f.state, f.dt, f.paused));
    ctx.debug("impacts", impacts);
    return impacts;
  },
});
