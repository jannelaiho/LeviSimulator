import { defineFeature } from "../features/context";
import { Breath } from "./breath";

export default defineFeature("breath", {
  after: ["skiSpray"],
  mount(ctx) {
    const breath = new Breath(ctx.scene);
    ctx.debug("breath", { puff: () => breath.exhale(ctx.state().player, 0.3, 1) });
    const canvas = ctx.renderer.domElement;
    ctx.onFrame("afterRemotes", (f) => breath.update(f.paused || !f.playing ? 0 : f.dt, f.state, ctx.camera, canvas.height), { after: ["skiSpray"] });
  },
});
