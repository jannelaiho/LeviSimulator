import type { QuestData, WireState } from "../../src/net/protocol";

export interface QuestMessage {
  op: string;
  data: QuestData;
  sender: number;
  state: WireState | null;
  lastOut: readonly [number, number] | null;
  peeing: boolean;
  sinceJoinMs: number;
}

const checks = new Map<string, (q: QuestMessage) => boolean>();

export function checkQuest(qid: string, allowed: (q: QuestMessage) => boolean): void {
  if (checks.has(qid)) throw new Error(`quest id "${qid}" has two checks`);
  checks.set(qid, allowed);
}

export const checkedQuests = (): string[] => [...checks.keys()];

export const questAllowed = (qid: string, q: QuestMessage): boolean => checks.get(qid)?.(q) ?? true;
