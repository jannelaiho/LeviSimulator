export interface ThingsState {
  warmers: number;
  logs: number;
  fed: Record<string, number>;
  lit: Record<string, number>;
  grilled: Record<string, number>;
  close: number;
  singeCd: number;
  warmCd: number;
  heat: number;
  mailN: number;
  atm: AtmState;
  jam: { id: string; item: string; price: number } | null;
  res?: { tag: number };
}

export type ThingsCommand =
  | { a: "atm"; id: string; tag: number }
  | { a: "vend"; machine: string; id: string }
  | { a: "thump"; machine: string }
  | { a: "unjam"; machine: string }
  | { a: "mail"; tag: number }
  | { a: "outhouse"; id: string }
  | { a: "log" }
  | { a: "feed"; heat: string }
  | { a: "grill"; heat: string };

export interface AtmState {
  bank: number;
  debt: number;
  wdDay: number;
  parentsDay: number;
  odDay: number;
  eatenDay: number;
}
