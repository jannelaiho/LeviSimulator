import { defineFeature } from "../features/context";
import { vehicleAir } from "./vehicleAir";

export default defineFeature("vehicleAir", {
  after: ["breath"],
  mount(ctx) {
    vehicleAir.mount(ctx.scene);
    const canvas = ctx.renderer.domElement;
    ctx.onFrame("afterRemotes", (f) => vehicleAir.update(f.paused || !f.playing ? 0 : f.dt, ctx.camera, canvas.height, !!f.state.interior), {
      after: ["breath"],
    });
  },
});
