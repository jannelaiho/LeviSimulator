import { TOGETHER } from "./barrow";

export type Stage = "fetch" | "carry" | "share";

export const REACH = 3.5;
export const SHOP_REACH = 4;
export const SAFE_MPS = 3.6;
export const WOBBLE_PER_MPS = 1.5;
export const CRASH_HIT = 35;
export const TAXI_HIT = 30;
export const BASE = 10;
export const COND_PAY = 55;
export const PUNCT_PAY = 55;
export const REDO_CUT = 10;
export const WALK_MPS = 3;
export const WINDOW_S = 24;
export const ROUTE_FACTOR = 1.3;
export const DRIVE_WOBBLE_CAP = 3;

export const wobbleRate = (mps: number): number => Math.max(0, mps - SAFE_MPS) * WOBBLE_PER_MPS;

export const punctuality = (secs: number, metres: number): number => Math.min(1, Math.max(0, ((metres * ROUTE_FACTOR) / WALK_MPS - secs) / WINDOW_S));

export const payout = (cond: number, secs: number, metres: number, ruined: number): number => {
  const c = Math.min(1, Math.max(0, cond / 100));
  const eur = BASE + COND_PAY * (1 - (1 - c) * (1 - c)) + PUNCT_PAY * punctuality(secs, metres) - REDO_CUT * ruined;
  return Math.max(BASE / 2, Math.round(eur / 5) * 5);
};

export const sharedPayout = (cond: number, secs: number, metres: number, ruined: number): number =>
  Math.round((payout(cond, secs, metres, ruined) * TOGETHER) / 5) * 5;

export const grade = (cond: number): string => (cond >= 85 ? "a flawless" : cond >= 55 ? "a little lopsided" : "a modern art piece");

export const WARN = [75, 50, 25] as const;

export const LINES = {
  ask: '"The wedding cake never arrived! A shop in the village has one left. Hurry, but be careful with it!"',
  take: "The last cake was made for Raimo's retirement. Walk carefully, or be quick, but not both.",
  long: "The last cake was made for Raimo's retirement, and it is over a metre long. Take an end each.",
  cut: "You cut off as much cake as one person can carry.",
  warn: ["The cream is leaning.", "The cloudberries have started without you.", "The cake is mostly an idea now."],
  crash: "The cake keeps going without you.",
  ruined: "The cake is a heap of cream. The shop has another.",
  dropped: "Lift the barrow again, both of you.",
  inherited: "Your friend is gone. The cake is yours now.",
  returned: "The cake is in other hands again. Take an end.",
  gone: "The long cake is gone. The shop has another.",
  goneOther: "The long cake is gone.",
  ruinedOther: "The cake is a heap of cream.",
  helped: "The couple remembers you. You get coffee this time.",
  done: (eur: number, cond: number) => `The couple cuts ${grade(cond)} cake. The groom's mother gives you €${eur}.`,
  doneShared: (eur: number, cond: number) => `The couple cuts ${grade(cond)} cake. Nobody asks who Raimo is. €${eur} each.`,
  wait: ['"A cake. We asked for one cake."', '"Is it a bad sign if the cake is late?"'],
} as const;
