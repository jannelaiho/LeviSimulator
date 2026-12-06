/**
 * Footprints, ski grooves and tyre tracks in the snow, for the player, NPCs and other players (src/fx/tracks.ts).
 * Published as "tracks" so animals and riders can leave paw and hoof prints.
 */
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
    });
    ctx.onFrame("afterRemotes", (f) => tracks.update(f.dt, f.state, ctx.camera, f.paused || !f.playing));
    ctx.debug("tracks", tracks);
    return tracks;
  },
});
