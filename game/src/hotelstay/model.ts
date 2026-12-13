/**
 * Hotel stay: the guided errand after a helicopter arrival from the airport. The helicopter sets the player down on the
 * fell top, so they never pass the hotel; this walks them down to it, through check-in, up to the room and to a welcome
 * basket. Plain rules over a small save field so it can be tested without a browser; hotelstay.feature.ts feeds it.
 */

export type StayStep = "ski" | "desk" | "room" | "done";

/** lives in the saved trip as `stay`; absent for anyone who did not arrive by helicopter */
export interface StayState {
  v: 1;
  step: StayStep;
  /** the ride id the player arrived by; absent on saves made before bus and taxi arrivals got the errand */
  by?: string;
}

export type WithStay = { stay?: StayState };

/** euros in the welcome basket */
export const BASKET_EUR = 60;
/** metres from the hotel door at which the walk down counts as arrived */
export const HOTEL_NEAR_M = 40;
/** seconds a standing prompt stays on the prompt line before it fades */
export const PROMPT_S = 6;

/** the reception counter's subtitle in a hotel (interiors/index.ts), where the check-in row is added */
export const DESK_SUB = "reception · ski storage";
export const CHECKIN_ROW = "stay:checkin";

export const LINES = {
  ski: (hasSkis: boolean) =>
    hasSkis ? "Ski down to the village: your hotel is at the bottom." : "Get skis, then head down to the village: your hotel is at the bottom.",
  desk: "Reception is straight ahead: check in.",
  deskOutside: "Check in at your hotel.",
  roomOutside: "Your room is waiting at your hotel.",
  room: "Take the lift up to your room.",
  checkedIn: "Room 214. The key is a plastic card and the lift is behind you.",
  basket: (eur: number) => `A welcome basket on the bed: wool socks, a candle that smells of pine and an envelope with €${eur}. “For your first night.”`,
} as const;

/** a helicopter drops them on the fell top, so they ski down first; bus and taxi leave them at the hotel door */
export const begin = (by = "helicopter"): StayState => ({ v: 1, step: by === "helicopter" ? "ski" : "desk", by });

export const active = (st: StayState | undefined): st is StayState => !!st && st.step !== "done";

/** Where the errand moves when the player is in this place; null = stay on the step. Only ever moves forward. */
export function next(st: StayState, at: { inHotel: boolean; distToHotel: number; inRoom: boolean }): StayStep | null {
  if (st.step === "ski" && (at.inHotel || at.distToHotel <= HOTEL_NEAR_M)) return "desk";
  return null;
}

/** check-in is still ahead (walking down or at the desk) */
export const checkInPending = (st: StayState | undefined): boolean => st?.step === "ski" || st?.step === "desk";

/** the check-in row is on offer only at the desk step */
export const canCheckIn = (st: StayState | undefined): boolean => st?.step === "desk";

/** the basket opens only after check-in, in the room */
export const canOpenBasket = (st: StayState | undefined, inRoom: boolean): boolean => st?.step === "room" && inRoom;

/** the room is one box beside the lobby: its centre x comes from the lobby lift's destination */
export const inRoomBox = (x: number, z: number, roomX: number): boolean => Math.abs(x - roomX) < 2.8 && Math.abs(z) < 2.5;

/** whether an airport arrival should start the errand: a character with nothing yet (not a veteran save flying in) and no earlier errand */
export const startsFor = (_rideId: string, st: StayState | undefined, isNew: boolean): boolean => !st && isNew;
