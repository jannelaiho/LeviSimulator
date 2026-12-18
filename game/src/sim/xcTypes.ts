export interface XcState {
  tech: number;
  phase: number;
  leg: number;
  sinceKick: number;
  sincePole: number;
  period: number;
  push: number;
  pushA: number;
  q: number;
  flow: number;
  flash: number;
  prevF: number;
  prevJ: boolean;
  hold: number;
  stam: number;
  heat: number;
  sweat: number;
  chill: number;
  lane: number;
  lit: boolean;
  sink: number;
  wob: number;
  pb?: number;
  beatPappa?: number;
  race?: XcRace | null;
  last?: { t: number; pappa: boolean | null; pb: boolean } | null;
}

export type XcCommand = { op: "start"; pappa?: boolean } | { op: "abort" } | { op: "drink" } | { op: "style"; style: XcStyle };

export type XcStyle = "classic" | "skate";

export interface XcRace {
  t: number;
  next: number;
  pappa: boolean;
  away: number;
}
