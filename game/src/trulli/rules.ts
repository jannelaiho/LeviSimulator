import type { Leftover } from "../nuutti/rules";

export const START_H = 11;
export const END_H = 16.5;
export const WITCHES = 4;
export const REACH_M = 3.2;
export const HEARD_M = 9;
export const FEE = 2;
export const RHYME_GAP_S = 2.2;
export const TALK_EVERY_S = 8;
const ARC = [-0.72, -0.24, 0.24, 0.72];
const ARC_M = 2.6;

export interface Spot {
  x: number;
  z: number;
}

/** Four in a bow that opens to `facing`. */
export function standing(at: Spot, facing: number): Spot[] {
  return ARC.map((a) => ({
    x: at.x + (Math.sin(facing + a) - Math.sin(facing)) * ARC_M,
    z: at.z + (Math.cos(facing + a) - Math.cos(facing)) * ARC_M,
  }));
}

export type Deal = "food" | "money" | "credit";

export const dealFor = (money: number, hasFood: boolean): Deal => (hasFood ? "food" : money >= FEE ? "money" : "credit");

export const labelFor = (deal: Deal, food: Leftover): string =>
  deal === "food" ? `Give the witches your ${food.name}` : deal === "money" ? `Pay the witches €${FEE}` : "Tell the witches you have no money";

export const RHYME = ['"Virvon, varvon..."', '"...tuoreeks, terveeks..."', '"...tulevaks vuodeks!"', '"A twig for you, a wage for me."'] as const;

export const LINES = {
  wait: [
    '"The rhyme is free. The twig is not."',
    '"We take cash, chocolate and cards."',
    '"She is a witch from Oulu. I am a witch from accounting."',
    '"The broom is parked. It had no block heater."',
  ],
  after: [
    '"Next!"',
    '"It works for a year. Then you need a new one."',
    '"Tell your friends. Not the poor ones."',
    '"There is coffee in the pot. It is pretend coffee."',
  ],
  food: (what: string) => `They split your ${what} four ways with a ruler. You are blessed, and get a twig with a pink feather.`,
  money: "Beep. You are blessed for a year, and get a twig with a pink feather. No refunds.",
  credit: "They whisper for a while. You get the twig on credit: one chocolate egg, due next Easter.",
} as const;
