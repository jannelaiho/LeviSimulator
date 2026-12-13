/**
 * The HUD minimap (src/maps/miniMap.ts) and its setting in the settings panel. Published so the map wiring
 * can hand it the target arrow, the extra places and the tap that opens the big map.
 */
import { defineFeature } from "../features/context";
import { addSettingToggle } from "../ui/audioSettings";
import { MiniMap } from "./miniMap";

declare module "../features/context" {
  interface Handles {
    miniMap: MiniMap;
  }
}

export default defineFeature("miniMap", {
  after: ["net", "interiors"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    const mini = new MiniMap(ctx.hud.root, ctx.world, ctx.get("net"), (id) => interiors.interiorWorld(id)?.door ?? null);
    addSettingToggle(
      "Minimap (− / = zoom)",
      () => mini.visible,
      (on) => mini.setOn(on),
    );
    ctx.onFrame("late", (f) => mini.update(f.dt, f.state, f.playing && !f.paused));
    return mini;
  },
});
