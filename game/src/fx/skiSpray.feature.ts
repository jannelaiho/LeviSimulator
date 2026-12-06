/**
 * Snow spray off ski edges, landing puffs and dust at speed (src/fx/skiSpray.ts).
 */
import { defineFeature } from "../features/context";
import { SkiSpray } from "./skiSpray";

export default defineFeature("skiSpray", {
  mount(ctx) {
    const spray = new SkiSpray(ctx.scene, (x, z) => ctx.world.heightAt(x, z));
    const canvas = ctx.renderer.domElement;
    ctx.onFrame("afterRemotes", (f) => spray.update(f.paused || !f.playing ? 0 : f.dt, f.state, ctx.camera, canvas.height), {
      after: ["tracks"],
    });
  },
});
