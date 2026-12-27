import type { SimState } from "../sim/types";
import type { EquipSlot } from "../player/wheels";
import type { Choice } from "../ui/choiceWheel";
import { rocketCount } from "./rockets";

export const SPARKLER_PACK = 5;
export const SPARKLER_PRICE = 4;
export const SPARKLER_BURN_S = 60;
export const SPARKLER_ACTION = "join:sparkler";
const DARK_FROM = 0.5;

export function sparklerCount(s: SimState): number {
  const n = s.seasonSparklers;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
}

/** `night` from 0 in full daylight to 1 in the dark. */
export const darkEnough = (night: number): boolean => night >= DARK_FROM;

export type SparklerFrom = "show" | "pack";

export function sparklerFrom(s: SimState, atShow: boolean, night: number): SparklerFrom | null {
  if (atShow) return "show";
  return sparklerCount(s) > 0 && darkEnough(night) ? "pack" : null;
}

export function sparklerLabel(s: SimState, from: SparklerFrom | null): string | null {
  if (!from) return null;
  return from === "show" ? "Light a sparkler" : `Light a sparkler (${sparklerCount(s)} left)`;
}

export function sparklerWheelSlots(s: SimState, from: SparklerFrom | null, light: () => void): EquipSlot[] {
  const n = sparklerCount(s);
  if (n === 0) return [];
  return [
    {
      icon: "spark",
      id: SPARKLER_ACTION,
      label: "Light a sparkler",
      sub: `${n} left`,
      disabled: from === null,
      showWhenDisabled: true,
      run: light,
    },
  ];
}

export function takeSparkler(s: SimState, from: SparklerFrom): void {
  if (from === "pack") s.seasonSparklers = sparklerCount(s) - 1;
}

export type Sale = { ok: true; have: number } | { ok: false; short: number };

export function buySparklers(s: SimState): Sale {
  if (s.stats.money < SPARKLER_PRICE) return { ok: false, short: SPARKLER_PRICE - Math.floor(s.stats.money) };
  s.stats.money -= SPARKLER_PRICE;
  s.seasonSparklers = sparklerCount(s) + SPARKLER_PACK;
  return { ok: true, have: s.seasonSparklers };
}

export const BOOTH_ROCKETS = "rockets";
export const BOOTH_SPARKLERS = "sparklers";

export const sparklersSold = (seasonId: string): boolean => seasonId === "nye";

export function boothChoices(s: SimState, rocketPrice: number): Choice[] {
  const row = (id: string, label: string, price: number, have: number): Choice => ({
    id,
    label,
    price,
    sub: have ? `€${price} · you have ${have}` : `€${price}`,
    disabled: price > s.stats.money,
  });
  return [row(BOOTH_ROCKETS, "3 rockets", rocketPrice, rocketCount(s)), row(BOOTH_SPARKLERS, `${SPARKLER_PACK} sparklers`, SPARKLER_PRICE, sparklerCount(s))];
}
