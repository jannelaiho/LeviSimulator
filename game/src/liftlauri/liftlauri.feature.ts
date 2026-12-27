import { defineFeature } from "../features/context";
import { TALKING_VILLAGER_ENABLED } from "../flags";
import { PRIORITY, registerAction } from "../player/actions";
import { LiftLauri } from "./lauri";

declare module "../features/context" {
  interface Handles {
    liftlauri: LiftLauri;
  }
}

export default defineFeature(
  "liftlauri",
  TALKING_VILLAGER_ENABLED && {
    after: ["events", "net"],
    mount(ctx) {
      const lauri = new LiftLauri(ctx);
      ctx.onDispose(
        registerAction({
          id: "liftlauri:talk",
          priority: PRIORITY.vehicle + 12,
          blocks: true,
          label: (s) => lauri.label(s),
          at: () => lauri.spot,
          run: (s) => lauri.use(s),
        }),
      );
      ctx.onFrame("afterNpcs", (f) => {
        if (f.playing) lauri.update(f.paused ? 0 : f.dt, f.state);
        else lauri.hide();
      });
      ctx.onDispose(() => lauri.dispose());
      ctx.debug("liftlauri", lauri);
      return lauri;
    },
  },
);
