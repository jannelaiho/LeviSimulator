import { defineFeature } from "../features/context";
import { FeedTags } from "./tagger";

declare module "../features/context" {
  interface Handles {
    feedTags: FeedTags;
  }
}

export default defineFeature("feedTags", {
  after: ["net", "phone"],
  mount(ctx) {
    const net = ctx.get("net");
    const feed = ctx.get("phone").feed;
    const tags = new FeedTags({
      net,
      pos: () => ctx.state().player,
      mine: (id) => feed.isMine(id),
      seen: () => feed.seenId,
    });
    feed.tagging = tags;
    ctx.onDispose(() => {
      feed.tagging = null;
    });
    ctx.debug("feedTags", tags);
    return tags;
  },
});
