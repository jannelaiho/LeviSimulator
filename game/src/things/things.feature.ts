import { defineFeature } from "../features/context";
import { ThingsGlue } from "./index";

declare module "../features/context" {
  interface Handles {
    things: ThingsGlue | null;
  }
}

export default defineFeature("things", {
  after: ["events", "footKnock", "net"],
  mount(ctx) {
    const events = ctx.get("events");
    const things = new ThingsGlue({
      scene: ctx.scene,
      world: ctx.world,
      hudRoot: ctx.hud.root,
      commands: ctx.commands,
      getState: ctx.state,
      toast: ctx.toast,
      choice: ctx.ui.choice,
      net: ctx.get("net"),
      openMap: () => ctx.ui.toggleMap(true),
      happenings: (now) => events.rules.around(now),
    });
    ctx.onFrame("beforeAvatar", (f) => things.update(f.paused ? 0 : f.dt, f.state, f.playing && !f.paused));
    ctx.debugGlobal("__leviThings", things);
    return things;
  },
});
