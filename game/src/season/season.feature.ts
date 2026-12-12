/**
 * The season on the streets (src/season/mount.ts): Christmas decorations, New Year fireworks, weather effects.
 * Published as "season" for the happenings that read its stars and its fireworks stand.
 */
import { defineFeature } from "../features/context";
import { mountSeasonWx, type SeasonWx } from "./mount";

declare module "../features/context" {
  interface Handles {
    season: SeasonWx;
  }
}

export default defineFeature("season", {
  after: ["events", "skiHire", "wheels", "hands", "net"],
  mount(ctx) {
    const events = ctx.get("events");
    const season = mountSeasonWx({
      scene: ctx.scene,
      world: ctx.world,
      places: events.rules.P,
      extras: ctx.npcs.extras as ((c: unknown) => void)[],
      achieve: (s, k) => events.rules.achieve(s, k),
      replan: () => events.rules.clearPlans(),
      wheels: ctx.get("wheels"),
      hands: ctx.get("hands").local,
      net: ctx.get("net"),
    });
    const canvas = ctx.renderer.domElement;
    ctx.onFrame("sky", (f) => {
      const still = f.paused || !f.playing;
      season.update(still ? 0 : f.dt, f.state, ctx.camera, canvas.height, still);
    });
    return season;
  },
});
