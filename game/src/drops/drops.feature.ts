/**
 * Dropping things for anyone to pick up (src/drops/glue.ts): G on the equipment wheel or a long touch on a fan slot
 * drops the thing, E picks one up, the room decides who gets it.
 */
import { defineFeature } from "../features/context";
import { dropsHook } from "../net/client";
import { DropGlue } from "./glue";
import { quality } from "../render/quality";

declare module "../features/context" {
  interface Handles {
    drops: DropGlue;
  }
}

export default defineFeature("drops", {
  after: ["net", "wheels", "profiles"],
  mount(ctx) {
    const net = ctx.get("net");
    const wheels = ctx.get("wheels");
    const profiles = ctx.get("profiles");
    const drops = new DropGlue({
      scene: ctx.scene,
      camera: ctx.camera,
      world: ctx.world,
      net,
      commands: ctx.commands,
      getState: ctx.state,
      save: () => {
        if (ctx.playing()) profiles.save(ctx.state());
      },
      low: () => quality.tier === "low",
    });
    wheels.drop = drops.wheel;
    dropsHook.on = (m) => drops.onWire(m);
    dropsHook.welcome = (w) => drops.onWelcome(w);
    ctx.onFrame("beforeNet", (f) => {
      if (f.playing) drops.update(f.dt);
    });
    ctx.onPromptOverride(() => drops.prompt());
    ctx.debug("drops", drops);
    ctx.onDispose(() => {
      wheels.drop = null;
      dropsHook.on = dropsHook.welcome = null;
      drops.dispose();
    });
    return drops;
  },
});
