/**
 * The Quests app on the phone: the one place that lists active quests, what the givers offer and the story
 * sections (Locals, today's goals) other features add to QuestSystem.sections.
 */
import { defineFeature } from "../features/context";
import { questsPhoneApp } from "./phoneApp";

export default defineFeature("questsPhone", {
  after: ["phone", "quests"],
  mount(ctx) {
    const phone = ctx.get("phone");
    const quests = ctx.get("quests");
    phone.questsApp = questsPhoneApp({
      log: () => quests.log(ctx.state()),
      sections: () => quests.sections.map((f) => f(ctx.state())).join(""),
      track: (n) => quests.track(n),
      drop: (id) => quests.drop(id),
      leaveCoop: () => quests.leaveCoop(),
    });
    ctx.onDispose(() => {
      phone.questsApp = null;
    });
    ctx.debug("questsPhone", { log: () => quests.log(ctx.state()) });
  },
});
