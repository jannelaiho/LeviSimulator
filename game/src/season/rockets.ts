import type { SimState } from "../sim/types";
import type { EquipSlot } from "../player/wheels";
import type { Season } from "./calendar";
import { realNewYearsEve } from "./realEve";

const evening = (hour: number): boolean => hour >= 18;
const smallHours = (hour: number): boolean => hour < 2;

/** Every game night of the New Year season is New Year's Eve, and so is the real one in Finland whatever the game clock says. */
export function rocketsAllowed(now: Pick<Season, "id" | "month" | "day" | "hour">, gameHour: number): boolean {
  if (now.id !== "nye") return false;
  return realNewYearsEve(now) || evening(gameHour) || smallHours(gameHour);
}

export function rocketCount(s: SimState): number {
  const n = s.seasonRockets;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
}

export function rocketActionLabel(s: SimState, canAnimate: boolean): string | null {
  const n = rocketCount(s);
  const p = s.player;
  if (n === 0 || !canAnimate || s.interior || (p.mode !== "walk" && p.mode !== "ski")) return null;
  return `Light a rocket (${n} left)`;
}

export function rocketWheelSlots(s: SimState, light: () => void, canAnimate: boolean): EquipSlot[] {
  const n = rocketCount(s);
  if (n === 0) return [];
  return [
    {
      icon: "spark",
      id: "season:rocket-light",
      label: "Light a rocket",
      sub: `${n} left`,
      disabled: rocketActionLabel(s, canAnimate) === null,
      showWhenDisabled: true,
      run: light,
    },
  ];
}
