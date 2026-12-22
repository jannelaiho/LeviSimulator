import { defineFeature } from "../features/context";

export default defineFeature("keepGoing", {
  mount(ctx) {
    let mode = "";
    let out = false;
    ctx.onTick("beforeStep", ({ state }) => {
      const dark = !!state.blackout;
      if (state.player.mode === mode && dark === out) return;
      mode = state.player.mode;
      out = dark;
      ctx.controls.stopGoing();
    });
  },
});
