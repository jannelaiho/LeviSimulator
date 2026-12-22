export const HUT_ID = "hut";
export const ARMS_MAX = 6;
export const FIRE_LOGS = 3;
export const FIRE_MS = 12 * 60_000;
export const LEFT_DAY_MAX = 12;
export const TOOK_DAY_MAX = 6;
export const BOX_MAX = 24;
export const WARDEN_LOGS = 6;
export const BOOK_ROWS = 12;
export const BOOK_DAYS = 30;
export const VISITS_DAY_MAX = 200;
export const PAGES_MAX = 300;

export type HutAct = { a: "light" } | { a: "stack"; n: number } | { a: "sign"; line: number };

/** `line` is -1 for somebody who burned wood and did not sign; their name is then left out. */
export type HutRow = [day: number, nick: string, line: number, left: number, took: number, mine: 0 | 1, warmed: string];

export interface HutReply {
  day: number;
  wood: number;
  /** who left the wood that burns next */
  from: string;
  /** milliseconds the stove still burns */
  fire: number;
  lit: string;
  me: { left: number; took: number; line: number };
  rows: HutRow[];
  /** what happened after this player was last there */
  since: { n: number; wood: number; warmed: string } | null;
  /** answer to an act: how many logs, or 1; 0 when it was not possible */
  done?: number;
  /** 1 when the book takes no new names today */
  full?: 1;
}

export const readableHut = (r: unknown): r is HutReply => {
  const q = r as Partial<HutReply> | null;
  return !!q && typeof q.day === "number" && typeof q.wood === "number" && typeof q.fire === "number" && Array.isArray(q.rows) && !!q.me;
};
