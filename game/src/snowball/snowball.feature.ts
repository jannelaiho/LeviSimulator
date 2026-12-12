/**
 * Snowballs and the village snowball fight (src/snowball): winding up, the arc, the fight spots and the scoring.
 * Published as "snowball" for the foot knock, the guide and the busy checks; main.ts still routes R to it.
 */
import { defineFeature } from "../features/context";
import { SnowballGlue } from "./index";

declare module "../features/context" {
  interface Handles {
    snowball: SnowballGlue;
  }
}

// "skiHire" and "loot" are listed for registration order: the snowball's context actions come after theirs.
export default defineFeature("snowball", {
  after: ["crime", "throws", "net", "events", "worldClock", "skiHire", "loot", "conga"],
  mount(ctx) {
    const events = ctx.get("events");
    const worldClock = ctx.get("worldClock");
    const snowball = new SnowballGlue({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      avatar: ctx.avatar,
      crime: ctx.get("crime"),
      throws: ctx.get("throws"),
      rig: ctx.rig,
      net: ctx.get("net"),
      camera: ctx.camera,
      commands: ctx.commands,
      getState: ctx.state,
      hudRoot: ctx.hud.root,
      places: events.places,
      active: (t, kind) => events.rules.active(t, kind as never),
      toast: (text, kind = "info") => ctx.toast(text, kind),
      clockOffset: () => worldClock.debugOffsetMs,
    });
    ctx.onTick("steer", (t) => snowball.steer(t.input), { after: ["conga"] });
    ctx.onFrame("beforeDrive", (f) => snowball.update(f.dt, f.paused));
    ctx.debugGlobal("__leviSnow", snowball);
    return snowball;
  },
});
