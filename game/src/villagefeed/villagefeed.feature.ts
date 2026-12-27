import { defineFeature } from "../features/context";
import { season, seasonWallMs } from "../season";
import { villagePosts } from "./posts";

export default defineFeature("villageFeed", {
  after: ["phone"],
  mount(ctx) {
    const feed = ctx.get("phone").feed;
    feed.villagers = () => {
      if (season().id !== "nye") return [];
      const wall = seasonWallMs();
      const ahead = wall - Date.now();
      return villagePosts(wall).map((p) => ({ ...p, ts: p.ts - ahead }));
    };
    ctx.onDispose(() => {
      feed.villagers = null;
    });
  },
});
