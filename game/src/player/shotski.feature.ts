/**
 * Shot-ski: the group ski run with a shot in hand (src/player/shotski.ts). Its counter rows and picks join the
 * shop menu through counterExtras, and an open run is offered on the phone's social list.
 */
import { defineFeature } from "../features/context";
import { addCounterExtra } from "../ui/counterExtras";
import { ShotSkiGlue } from "./shotski";

declare module "../features/context" {
  interface Handles {
    shotski: ShotSkiGlue;
  }
}

// "police" and "hunt" are listed for registration order: the shot-ski actions have always registered after theirs.
export default defineFeature("shotski", {
  after: ["interiors", "net", "social", "police", "hunt"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    const social = ctx.get("social");
    const shotski = new ShotSkiGlue({
      scene: ctx.scene,
      world: ctx.world,
      simWorld: ctx.simWorld,
      npcs: ctx.npcs,
      avatar: ctx.avatar,
      interiors,
      net: ctx.get("net"),
      commands: ctx.commands,
      getState: ctx.state,
      hudRoot: ctx.hud.root,
      rig: ctx.rig,
      hooks: { openCounter: (title, idle, line, rows, keep) => ctx.ui.openCounter(title, idle, line, rows, keep) },
    });
    shotski.onOpenSlots = (x, z, interior, free) => {
      const door = interior ? interiors.interiorWorld(interior)?.door : null;
      social.offer("shotski", door ? door.x : x, door ? door.z : z, interior ?? "", { need: free, quiet: true });
    };
    ctx.onDispose(addCounterExtra({ rows: (sub) => shotski.extendMenu(sub, []), pick: (e) => shotski.onPick(e) }));
    ctx.onFrame("sky", (f) => shotski.update(f.paused ? 0 : f.dt, f.clock));
    ctx.onFrame("late", (f) => shotski.late(f.dt, ctx.camera));
    ctx.debug("shotski", shotski);
    return shotski;
  },
});
