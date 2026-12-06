/**
 * Frostagram tags and post banners: a tag row in the post sheet, and a phone banner for a new post (with the tagged
 * player's line first). The banner waits while anything covers the game, as every phone banner does (src/ui/notif.ts).
 */
import { defineFeature } from "../features/context";
import { FROSTATAG_ENABLED } from "../flags";
import { FeedTags } from "./tagger";

declare module "../features/context" {
  interface Handles {
    feedTags: FeedTags;
  }
}

export default defineFeature(
  "feedTags",
  FROSTATAG_ENABLED && {
    after: ["net", "phone", "profiles"],
    mount(ctx) {
      const net = ctx.get("net");
      const feed = ctx.get("phone").feed;
      const profiles = ctx.get("profiles");
      const tags = new FeedTags({
        net,
        pos: () => ctx.state().player,
        profileId: () => profiles.playing?.id ?? "",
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
  },
);
