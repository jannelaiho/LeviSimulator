import { defineFeature } from "../features/context";
import { ForestGlue } from "./forestGlue";

declare module "../features/context" {
  interface Handles {
    forest: ForestGlue;
  }
}

export default defineFeature("forest", {
  after: ["moose", "wheels", "tracks"],
  mount(ctx) {
    const wheels = ctx.get("wheels");
    const tracks = ctx.get("tracks");
    const forest = new ForestGlue({
      npcs: ctx.npcs,
      drive: ctx.drive,
      getState: ctx.state,
      emote: () => wheels.emote,
      toast: ctx.toast,
      print: (x, z, fx, fz, s) => tracks.paw(x, z, fx, fz, s),
      lastShot: () => ctx.maybe("phone")?.camera.lastShot ?? null,
    });
    ctx.debug("forest", forest);
    return forest;
  },
});
