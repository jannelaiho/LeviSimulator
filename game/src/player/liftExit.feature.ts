import { defineFeature } from "../features/context";
import { LiftExitGlue } from "./liftExit";

export default defineFeature("liftExit", {
  after: ["police"],
  mount(ctx) {
    const liftExit = new LiftExitGlue({ scene: ctx.scene, simWorld: ctx.simWorld, npcs: ctx.npcs, getState: ctx.state });
    ctx.onFrame("afterVehicles", (f) => liftExit.update(f.dt, f.paused));
  },
});
