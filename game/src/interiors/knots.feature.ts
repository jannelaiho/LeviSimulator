import { defineFeature } from "../features/context";
import { BENCH_BUILDER, KnotTalk } from "./knots";
import type { Spot } from "./layoutTypes";

const NEAR_M = 1.2;

export default defineFeature("knots", {
  after: ["interiors"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    const talk = new KnotTalk<Spot>({
      builder: () => interiors.lifeView.activeSpots.find((q) => q.role === BENCH_BUILDER),
      guests: () => interiors.lifeView.activeSpots.filter((q) => q.act === "sauna" && q.role !== BENCH_BUILDER),
      say: (from, voice, text) => interiors.sayFrom(from, voice === "builder" ? "Bench builder" : "Sauna-goer", text),
      leave: (who) => interiors.sendOut(who),
      tell: (text) => ctx.toast(text, "info"),
      standingAt: (at) => {
        const it = ctx.state().interior;
        return !!it && it.seat < 0 && Math.hypot(it.x - at.x, it.z - at.z) < NEAR_M;
      },
    });
    interiors.knotsHook = { label: () => talk.label, use: (from) => talk.look(from), fresh: () => talk.fresh, talks: () => talk.fresh || talk.talking };
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.paused) talk.update(f.dt, interiors.currentId);
    });
    ctx.onDispose(() => {
      interiors.knotsHook = null;
    });
  },
});
