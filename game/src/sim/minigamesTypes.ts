export interface MinigameState {
  pilkki: boolean;
  auger: boolean;
  cooler: Fish[];
  best: Partial<Record<FishSpecies, number>>;
  caught: number;
  showT: number;
  molkky: { played: number; won: number };
}

export type MinigameCommand =
  | { a: "buyGear" }
  | { a: "catch"; sp: FishSpecies; kg: number; relaxed?: boolean }
  | { a: "sell"; where: "hut" | "kitchen" }
  | { a: "showOff"; audience: number }
  | { a: "molkkyStake"; bet: number }
  | { a: "molkkyEnd"; won: boolean; bet: number; pot: number; quit?: boolean; refund?: boolean };

export interface Fish {
  sp: FishSpecies;
  kg: number;
}

export type FishSpecies = "ahven" | "hauki" | "siika" | "made" | "harjus" | "nieria" | "kultaahven";
