import { defineFeature } from "../features/context";
import type { Pose } from "./flight";
import { isHeliPassenger } from "./seats";
import { addStanding, clearStanding, publishStanding } from "./standing";

/** A helicopter on the ground stops whoever walks or drives into it. */
export default defineFeature("heliStanding", {
  after: ["heli", "heliFly", "heliRide"],
  mount(ctx) {
    const pad = ctx.get("heli");
    const fly = ctx.get("heliFly");
    const add = (p: Pose): void => addStanding(p);
    ctx.onFrame("afterRemotes", (f) => {
      clearStanding();
      if (pad.standing) add(pad.standing);
      if (fly.parked) add(fly.parked);
      fly.remotes.eachLanded(add);
      publishStanding(!fly.flight && !isHeliPassenger(f.state));
    });
    ctx.onDispose(() => {
      clearStanding();
      publishStanding(false);
    });
  },
});
