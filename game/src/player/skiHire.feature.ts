/**
 * Ski hire and the ski stash: renting and returning skis at the counters, the rack, and the phone's ski app
 * (src/player/skiHire.ts). Its counter picks join the shop menu through counterExtras.
 */
import { defineFeature } from "../features/context";
import { addCounterExtra } from "../ui/counterExtras";
import { SkiHire } from "./skiHire";

declare module "../features/context" {
  interface Handles {
    skiHire: SkiHire;
  }
}

export default defineFeature("skiHire", {
  after: ["net", "interiors", "events", "phone"],
  mount(ctx) {
    const skiHire = new SkiHire({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      net: ctx.get("net"),
      interiors: ctx.get("interiors"),
      events: ctx.get("events"),
      commands: ctx.commands,
      getState: ctx.state,
      toast: (text, kind = "info") => ctx.toast(text, kind),
      openCounter: (title, idle, line, rows, keep) => ctx.ui.openCounter(title, idle, line, rows, keep),
    });
    ctx.get("phone").skiApp = skiHire.phoneApp();
    ctx.onDispose(addCounterExtra({ rows: () => [], pick: (e) => skiHire.onPick(e) }));
    ctx.onFrame("afterNpcs", (f) => skiHire.update(f.paused || !f.playing ? 0 : f.dt));
    ctx.debug("skiHire", skiHire);
    ctx.debugGlobal("__leviSkis", skiHire);
    return skiHire;
  },
});
