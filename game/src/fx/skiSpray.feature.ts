import { defineFeature } from "../features/context";
import { SkiSpray } from "./skiSpray";
import { vehicleAir } from "./vehicleAir";

export default defineFeature("skiSpray", {
  mount(ctx) {
    const spray = new SkiSpray(ctx.scene, (x, z) => ctx.world.heightAt(x, z));
    vehicleAir.spray = spray;
    const canvas = ctx.renderer.domElement;
    ctx.onFrame("afterRemotes", (f) => spray.update(f.paused || !f.playing ? 0 : f.dt, f.state, ctx.camera, canvas.height), {
      after: ["tracks"],
    });
  },
});
