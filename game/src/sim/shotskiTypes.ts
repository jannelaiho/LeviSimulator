export interface ShotSkiState {
  run: ShotRun | null;
  seq: number;
  nearT: number;
  near: boolean;
  cd: number;
  rollT: number;
  inv: { t: number; n: number; slots: number } | null;
  rounds: number;
}

export type ShotSkiCommand =
  | { a: "order"; slots: number; me: number; x: number; z: number; yaw: number; inside: string; mp: boolean }
  | { a: "accept"; me: number; x: number; z: number; yaw: number; inside: string; mp: boolean }
  | { a: "join"; host: number; id: number; slots: number; slot: number; x: number; z: number; yaw: number; inside: string }
  | { a: "roster"; host: number; id: number; who: number[] }
  | { a: "start"; host: number; id: number; npc: number }
  | { a: "slot"; slot: number; who: number }
  | { a: "press"; ease?: number }
  | { a: "leave" }
  | { a: "near"; on: boolean };

export interface ShotRun {
  id: number;
  host: number;
  buyer: boolean;
  invited: boolean;
  slots: number;
  me: number;
  who: number[];
  x: number;
  z: number;
  yaw: number;
  inside: string;
  phase: "gather" | "count" | "after";
  t: number;
  fillAt: number;
  wait: number;
  res: SkiOutcome[];
  off: number | null;
  /** how many times longer this player's moment to drink is */
  ease?: number;
  away: number;
}

export type SkiOutcome = 0 | 1 | 2 | 3;
