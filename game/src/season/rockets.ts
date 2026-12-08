/**
 * The rockets owned by the player, read from the existing SimState field and presented through the equipment wheel.
 * The wheel is only a view: buying, spending and saving all use seasonRockets directly.
 */
import type { SimState } from "../sim/types";
import type { EquipSlot } from "../player/wheels";
import { SEASON_ENABLED } from "../flags";

export function rocketCount(s: SimState): number {
  const n = s.seasonRockets;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
}

export function rocketActionLabel(s: SimState, canAnimate: boolean): string | null {
  const n = rocketCount(s);
  const p = s.player;
  if (!SEASON_ENABLED || n === 0 || !canAnimate || s.interior || (p.mode !== "walk" && p.mode !== "ski")) return null;
  return `Light a rocket (${n} left)`;
}

export function rocketWheelSlots(s: SimState, light: () => void, canAnimate: boolean): EquipSlot[] {
  const n = rocketCount(s);
  if (!SEASON_ENABLED || n === 0) return [];
  return [
    {
      icon: "🎆",
      id: "season:rocket-light",
      label: "Light a rocket",
      sub: `${n} left`,
      disabled: rocketActionLabel(s, canAnimate) === null,
      showWhenDisabled: true,
      run: light,
    },
  ];
}
