import { defineFeature } from "../features/context";
import { KnotTalk } from "./knots";
import type { Spot } from "./layoutTypes";

const NEAR_M = 1.2;

export default defineFeature("knots", {
  after: ["interiors"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    const talk = new KnotTalk<Spot>({
      bathers: () => interiors.lifeView.activeSpots.filter((q) => q.act === "sauna"),
      say: (from, text) => interiors.sayFrom(from, "Sauna-goer", text),
      leave: (who) => interiors.sendOut(who),
      tell: (text) => ctx.toast(text, "info"),
      standingAt: (at) => {
        const it = ctx.state().interior;
        return !!it && it.seat < 0 && Math.hypot(it.x - at.x, it.z - at.z) < NEAR_M;
      },
    });
    interiors.knotsHook = { label: () => talk.label, use: (from) => talk.look(from), fresh: () => talk.fresh };
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.paused) talk.update(f.dt, interiors.currentId);
    });
    ctx.onDispose(() => {
      interiors.knotsHook = null;
    });
  },
});
