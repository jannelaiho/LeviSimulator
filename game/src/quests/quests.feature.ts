/**
 * The quest givers, the quest log and the co-op quests (src/quests). Published for the features that add story
 * sections, quest hooks or phone apps, and for the key handler that drops the focused quest.
 */
import { defineFeature } from "../features/context";
import { QuestSystem } from ".";

export default defineFeature("quests", {
  after: ["net", "interiors", "events"],
  mount(ctx) {
    const quests = new QuestSystem({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      events: ctx.get("events"),
      net: ctx.get("net"),
      hudRoot: ctx.hud.root,
      mokkiDoor: () => ctx.get("interiors").interiorWorld("mokki")?.door ?? null,
      toast: (text, kind = "info") => ctx.toast(text, kind),
      choice: ctx.ui.choice,
    });
    ctx.onTick("afterStep", (t) => quests.tick(t.state, t.dt));
    // after the events system, which reads the quest target this sets, and its map markers are re-added each frame
    ctx.onFrame("afterNpcs", (f) => quests.update(f.paused ? 0 : f.dt, f.state, ctx.camera, f.paused || !f.playing));
    return quests;
  },
});
