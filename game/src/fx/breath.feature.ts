import { defineFeature } from "../features/context";
import { Breath } from "./breath";

declare module "../features/context" {
  interface Handles {
    breath: Breath;
  }
}

export default defineFeature("breath", {
  after: ["skiSpray", "net"],
  mount(ctx) {
    const breath = new Breath(ctx.scene);
    const net = ctx.get("net");
    const canvas = ctx.renderer.domElement;
    ctx.debug("breath", {
      puff: () => breath.exhale(ctx.state().player.x, ctx.state().player.y + 1.5, ctx.state().player.z, ctx.state().player.yaw, 0, 0, 0.3, 1),
    });
    ctx.onFrame("afterRemotes", (f) => breath.update(f.paused || !f.playing ? 0 : f.dt, f.state, ctx.camera, canvas.height, net.remotes.map.values()), {
      after: ["skiSpray"],
    });
    return breath;
  },
});
