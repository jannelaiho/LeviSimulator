/**
 * Things to find around the world (src/loot): spots seeded by room and day, pickups, pockets and the found weapons.
 * Published as "loot" for the debug handle and the features that read what lies around.
 */
import { defineFeature } from "../features/context";
import { LootGlue } from "./index";

declare module "../features/context" {
  interface Handles {
    loot: LootGlue;
  }
}

// "skiHire" is listed only for its position: the context actions of equal priority tie in registration order,
// and the loot pickups have always registered after the ski hire counter.
export default defineFeature("loot", {
  after: ["crime", "wheels", "net", "worldClock", "skiHire"],
  mount(ctx) {
    const worldClock = ctx.get("worldClock");
    const loot = new LootGlue({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      avatar: ctx.avatar,
      crime: ctx.get("crime"),
      rig: ctx.rig,
      net: ctx.get("net"),
      wheels: ctx.get("wheels"),
      commands: ctx.commands,
      getState: ctx.state,
      toast: (text) => ctx.toast(text, "info"),
      dayShift: () => worldClock.dayShift,
    });
    ctx.onFrame("player", (f) => loot.update(f.dt, f.paused));
    ctx.debug("loot", loot);
    return loot;
  },
});
