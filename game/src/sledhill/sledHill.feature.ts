import { defineFeature } from "../features/context";
import { SledHill } from "./index";

declare module "../features/context" {
  interface Handles {
    sledHill: SledHill;
  }
}

export default defineFeature("sledHill", {
  after: ["net", "ride", "tours", "conga", "minigames"],
  mount(ctx) {
    const ride = ctx.get("ride");
    const tours = ctx.get("tours");
    const conga = ctx.get("conga");
    const minigames = ctx.get("minigames");
    const sledHill = new SledHill({
      scene: ctx.scene,
      world: ctx.world,
      simWorld: ctx.simWorld,
      npcs: ctx.npcs,
      net: ctx.get("net"),
      avatar: ctx.avatar,
      commands: ctx.commands,
      getState: ctx.state,
      toast: (text, kind = "info", life) => ctx.toast(text, kind, life),
      busy: () => !!ride?.riding || !!tours?.riding || conga.active || !!ctx.state().shotski?.run || !!minigames.current,
    });
    ctx.onTick("afterStep", (t) => sledHill.tick(t.state, t.dt));
    ctx.onFrame("beforeAvatar", (f) => sledHill.frame(ctx.avatar.root, f.pos, f.paused ? 0 : f.dt), { after: ["ride"] });
    ctx.debug("sled", sledHill);
    return sledHill;
  },
});
