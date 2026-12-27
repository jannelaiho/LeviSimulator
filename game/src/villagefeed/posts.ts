export interface VillagePost {
  ts: number;
  nick: string;
  col: number;
  cap: string;
  place: string;
}

const HOUR_MS = 3_600_000;
const FINLAND_WINTER_H = 2;
const LAST_DAY = 6;

interface Villager {
  nick: string;
  col: number;
}

const RASSE: Villager = { nick: "Raketti-Rasse", col: 0xc0392b };
const PIRKKO: Villager = { nick: "Pirkko", col: 0x7d5ba6 };
const TUOMAS: Villager = { nick: "Tuomas from the lift crew", col: 0x2f6f9f };
const JUSSI: Villager = { nick: "Jussi (reindeer herder)", col: 0x6b7f3a };
const ESA: Villager = { nick: "Silent Esa", col: 0x8a8f98 };
const MARJATTA: Villager = { nick: "Marjatta", col: 0xd98c1f };
const PEKKA: Villager = { nick: "Big Pekka", col: 0x2e8b57 };

const SQUARE = "Village square";
const SLOPE = "Front slope";
const FARM = "Reindeer farm";
const HOME = "Sirkka";

/** month, day, hour and minute are Finnish time */
export type DatedPost = readonly [mo: 12 | 1, d: number, h: number, mi: number, who: Villager, place: string, cap: string];

export const NEW_YEAR_POSTS: readonly DatedPost[] = [
  [12, 27, 10, 15, RASSE, SQUARE, "Booth is open. Rockets, more rockets, and one box I cannot identify."],
  [12, 27, 17, 40, PIRKKO, HOME, "Christmas guests out, New Year guests in. Same suitcases, louder."],
  [12, 28, 9, 5, TUOMAS, SLOPE, "Found a rocket stick on chair 14. It had no lift ticket."],
  [12, 28, 20, 30, JUSSI, FARM, "Rockets every midnight. The herd now sleeps facing away from the village."],
  [12, 29, 12, 20, MARJATTA, SQUARE, "Cast my tin early. A ship, or a reindeer lying down. Travel or rest. I choose rest."],
  [12, 29, 21, 10, ESA, HOME, "Loud."],
  [12, 30, 11, 0, MARJATTA, SLOPE, "My class asked if the fireworks are for them. I said yes. They ski better now."],
  [12, 30, 16, 45, RASSE, SQUARE, "Reminder: the pointy end goes up. Not at the hotel."],
  [12, 31, 9, 30, PIRKKO, HOME, "Potato salad done. Sausages counted. Nobody touches anything before evening."],
  [12, 31, 15, 10, PEKKA, SQUARE, "My tin came out as a lump. At the stand they say it means money. I say lump."],
  [12, 31, 18, 5, RASSE, SQUARE, "Queue goes around the tree. When the rockets run out I start selling my own."],
  [12, 31, 22, 40, TUOMAS, SQUARE, "Lifts are parked. Whole crew is by the sign. See you at ten, nine, eight."],
  [12, 31, 23, 50, JUSSI, FARM, "The reindeer are behind the hill. I am not."],
  [1, 1, 0, 20, PEKKA, HOME, "Happy New Year. Who had the blue rocket? It is in my yard. Still going."],
  [1, 1, 8, 10, PIRKKO, SQUARE, "Square at eight: sticks, tubes, one glove. Coffee first, then the broom."],
  [1, 1, 14, 0, ESA, HOME, "Quiet."],
  [1, 2, 10, 0, MARJATTA, SLOPE, "First class of the year. Everyone has promised to learn to stop. Ask me in March."],
  [1, 2, 19, 0, RASSE, SQUARE, "Open until Epiphany. The box I could not identify has sold. Good luck to that man."],
  [1, 3, 13, 15, TUOMAS, SLOPE, "Chair 14 again. Two sticks this time. They are multiplying."],
  [1, 3, 21, 0, PEKKA, HOME, "Blue rocket update: it has stopped. I miss it a little."],
  [1, 4, 9, 45, PIRKKO, HOME, "My grandchild says my New Year tin is a potato. A good year for potatoes, then."],
  [1, 4, 17, 20, JUSSI, FARM, "The herd faces the village again. They have decided it is weather."],
  [1, 5, 12, 0, RASSE, SQUARE, "Tomorrow is the last day. Everything must go. Upwards, ideally."],
  [1, 5, 20, 10, MARJATTA, SLOPE, "A week of midnights. My class now counts down before every turn."],
  [1, 6, 9, 0, PIRKKO, HOME, "Epiphany. Christmas is over. The star stays in my window until someone mentions it."],
  [1, 6, 15, 30, TUOMAS, SQUARE, "The sign comes down tonight. The crew is betting on what the snow under it hides."],
  [1, 6, 18, 0, RASSE, SQUARE, "Booth shut. Thank you, Sirkka. Nobody aimed at the hotel. Almost nobody."],
];

const finnishWinter = (y: number, mo: number, d: number, h: number, mi = 0): number => Date.UTC(y, mo - 1, d, h - FINLAND_WINTER_H, mi);

/** The posts written by `nowMs`, newest first; none outside 27 December to 6 January. */
export function villagePosts(nowMs: number, posts: readonly DatedPost[] = NEW_YEAR_POSTS): VillagePost[] {
  const local = new Date(nowMs + FINLAND_WINTER_H * HOUR_MS);
  const december = local.getUTCMonth() === 11;
  const startYear = local.getUTCFullYear() - (december ? 0 : 1);
  if (nowMs >= finnishWinter(startYear + 1, 1, LAST_DAY + 1, 0)) return [];
  const out: VillagePost[] = [];
  for (const [mo, d, h, mi, who, place, cap] of posts) {
    const ts = finnishWinter(mo === 12 ? startYear : startYear + 1, mo, d, h, mi);
    if (ts <= nowMs) out.push({ ts, nick: who.nick, col: who.col, cap, place });
  }
  return out.sort((a, b) => b.ts - a.ts);
}

/** The same posts for a game whose date runs ahead of the real clock, timed on the real clock as players' posts are. */
export function villagePostsOnClock(wallMs: number, realMs: number): VillagePost[] {
  const ahead = wallMs - realMs;
  return villagePosts(wallMs).map((p) => ({ ...p, ts: p.ts - ahead }));
}

/** Where the list, newest first, stops being newer than `ts`, looking from `at` on. */
export function newerUntil(posts: readonly VillagePost[], at: number, ts: number): number {
  let i = at;
  while (i < posts.length && posts[i].ts > ts) i++;
  return i;
}
