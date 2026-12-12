/**
 * Puts every online player's lift chairs in the same place: the chairs follow the server clock once it is known
 * (src/world/lifts.ts), and run on their own time offline.
 */
import { defineFeature } from "../features/context";

export default defineFeature("liftClock", {
  after: ["net"],
  mount(ctx) {
    const net = ctx.get("net");
    ctx.onFrame("sky", () => ctx.world.setLiftClock(net.client.isOnline && net.remotes.clockKnown() ? net.remotes.serverNow() / 1000 : null));
  },
});
