import { defineFeature } from "../features/context";
import { KnotTalk } from "./knots";
import type { Spot } from "./layoutTypes";

export default defineFeature("knots", {
  after: ["interiors"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    const talk = new KnotTalk<Spot>({
      bathers: () => interiors.lifeView.activeSpots.filter((q) => q.act === "sauna"),
      say: (from, text) => interiors.sayFrom(from, "Sauna-goer", text),
      leave: (who) => interiors.sendOut(who),
      tell: (text) => ctx.toast(text, "info"),
    });
    interiors.knotsHook = { label: () => talk.label, use: (p) => talk.look(p) };
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.paused) talk.update(f.dt, interiors.currentId);
    });
    ctx.onDispose(() => {
      interiors.knotsHook = null;
    });
  },
});
