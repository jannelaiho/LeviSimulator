import { defineFeature } from "../features/context";

export default defineFeature("keepGoing", {
  mount(ctx) {
    let mode = "";
    let out = false;
    ctx.onTick("beforeStep", ({ state }) => {
      const p = state.player;
      const { latches } = ctx.controls;
      latches.skiing = p.mode === "ski" && !p.butt && !state.stats.xcSkis;
      latches.tick(!p.grounded || !!p.jumpCharge);
      const dark = !!state.blackout;
      if (state.player.mode === mode && dark === out) return;
      mode = state.player.mode;
      out = dark;
      ctx.controls.stopGoing();
    });
  },
});
