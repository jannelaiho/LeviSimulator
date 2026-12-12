/**
 * The conga line (src/player/conga.ts): joining and leading the line through the village. Published as "conga"
 * for the busy checks and the key handler in main.ts that still routes keys to it.
 */
import { defineFeature } from "../features/context";
import { CongaGlue } from "./conga";

declare module "../features/context" {
  interface Handles {
    conga: CongaGlue;
  }
}

// "minigames" and "shotski" are listed for registration order: the conga's context actions come after theirs.
export default defineFeature("conga", {
  after: ["net", "interiors", "wheels", "minigames", "shotski"],
  mount(ctx) {
    const conga = new CongaGlue({
      world: ctx.world,
      npcs: ctx.npcs,
      net: ctx.get("net"),
      avatar: ctx.avatar,
      interiors: ctx.get("interiors"),
      commands: ctx.commands,
      getState: ctx.state,
      hudRoot: ctx.hud.root,
      wheels: ctx.get("wheels"),
      toast: (text, kind = "info") => ctx.toast(text, kind),
    });
    ctx.onTick("steer", (t) => conga.steer(t.state, t.input));
    ctx.onFrame("afterRemotes", (f) => conga.update(f.paused ? 0 : f.dt, f.state));
    ctx.onFrame("late", (f) => conga.late(f.dt, ctx.camera), { after: ["shotski"] });
    ctx.debug("conga", conga);
    return conga;
  },
});
