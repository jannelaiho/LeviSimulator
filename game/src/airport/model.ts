/**
 * Kittilä airport, where a new trip starts: the arrivals hall's rules as plain data, so they can be tested without a
 * browser. airport.feature.ts runs them; the room is laid out in layout.ts and drawn by props.ts.
 */
import type { SimState } from "../sim";

/** the airport room's interior id; it is on the wire, so it never changes */
export const AIRPORT_ID = "airport";

/**
 * Your suitcase. It never comes out: "waiting" until you watch the belt stop or walk out, then "lost", and
 * "reported" once the lost-luggage form is filled. "found" is for whatever later brings it back.
 */
export type BagState = "waiting" | "lost" | "reported" | "found";

/** lives in the saved trip as `airport`; absent on trips that did not start at the airport */
export interface AirportState {
  v: 1;
  bag: BagState;
  /** the lost-luggage reference, fixed when the trip starts so a later encounter can quote it */
  ref: string;
  /** how the player left for Levi, once they have */
  ride?: string;
  /** the desk has rung to say the bag turned up; stays set once the bag is collected */
  called?: boolean;
}

export type WithAirport = SimState & { airport?: AirportState };

/** seconds at the belt before it stops without your bag */
export const BELT_WAIT_S = 7;
/** metres from the belt spot that count as walking away from it */
export const BELT_LEAVE_M = 3.5;

export function newAirport(seed: number): AirportState {
  const n = Math.floor((((seed >>> 0) * 2654435761) >>> 0) % 90000) + 10000;
  return { v: 1, bag: "waiting", ref: `KTTAY${n}` };
}

export const inAirport = (s: SimState): boolean => s.interior?.id === AIRPORT_ID;

/** The belt stopped: your bag was not on it. Returns false when there is nothing to lose. */
export function beltStops(a: AirportState): boolean {
  if (a.bag !== "waiting") return false;
  a.bag = "lost";
  return true;
}

/** The form is filled. Returns false unless the bag is known to be missing and not yet reported. */
export function report(a: AirportState): boolean {
  if (a.bag !== "lost") return false;
  a.bag = "reported";
  return true;
}

/** The airport rings: the missing bag has turned up. Returns false when there is no missing bag to ring about. */
export function callBack(a: AirportState): boolean {
  if (a.bag !== "lost" && a.bag !== "reported") return false;
  a.called = true;
  return true;
}

/** The player takes the bag from the desk. Returns false unless the desk has rung. */
export function collect(a: AirportState): boolean {
  if (!a.called || (a.bag !== "lost" && a.bag !== "reported")) return false;
  a.bag = "found";
  return true;
}

/** Leaving the hall: a bag never seen on the belt is lost all the same. */
export function leave(a: AirportState, ride: string): void {
  if (a.bag === "waiting") a.bag = "lost";
  a.ride = ride;
}

/** A way into Levi from the doors. Another feature can add one (see the handle in airport.feature.ts). */
export interface Ride {
  id: string;
  label: string;
  price: number;
  /** what the black screen says on the way */
  caption: string;
  /** after the fade: where the player ends up (the usual Levi spawn by the hotel door); a promise holds the welcome back until a film is over */
  land?(s: SimState): void | Promise<void>;
  /** the ride lands somewhere other than the hotel, so the hotel welcome is left out */
  silent?: boolean;
}

export const RIDES: readonly Ride[] = [
  {
    id: "bus",
    label: "Airport bus to Levi",
    price: 9,
    caption: "Airport bus · 15 km of snow, one reindeer on the road, a driver who has seen everything",
  },
  {
    id: "taxi",
    label: "Taxi to Levi",
    price: 85,
    caption: "Taxi · the driver says one word in 15 km. The word is “cold”",
  },
];

/** The lines the hall says, kept here so a test can check they name no keys (they read the same on a phone). */
export const LINES = {
  arrive: "Kittilä airport, −24 °C outside. Your bag should come out on belt 1. Buses and taxis to Levi: out the front doors.",
  beltStart: "You stand at belt 1. Skis, a cello case, someone's frozen fish. Not your bag. Yet.",
  beltStop: "The belt stops. Everyone else has their bag. Yours is having a holiday of its own somewhere. The lost-luggage desk is on the right.",
  beltGiveUp: "You give up on the belt. It does not notice.",
  beltAgain: "The belt is empty and still. Your bag is not hiding under it.",
  reported: (ref: string) => `Form filled. Reference ${ref}. "We call when it comes. Usually it comes. Usually." Until then: the clothes you stand in.`,
  reportedAgain: (ref: string) => `"Reference ${ref}. Still nothing. We call. Go and ski."`,
  noBagYet: 'Lost luggage: "Have you waited at the belt? Wait at the belt. Then come back and be sad here."',
  leftBag: "You walk out without your bag. It was not on the belt anyway.",
  broke: (price: number) => `The driver wants €${price}. You do not have it. The bus is €9 and kinder.`,
} as const;
