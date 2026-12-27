// What the start order decides and the game sorts by a feature's place (game/src/features/README.md).
/** Functions that features wrap, by the object that holds them: `Layered` in features/place.ts. */
export const WRAPPED = { avatar: ["emote", "toss"], net: ["emoteBits", "mountBits", "onWelcome", "onRename"] };
/** Lists that features add to: `placedList` in features/place.ts. */
export const LISTS = { wheels: ["emoteExtras", "equipExtras"], quests: ["sections"], scores: ["extras"] };
