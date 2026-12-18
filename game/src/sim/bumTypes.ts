export type BumCommand =
  | { a: "bum"; who: number; role: string; smoker: boolean; drunk: number; bar: boolean; lit?: boolean }
  | { a: "giveCig"; player?: string }
  | { a: "gotCig"; player: string };

export interface BumState {
  asked: Record<string, number>;
  mooch: number;
  moochT: number;
  seq: number;
  who: number;
  line: string;
  ok: boolean;
}
