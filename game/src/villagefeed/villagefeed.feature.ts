import { defineFeature } from "../features/context";
import { season, seasonWallMs } from "../season";
import { villagePostsOnClock } from "./posts";

export default defineFeature("villageFeed", {
  after: ["phone"],
  mount(ctx) {
    const feed = ctx.get("phone").feed;
    feed.villagers = () => (season().id === "nye" ? villagePostsOnClock(seasonWallMs(), Date.now()) : []);
    ctx.onDispose(() => {
      feed.villagers = null;
    });
  },
});
