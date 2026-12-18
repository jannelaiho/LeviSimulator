import { defineFeature } from "../features/context";
import { CoatGlue } from "./coatCheck";

export default defineFeature("coat", {
  after: ["interiors", "net", "pee"],
  mount(ctx) {
    const coat = new CoatGlue({
      interiors: ctx.get("interiors"),
      net: ctx.get("net"),
      hudRoot: ctx.hud.root,
      getState: ctx.state,
      push: ctx.push,
      avatarLook: () => ctx.avatar.look,
    });
    ctx.onFrame("afterRemotes", (f) => coat.update(f.paused ? 0 : f.dt), { after: ["pee"] });
    ctx.debug("coat", coat);
  },
});
