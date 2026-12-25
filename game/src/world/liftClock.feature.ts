import { defineFeature } from "../features/context";
import { liftPace } from "../sim/physics";

export default defineFeature("liftClock", {
  after: ["net"],
  mount(ctx) {
    const net = ctx.get("net");
    ctx.onFrame("afterVehicles", ({ state, dt, paused }) => {
      const { liftId } = state.player;
      const extra = liftPace(state) - 1;
      if (liftId && extra && !paused) ctx.world.hurryLift(liftId, extra * dt);
    });
    ctx.onFrame("sky", () => ctx.world.setLiftClock(net.client.isOnline && net.remotes.clockKnown() ? net.remotes.serverNow() / 1000 : null));
  },
});
