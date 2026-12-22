export const ROADMOOSE_QID = "roadmoose";

const MAX = 1e7;

/** On the quest relay: `done [day, lead]`, the moose has gone. `lead` is the player who calmed it, 0 when nobody did. */
export function validRoadMoose(op: string, d: readonly unknown[]): d is [number, number] {
  if (op !== "done" || d.length !== 2) return false;
  // validQuest clamps at 1e7, so a clamped number names no day and no player
  return d.every((v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < MAX);
}
