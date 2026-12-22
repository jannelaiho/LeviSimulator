import type { Season } from "../season/calendar";
import { EVE_PEACE_H, EVE_SHUT_H } from "../season/christmasEve";

export type SoupDay = Pick<Season, "soupDay" | "christmasEve">;

const OPENS_H = 6;
const QUEUE_FROM_H = 10.5;
const QUEUE_TO_H = 14.5;
const HEAVY_FROM_H = 12;
const HEAVY_TO_H = 16;

const SOUP_STYLES = new Set(["lappish", "restaurant", "cafe", "kiosk"]);
export const isLunchPlace = (style: string): boolean => SOUP_STYLES.has(style);

/** Without an hour the question is about the whole day, as for a menu on a wall. */
export function soupServed(day: SoupDay, hour?: number): boolean {
  if (!day.soupDay) return false;
  return !day.christmasEve || hour === undefined || (hour >= OPENS_H && hour < EVE_SHUT_H);
}

export const soupQueue = (day: SoupDay, hour: number): boolean => day.soupDay && hour >= QUEUE_FROM_H && hour < (day.christmasEve ? EVE_PEACE_H : QUEUE_TO_H);

export const fullOfSoup = (day: SoupDay, hour: number): boolean => day.soupDay && hour >= HEAVY_FROM_H && hour < HEAVY_TO_H;

export const COUNTER_LINES = [
  '"It\'s Thursday." The ladle is already in the pot. Apparently that was your order.',
  '"Pea soup, pancake after. Mustard is on the table. Do not ask me where it goes."',
  '"It has been on since six. So have I."',
];

export interface Turn {
  /** 0 stirs the mustard in, 1 keeps it on the edge of the plate */
  side: 0 | 1;
  text: string;
}

const turns = (...texts: string[]): readonly Turn[] => texts.map((text, i) => ({ side: (i % 2) as 0 | 1, text: `"${text}"` }));

export const SIDES = ["Stirs it in", "Edge of the plate"] as const;

export const ROWS: readonly (readonly Turn[])[] = [
  turns(
    "The mustard goes in the soup.",
    "The mustard goes on the edge of the plate.",
    "Then it isn't in the soup.",
    "That is the idea.",
    "My grandmother stirred it in.",
    "I'm sorry for your loss.",
    "She's alive. She's parking the car.",
    "Then I'm sorry for the car.",
  ),
  turns(
    "Onion?",
    "Raw. On top.",
    "Correct. And the mustard?",
    "On the edge. A little on each spoon.",
    "And I was ready to like you.",
    "It's Thursday. Nobody has to like anybody.",
  ),
  turns(
    "You took two mustards.",
    "One is for the edge. One is for the other edge.",
    "Some of us have one mustard. Inside. Where it works.",
    "Forty years I've stood in this queue. Never behind one of you.",
    "You're in front of me.",
    "And I can hear you stirring.",
  ),
];

export const EVE_ROW = turns("The mustard goes in the soup.", "It's Christmas Eve. Put it where you like.", "Do you mean that?", "Until noon.");
