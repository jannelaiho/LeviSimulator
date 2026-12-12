/**
 * Player-built snow forts (src/snowfort/builtForts.ts): built from scooped snowballs, shared over the knock relay
 * the snowmen use, and hit by the snowballs. Published as "snowForts".
 */
import { defineFeature } from "../features/context";
import { SNOW_FORTS_ENABLED } from "../flags";
import { BuiltForts } from "./builtForts";

declare module "../features/context" {
  interface Handles {
    snowForts: BuiltForts;
  }
}

export default defineFeature(
  "snowForts",
  SNOW_FORTS_ENABLED && {
    after: ["footKnock", "snowball"],
    mount(ctx) {
      const knock = ctx.get("footKnock");
      const snowball = ctx.get("snowball");
      const forts = new BuiltForts({
        scene: ctx.scene,
        world: ctx.world,
        getState: ctx.state,
        commands: ctx.commands,
        net: knock.relay,
        busy: () => snowball.busy(),
      });
      const relay = knock.relay;
      if (relay) {
        const prev = relay.onMsg;
        relay.onMsg = (id, d) => {
          if (!forts.receive(id, d)) prev?.(id, d);
        };
      }
      snowball.builtForts = forts;
      ctx.onTick("afterStep", (t) => forts.tick(t.state));
      ctx.onFrame("afterVehicles", (f) => {
        if (!f.paused) forts.frame(f.dt);
      });
      ctx.debug("snowForts", forts);
      return forts;
    },
  },
);
