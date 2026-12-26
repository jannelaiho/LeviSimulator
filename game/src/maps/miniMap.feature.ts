import { defineFeature } from "../features/context";
import { addSettingToggle } from "../ui/audioSettings";
import { TOUCH } from "../ui/device";
import { withKeyLayout, zoomKey } from "../ui/keyLayout";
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
    const label = addSettingToggle(
      "picture",
      "Minimap",
      () => mini.visible,
      (on) => mini.setOn(on),
    );
    if (label && !TOUCH) withKeyLayout(() => (label.data = `Minimap (${zoomKey("−")} / ${zoomKey("+")} zoom)`));
    ctx.onFrame("late", (f) => mini.update(f.dt, f.state, f.playing && !f.paused && !ctx.maybe("airport")?.away(f.state)));
    return mini;
  },
});
