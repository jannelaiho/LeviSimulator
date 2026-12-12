/**
 * Road traffic shared by every player in a room: Vehicles drives the clock-timetabled fleet (src/npc/trafficFleet.ts)
 * instead of spawning its own cars, on the server clock online (Date.now() offline), and brakes for the other
 * players near the road as it does for the local one, so each client's copy of a car is held up by the same people.
 */
import { defineFeature } from "../features/context";
import { TRAFFIC_SHARE_ENABLED } from "../flags";

/** other players this close to the local one count as obstacles for traffic */
const NEAR = 200;

export default defineFeature(
  "trafficShare",
  TRAFFIC_SHARE_ENABLED && {
    after: ["net"],
    mount(ctx) {
      const net = ctx.get("net");
      const traffic = ctx.npcs.traffic;
      const handle = {
        /** tests only: seconds added to the clock (set the same on every client to keep them together) */
        offset: 0,
        clock: () => (net.client.isOnline ? net.remotes.serverNow() : Date.now()) / 1000 + handle.offset,
        cars: () => traffic.sharedCars(),
      };
      traffic.clock = handle.clock;
      ctx.onFrame("afterRemotes", () => {
        const o = traffic.others;
        o.length = 0;
        const p = ctx.state().player;
        for (const r of net.remotes.map.values()) {
          const c = r.cur;
          if (!r.visible || !c || c.interior) continue;
          if (Math.abs(c.x - p.x) > NEAR || Math.abs(c.z - p.z) > NEAR) continue;
          o.push(c.x, c.z);
        }
      });
      ctx.debug("trafficShare", handle);
      ctx.onDispose(() => {
        traffic.clock = null;
        traffic.others.length = 0;
      });
      return handle;
    },
  },
);
