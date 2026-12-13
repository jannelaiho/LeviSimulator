/**
 * Guided tours (src/tours): the husky and reindeer safaris booked at the desk and from the phone's tour app.
 * Published as "tours" for the busy checks, the steering and the camera in main.ts that still call it.
 */
import { defineFeature } from "../features/context";
import { ToursGlue } from "./index";

// "snowball" and "loot" are listed for registration order: the tours' context actions have always registered after theirs.
declare module "../features/context" {
  interface Handles {
    tours: ToursGlue;
  }
}

export default defineFeature("tours", {
  after: ["events", "net", "phone", "snowball", "loot"],
  mount(ctx) {
    const phone = ctx.get("phone");
    const tours = new ToursGlue({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      net: ctx.get("net"),
      events: ctx.get("events"),
      avatar: ctx.avatar,
      camera: ctx.camera,
      commands: ctx.commands,
      getState: ctx.state,
      toast: (text, kind = "info") => ctx.toast(text, kind),
      lastShot: () => phone.lastShot,
      closePhone: () => phone.close(),
      choice: ctx.ui.choice,
    });
    phone.toursApp = tours.phoneApp();
    ctx.onFrame("beforeAvatar", (f) => tours.pose(ctx.avatar.root, f.pos));
    void tours.load().catch((e) => console.warn("[tours] failed to load", e));
    ctx.debug("tours", tours);
    return tours;
  },
});
