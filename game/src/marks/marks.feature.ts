/**
 * Interaction marks (src/marks): a small sign over the counters, machines, lift gates, games, boards and doors
 * near the player. Reads the places other systems hold; adds no key, no HUD row and nothing on the wire.
 */
import { defineFeature } from "../features/context";
import { MARKS_ENABLED } from "../flags";
import { Marks } from "./index";

declare module "../features/context" {
  interface Handles {
    marks: Marks;
  }
}

export default defineFeature(
  "marks",
  MARKS_ENABLED && {
    after: ["interiors", "quests", "wheels", "skiHire"],
    mount(ctx) {
      const interiors = ctx.get("interiors");
      const quests = ctx.get("quests");
      const wheels = ctx.get("wheels");
      const skiHire = ctx.get("skiHire");
      const marks = new Marks(
        {
          world: ctx.world,
          interiors,
          sources: () => {
            const things = ctx.maybe("things");
            const tours = ctx.maybe("tours");
            const games = ctx.maybe("minigames");
            const season = ctx.maybe("season");
            const molkky = games?.molkky.spot;
            const ice = games?.ice.spot;
            return {
              machines: things?.machines,
              boards: things?.boards,
              huts: skiHire.huts,
              toursDesk: tours?.desk ?? null,
              games: [...(molkky ? [{ id: "game:molkky" as const, ...molkky }] : []), ...(ice ? [{ id: "game:ice" as const, ...ice }] : [])],
              stand: season?.standAt ?? null,
            };
          },
          minigames: () => ctx.maybe("minigames") ?? null,
          questMarks: (out) => quests.shownMarks(out),
          covered: () => ctx.ui.overlayOpen() || wheels.isOpen,
          carried: () => !!(ctx.maybe("ride")?.riding || ctx.maybe("sledHill")?.riding),
          onTour: () => !!ctx.maybe("tours")?.riding,
        },
        ctx.scene,
      );
      ctx.onFrame("afterRemotes", (f) => {
        if (f.bg) return;
        marks.update(f.paused ? 0 : f.dt, f.state, ctx.camera, f.active && !f.paused);
      });
      ctx.debug("marks", marks);
      ctx.onDispose(() => marks.dispose());
      return marks;
    },
  },
);
