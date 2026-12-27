import type { EquipSlot } from "./wheels";

export const FISTS_UP_S = 8;

export const inFight = (sinceBlow: number, guarding: boolean, angry: number, roomFight: boolean): boolean =>
  sinceBlow < FISTS_UP_S || guarding || angry > 0 || roomFight;

export interface SwingPlace {
  touch: boolean;
  busy: boolean;
  outdoors: boolean;
  roomAllows: boolean;
}

export function emptyHandsSlot(at: SwingPlace, punch: () => void): EquipSlot {
  return at.touch && !at.busy && (at.outdoors || at.roomAllows)
    ? { icon: "hand", label: "Punch", sub: "put your fists up", run: punch }
    : { icon: "hand", label: "Hands free", sub: "already empty", disabled: true };
}
