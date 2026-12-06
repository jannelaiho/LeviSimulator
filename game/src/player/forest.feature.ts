/**
 * Forest life (src/npc/forestLife.ts, src/player/forestGlue.ts): animals, their prints in the snow, animals
 * in a Frostagram selfie. Hears the horn after the bears and the moose.
 */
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
      // the phone is built later; there is no snapshot before it exists
      lastShot: () => ctx.maybe("phone")?.lastShot ?? null,
    });
    ctx.debug("forest", forest);
    return forest;
  },
});
