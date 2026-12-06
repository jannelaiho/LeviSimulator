/**
 * The sim's own clock for tests (window.__levi.simClock): a count of fixed sim steps that only ever goes up, and
 * probes that run on every step. A test waits on sim time instead of wall time, so a machine too busy to keep up
 * with real time slows the test down instead of failing it. Published only in dev builds and with ?debug.
 */
import { defineFeature } from "../features/context";
import type { SimState } from "../sim";
import { TICK } from "../sim/state";

/** What tests see as window.__levi.simClock. */
export interface SimClock {
  /** fixed sim steps run since the page loaded (never reset, also not by a new trip) */
  ticks: number;
  /** seconds of sim time per step */
  readonly dt: number;
  /**
   * Functions run on every step, before it: a test records what happens step by step, so nothing that lasts only
   * a few steps is missed between two drawn frames. A probe that throws is removed.
   */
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
