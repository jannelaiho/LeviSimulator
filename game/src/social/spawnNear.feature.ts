/**
 * "Near players" start option (src/social/spawnNear.ts): the title-screen choice and the relocation behind the
 * loading plate. Published so the trip start can call begin().
 */
import { defineFeature } from "../features/context";
import { SpawnNear } from "./spawnNear";

declare module "../features/context" {
  interface Handles {
    spawnNear: SpawnNear;
  }
}

export default defineFeature("spawnNear", {
  after: ["net", "interiors", "title"],
  mount(ctx) {
    const spawnNear = new SpawnNear({
      world: ctx.world,
      net: ctx.get("net"),
      interiors: ctx.get("interiors"),
      controls: ctx.controls,
      commands: ctx.commands,
      getState: ctx.state,
      hudRoot: ctx.hud.root,
      toast: (text, kind = "info") => ctx.toast(text, kind),
      onPlaced: (yaw) => ((ctx.rig.yaw = yaw), ctx.rig.snap()),
    });
    spawnNear.mountTitle();
    ctx.onFrame("sky", (f) => spawnNear.update(f.dt));
    return spawnNear;
  },
});
