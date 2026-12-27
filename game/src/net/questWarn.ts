import { QUEST_OPS, validQuest } from "./protocol";

export function droppedQuestReason(op: unknown, qid: unknown, data: unknown): string | null {
  if (validQuest(op, qid, data)) return null;
  return `Quest message ${JSON.stringify([op, qid, data])} is dropped by every server and client: op is one of ${QUEST_OPS.join(", ")}; the id is 1 to 24 of a-z, 0-9 and _; data is at most 8 finite numbers or strings of at most 32 letters, digits and _ : . -`;
}

export function warnOfDroppedQuest(op: unknown, qid: unknown, data: unknown): void {
  const reason = droppedQuestReason(op, qid, data);
  if (reason) console.warn(reason);
}
