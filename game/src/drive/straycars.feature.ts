import { defineFeature } from "../features/context";
import { senderNear } from "../net/heard";
import { driveOf } from "../sim/vehicleBase";
import { propsRegistry } from "../world/propsRegistry";
import { strayToClear } from "./strayCars";

const CHECK_S = 2;

export default defineFeature("straycars", {
  after: ["net", "leftcars"],
  mount(ctx) {
    const net = ctx.get("net");
    const friendNear = (x: number, z: number, m: number): boolean => {
      for (const id of net.remotes.map.keys()) if (senderNear(net.remotes.map, id, x, z, m)) return true;
      return false;
    };
    let wait = CHECK_S;
    ctx.onFrame("late", (f) => {
      wait -= f.dt;
      if (wait > 0 || f.paused) return;
      wait = CHECK_S;
      const place = ctx.world.placement;
      const homes = propsRegistry.current?.takeables();
      if (!place || !homes || f.state.interior) return;
      const cmd = strayToClear(driveOf(f.state), f.state.player, homes, place, friendNear);
      if (cmd) ctx.drive.queueDrive(cmd);
    });
  },
});
