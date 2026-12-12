/**
 * Throwing what is in the hand (src/player/throwables.ts): the wind-up on R, the arc, and other players' throws.
 * Published as "throws" for the key handler, the touch controls and the snowball fight.
 */
import { defineFeature } from "../features/context";
import { ThrowGlue } from "./throwables";

// "hunt" is listed only for hook order: the throw update has always run after the hunting update.
export default defineFeature("throws", {
  after: ["interiors", "crime", "net"],
  mount(ctx) {
    const throws = new ThrowGlue({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      avatar: ctx.avatar,
      interiors: ctx.get("interiors"),
      crime: ctx.get("crime"),
      rig: ctx.rig,
      commands: ctx.commands,
      getState: ctx.state,
      toast: (text, kind = "info") => ctx.toast(text, kind),
    });
    throws.connectNet(ctx.get("net"));
    ctx.onFrame("player", (f) => throws.update(f.dt, f.paused), { after: ["hunt"] });
    ctx.debugGlobal("__leviThrow", throws);
    return throws;
  },
});
