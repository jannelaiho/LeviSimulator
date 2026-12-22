export type PartyAction = "kippis" | "contest" | "roulette" | "mosh" | "surf" | "request" | "slots";

export interface PartyState {
  day: number;
  today: number;
  shotsToday: number;
  regular: Record<string, number>;
  ach: string[];
  contest: { t: number; round: number; opp: string; oppIntox: number; oppTol: number; venue: string } | null;
  djT: number;
  sweetDay: number;
  surfSeq: number;
  cheerSeq: number;
  /** arm wrestling bets won from the locals today */
  armWon?: number;
}
