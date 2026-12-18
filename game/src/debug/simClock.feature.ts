import { defineFeature } from "../features/context";
import type { SimState } from "../sim";
import { TICK } from "../sim/state";

export interface SimClock {
  ticks: number;
  readonly dt: number;
  probes: ((s: SimState) => void)[];
}

export default defineFeature("simClock", {
  mount(ctx) {
    if (!ctx.debugOn) return;
    const clock: SimClock = { ticks: 0, dt: TICK, probes: [] };
    ctx.onTick("beforeStep", (t) => {
      clock.ticks++;
      const probes = clock.probes;
      for (let i = probes.length - 1; i >= 0; i--) {
        try {
          probes[i](t.state);
        } catch (e) {
          console.warn("simClock: a probe threw and was removed", e);
          probes.splice(i, 1);
        }
      }
    });
    ctx.debug("simClock", clock);
  },
});
