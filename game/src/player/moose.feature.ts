/**
 * Moose encounters (src/npc/moose.ts, src/player/mooseGlue.ts). Hears the horn after the bears do.
 */
import { defineFeature } from "../features/context";
import { MooseGlue } from "./mooseGlue";

declare module "../features/context" {
  interface Handles {
    moose: MooseGlue;
  }
}

export default defineFeature("moose", {
  after: ["bear", "wheels", "brawl"],
  mount(ctx) {
    const wheels = ctx.get("wheels");
    const brawl = ctx.get("brawl");
    const moose = new MooseGlue({
      npcs: ctx.npcs,
      drive: ctx.drive,
      getState: ctx.state,
      emote: () => wheels.emote,
      down: () => brawl.down,
      toast: ctx.toast,
    });
    ctx.debug("moose", moose);
    return moose;
  },
});
