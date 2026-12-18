import { defineFeature } from "../features/context";
import { BearGlue } from "./bearGlue";

declare module "../features/context" {
  interface Handles {
    bear: BearGlue;
  }
}

export default defineFeature("bear", {
  after: ["wheels", "brawl", "police"],
  mount(ctx) {
    const wheels = ctx.get("wheels");
    const brawl = ctx.get("brawl");
    const bear = new BearGlue({
      npcs: ctx.npcs,
      drive: ctx.drive,
      getState: ctx.state,
      emote: () => wheels.emote,
      down: () => brawl.down,
      toast: ctx.toast,
    });
    ctx.debug("bear", bear);
    return bear;
  },
});
