/**
 * Personal bests and the online score boards (src/scores): the Kunniataulu phone app, the "took your #1" nudges
 * and the records other systems read (the daily goals, the achievements).
 */
import { defineFeature } from "../features/context";
import { Scores } from "./index";

declare module "../features/context" {
  interface Handles {
    scores: Scores;
  }
}

export default defineFeature("scores", {
  after: ["net", "profiles", "phone"],
  mount(ctx) {
    const profiles = ctx.get("profiles");
    const scores = new Scores({
      net: ctx.get("net"),
      toast: (text, kind = "info") => ctx.toast(text, kind),
      char: () => profiles.playing,
      charIds: () => profiles.store.list.map((c) => c.id),
    });
    profiles.carry("pb", { read: (id) => scores.store.peekPb(id), write: (id, v) => scores.store.adoptPb(id, v) });
    ctx.get("phone").scoresApp = scores.phoneApp();
    ctx.onFrame("afterVehicles", (f) => scores.update(f.paused ? 0 : f.dt, f.state, f.active));
    return scores;
  },
});
