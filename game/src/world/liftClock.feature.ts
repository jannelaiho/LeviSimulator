import { defineFeature } from "../features/context";

export default defineFeature("liftClock", {
  after: ["net"],
  mount(ctx) {
    const net = ctx.get("net");
    ctx.onFrame("sky", () => ctx.world.setLiftClock(net.client.isOnline && net.remotes.clockKnown() ? net.remotes.serverNow() / 1000 : null));
  },
});
