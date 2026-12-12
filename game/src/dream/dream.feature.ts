/**
 * The blackout dream's look and lines (src/dream/view.ts; the dream itself is src/sim/dream.ts). Published as
 * "dream"; debug: window.__levi.dream (start() drops the walking player into a dream now; view is the look).
 */
import { defineFeature } from "../features/context";
import { BLACKOUT_DREAM_ENABLED } from "../flags";
import { BLACKOUT_FADE } from "../sim";
import { startDream, tickDream } from "../sim/dream";
import { DreamView } from "./view";

declare module "../features/context" {
  interface Handles {
    dream: DreamView;
  }
}

export default defineFeature(
  "dream",
  BLACKOUT_DREAM_ENABLED && {
    after: ["net"],
    mount(ctx) {
      const net = ctx.get("net");
      const view = new DreamView({ scene: ctx.scene, heightAt: (x, z) => ctx.world.heightAt(x, z) }, () => net.remotes.root);
      ctx.onTick("beforeStep", (t) => tickDream(t.state, t.input, ctx.simWorld, t.dt));
      ctx.onFrame("sky", (f) => view.frame(f.state));
      ctx.onFrame("afterNpcs", () => view.hideCrowd(ctx.npcs.root));
      ctx.onPromptOverride((s) => view.prompt(s));
      ctx.debug("dream", {
        view,
        start: () => {
          const s = ctx.state();
          s.blackout = { t: BLACKOUT_FADE, applied: false, dream: startDream(s, ctx.simWorld) };
          return s.blackout.dream;
        },
      });
      ctx.onDispose(view.dispose);
      return view;
    },
  },
);
