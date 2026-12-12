/**
 * Riding a reindeer (src/player/reindeerRide.ts). Published as "ride" for the busy checks, the steering and the
 * camera in main.ts that still call it.
 */
import { ladderClimbing } from "../sim/climb";
import { defineFeature } from "../features/context";
import { ReindeerRide } from "./reindeerRide";

// "tours" and "conga" are listed for registration order and because the ride yields to them.
declare module "../features/context" {
  interface Handles {
    ride: ReindeerRide;
  }
}

export default defineFeature("ride", {
  after: ["net", "tours", "conga", "minigames", "tracks", "crime", "brawl"],
  mount(ctx) {
    const tours = ctx.get("tours");
    const conga = ctx.get("conga");
    const minigames = ctx.get("minigames");
    const tracks = ctx.get("tracks");
    const ride = new ReindeerRide({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      net: ctx.get("net"),
      avatar: ctx.avatar,
      commands: ctx.commands,
      getState: ctx.state,
      toast: (text, kind = "info") => ctx.toast(text, kind),
      busy: () => !!tours.riding || conga.active || !!ctx.state().shotski?.run || !!minigames.current,
      tours,
      print: (x, z, fx, fz, sz) => tracks.paw(x, z, fx, fz, sz),
    });
    ctx.get("crime").guns.busy = () => !!ride.riding || ladderClimbing(ctx.state());
    ctx.get("brawl").busy = () => !!ride.riding || ladderClimbing(ctx.state());
    ctx.onFrame("beforeAvatar", (f) => ride.frame(ctx.avatar.root, f.pos, f.state.player.yaw, f.paused ? 0 : f.dt, f.clock), { after: ["tours"] });
    ctx.debug("ride", ride);
    return ride;
  },
});
