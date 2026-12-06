/**
 * Peeing in the snow (src/player/pee.ts): the E action, steam and yellow snow, the pee dance, the contest, and
 * the pose other players see. Wraps net.emoteBits and avatar.emote after the emote wheel, and net.onQuest
 * after the quests; the police glue wraps them after this.
 */
import { defineFeature } from "../features/context";
import { PeeGlue } from "./pee";

export default defineFeature("pee", {
  after: ["net", "quests", "wheels", "interiors"],
  mount(ctx) {
    const pee = new PeeGlue({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      net: ctx.get("net"),
      getState: ctx.state,
      avatar: ctx.avatar,
      interiors: ctx.get("interiors"),
      push: ctx.push,
      wheels: ctx.get("wheels"),
      toast: (text) => ctx.toast(text, "info"),
    });
    ctx.onFrame("afterRemotes", (f) => pee.update(f.paused ? 0 : f.dt, f.state), { after: ["banks"] });
    ctx.debug("pee", pee);
  },
});
