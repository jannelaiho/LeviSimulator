import { defineFeature } from "../features/context";
import { initSitting, sharedSeatGivesWay } from "./sit";

export default defineFeature("sit", {
  after: ["crime", "skirob", "net"],
  mount(ctx) {
    const net = ctx.get("net");
    initSitting({ world: ctx.world, getState: ctx.state, remotes: () => net.remotes.map.values(), selfId: () => net.selfId });
    ctx.onFrame("player", (f) => {
      if (!f.paused && sharedSeatGivesWay(f.state, f.clock)) ctx.push({ type: "benchSit", seat: null });
    });
  },
});
