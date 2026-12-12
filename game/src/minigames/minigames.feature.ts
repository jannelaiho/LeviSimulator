/**
 * The village mini-games (src/minigames): mölkky on the green and ice fishing at the hut. Published as
 * "minigames" for the busy checks, the phone's invitations and the prompts.
 */
import { defineFeature } from "../features/context";
import { Minigames } from "./index";

declare module "../features/context" {
  interface Handles {
    minigames: Minigames;
  }
}

// "police" is listed for registration order: the games' context actions have always registered after the police's.
export default defineFeature("minigames", {
  after: ["wheels", "police", "net"],
  mount(ctx) {
    const minigames = new Minigames({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      rig: ctx.rig,
      controls: ctx.controls,
      commands: ctx.commands,
      getState: ctx.state,
      hudRoot: ctx.hud.root,
      toast: (text, kind = "info") => ctx.toast(text, kind),
      avatar: ctx.avatar,
      net: ctx.get("net"),
    });
    ctx.onFrame("afterVehicles", (f) => minigames.update(f.paused ? 0 : f.dt, f.state, ctx.camera.position));
    void minigames.load().catch((e) => console.warn("[minigames] failed to load", e));
    ctx.debug("minigames", minigames);
    return minigames;
  },
});
