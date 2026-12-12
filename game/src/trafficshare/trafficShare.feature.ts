/**
 * Road traffic shared by every player in a room: Vehicles drives the clock-timetabled fleet (src/npc/trafficFleet.ts)
 * instead of spawning its own cars, on the server clock online (Date.now() offline), and brakes for the other
 * players near the road as it does for the local one, so each client's copy of a car is held up by the same people.
 */
import { defineFeature } from "../features/context";
import { TRAFFIC_SHARE_ENABLED } from "../flags";
import { worldNow } from "../weather/runtime";
import { TIME_SCALE } from "../sim/state";

/** other players this close to the local one count as obstacles for traffic (as far as cars are drawn) */
const NEAR = 640;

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
      // a trip's hour and weather come from the world time at its start: the shared one once the clock is the server's
      traffic.gameAt = (t0) => {
        const s = ctx.state();
        return s.clockShared ? worldNow(s, (t0 - handle.offset) * 1000) : s.time - (handle.clock() - t0) * TIME_SCALE;
      };
      let first = true,
        wasShared = false,
        wasServer = false,
        wasDbg = 0,
        wasOffset = 0;
      ctx.onFrame("afterRemotes", () => {
        // trips set up on another clock (offline before the server's arrived, a debug jump of the world time) start over
        const dbg = (window as { __leviClock?: { debugOffsetMs?: number } }).__leviClock?.debugOffsetMs ?? 0;
        const shared = !!ctx.state().clockShared,
          server = net.client.isOnline && net.remotes.clockKnown();
        if (shared !== wasShared || server !== wasServer || dbg !== wasDbg || handle.offset !== wasOffset) {
          if (!first) traffic.restartFleet();
          first = false;
          wasShared = shared;
          wasServer = server;
          wasDbg = dbg;
          wasOffset = handle.offset;
        }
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
        traffic.dropFleet();
        traffic.clock = null;
        traffic.gameAt = null;
        traffic.others.length = 0;
      });
      return handle;
    },
  },
);
