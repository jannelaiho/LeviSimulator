import type { WireState } from "../net/protocol";

/**
 * On the quest relay: `mark []`, I threw water on the sauna stove of the room I am in. Which room, the others know from
 * my last state. Old clients ignore the id and old servers relay it.
 */
export const LOYLY_QID = "loyly";

export const validLoyly = (op: string, data: readonly unknown[], sender: WireState | null): boolean =>
  op === "mark" && data.length === 0 && !!sender && !!sender[11];
