import { defineFeature } from "../features/context";
import { Tracks } from "./tracks";

declare module "../features/context" {
  interface Handles {
    tracks: Tracks;
  }
}

export default defineFeature("tracks", {
  after: ["net"],
  mount(ctx) {
    const net = ctx.get("net");
    const tracks = new Tracks({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      remotes: () => net.remotes.map.values(),
      gait: () => ctx.avatar.walkGait,
      size: () => ctx.avatar.look.scale ?? 1,
    });
    ctx.onFrame("afterRemotes", (f) => tracks.update(f.dt, f.state, ctx.camera, f.paused || !f.playing));
    ctx.debug("tracks", tracks);
    return tracks;
  },
});
