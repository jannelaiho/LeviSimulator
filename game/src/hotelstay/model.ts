export type StayStep = "ski" | "desk" | "room" | "done";

// saved in the trip under `stay`
export interface StayState {
  v: 1;
  step: StayStep;
  /** the ride id the player arrived by; absent on saves made before bus and taxi arrivals got the errand */
  by?: string;
  /** a trip resumed with the room still waiting was told so once */
  told?: true;
}

export type WithStay = { stay?: StayState };

export const BASKET_EUR = 60;
/** metres from the hotel door at which the walk down counts as arrived */
export const HOTEL_NEAR_M = 40;
/** metres from the hotel door where nobody needs telling which way it is */
export const AT_DOOR_M = 14;
/** seconds a standing prompt stays on the prompt line before it fades */
export const PROMPT_S = 6;

export const LINES = {
  ski: (hasSkis: boolean) =>
    hasSkis ? "Ski down to the village: your hotel is at the bottom." : "Get skis, then head down to the village: your hotel is at the bottom.",
  hut: "Rent skis at the SkiBuddy hut up here, then ski down: your hotel is at the bottom.",
  desk: "Reception is straight ahead: check in.",
  deskOutside: "Check in at your hotel.",
  roomOutside: "Your room is waiting at your hotel.",
  room: "Take the lift up to your room.",
  checkedIn: "Room 214. The key is a plastic card. The lift up is here in the lobby.",
  basket: (eur: number) => `A welcome basket on the bed: wool socks, a candle that smells of pine and an envelope with €${eur}. “For your first night.”`,
} as const;

/** metres within which a ski hut is worth the walk before heading down */
export const HUT_NEAR_M = 150;

export function hutNear<T extends { x: number; z: number }>(huts: readonly T[], x: number, z: number): T | null {
  let best: T | null = null;
  let bd = HUT_NEAR_M;
  for (const h of huts) {
    const d = Math.hypot(h.x - x, h.z - z);
    if (d < bd) (bd = d), (best = h);
  }
  return best;
}

/** a helicopter drops them on the fell top, so they ski down first; bus and taxi leave them at the hotel door */
export const begin = (by = "helicopter"): StayState => ({ v: 1, step: by === "helicopter" ? "ski" : "desk", by });

export const active = (st: StayState | undefined): st is StayState => !!st && st.step !== "done";

/** Where the errand moves when the player is in this place; null = stay on the step. Only ever moves forward. */
export function next(st: StayState, at: { inHotel: boolean; distToHotel: number; inRoom: boolean }): StayStep | null {
  if (st.step === "ski" && (at.inHotel || at.distToHotel <= HOTEL_NEAR_M)) return "desk";
  return null;
}

export const checkInPending = (st: StayState | undefined): boolean => st?.step === "ski" || st?.step === "desk";

/** The line for a player who resumes away from the hotel: check-in every time, the room only once. */
export function remindOutside(st: StayState): string | null {
  if (st.step === "desk") return LINES.deskOutside;
  if (st.step !== "room" || st.told) return null;
  st.told = true;
  return LINES.roomOutside;
}

/** check-in is on offer only at the desk step */
export const canCheckIn = (st: StayState | undefined): boolean => st?.step === "desk";

/** the basket opens only after check-in, in the room */
export const canOpenBasket = (st: StayState | undefined, inRoom: boolean): boolean => st?.step === "room" && inRoom;

/** the room is one box beside the lobby: its centre x comes from the lobby lift's destination */
export const inRoomBox = (x: number, z: number, roomX: number): boolean => Math.abs(x - roomX) < 2.8 && Math.abs(z) < 2.5;

/** whether an airport arrival should start the errand: a character with nothing yet (not a veteran save flying in) and no earlier errand */
export const startsFor = (_rideId: string, st: StayState | undefined, isNew: boolean): boolean => !st && isNew;
