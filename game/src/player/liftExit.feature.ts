import { defineFeature } from "../features/context";
import { LiftExitGlue } from "./liftExit";

declare module "../features/context" {
  interface Handles {
    liftExit: LiftExitGlue;
  }
}

export default defineFeature("liftExit", {
  after: ["police"],
  mount(ctx) {
    const { scene, simWorld, npcs, world } = ctx;
    const liftExit = new LiftExitGlue({ scene, simWorld, npcs, stands: world.liftStands, getState: ctx.state });
    ctx.onFrame("afterVehicles", (f) => liftExit.update(f.dt, f.paused));
    return liftExit;
  },
});
