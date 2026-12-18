import { defineFeature } from "../features/context";
import { initSitting } from "./sit";

export default defineFeature("sit", {
  after: ["crime", "skirob", "net"],
  mount(ctx) {
    const net = ctx.get("net");
    initSitting({ world: ctx.world, getState: ctx.state, remotes: () => net.remotes.map.values() });
  },
});
