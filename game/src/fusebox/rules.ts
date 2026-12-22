export const FUSES = ["Street lamps", "Shop windows", "Sauna heaters", "Coffee machines"] as const;
const CLUES = [
  "The scorched fuse feeds the posts that light the street.",
  "The scorched fuse feeds whatever glows behind shop glass.",
  "The scorched fuse feeds whatever heats the sauna stones.",
  "The scorched fuse feeds whatever makes the village smell of coffee.",
] as const;
export const REACH = 3;
export const LOCKOUT_SECS = 12;
export const BASE_PAY = 90;
export const WRONG_COST = 25;
export const MIN_PAY = 25;

export const blownFuse = (roll: number): number => Math.min(FUSES.length - 1, Math.floor(roll * FUSES.length));
export const payFor = (wrong: number): number => Math.max(MIN_PAY, BASE_PAY - WRONG_COST * wrong);

export const LINES = {
  clue: (i: number) => `The cabinet reeks of burnt toast. ${CLUES[i]}`,
  wrong: "Clunk. Nothing. That fuse was fine and the cabinet sulks. Give it a moment.",
  locked: "The cabinet is still sulking. Wait a moment.",
  fixedByOther: (nick: string) => `💡 ${nick} fixed the fuse box. The lights are back.`,
  fixed: (eur: number) => `💡 The grid hums back to life and Sirkka cheers. The village pays you €${eur}.`,
};

export const FUSEBOX_QID = "fusebox";
const readId = (data: unknown): string | null => (Array.isArray(data) && typeof data[0] === "string" && /^[\w:.-]{1,32}$/.test(data[0]) ? data[0] : null);
export const encodeFixed = (id: string): string[] => [id];
export const encodeAnswer = (id: string): (string | number)[] => [id, 1];
export const isAnswer = (data: unknown): boolean => Array.isArray(data) && data[1] === 1;
export const decodeFixed = (op: string, data: unknown): string | null => (op === "done" ? readId(data) : null);
export const decodeAsk = (op: string, data: unknown): string | null => (op === "join" ? readId(data) : null);
