import type { SimState } from "../sim";

/** the airport room's interior id; it is on the wire, so it never changes */
export const AIRPORT_ID = "airport";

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

export function beltStops(a: AirportState): boolean {
  if (a.bag !== "waiting") return false;
  a.bag = "lost";
  return true;
}

export function report(a: AirportState): boolean {
  if (a.bag !== "lost") return false;
  a.bag = "reported";
  return true;
}

export function callBack(a: AirportState): boolean {
  if (a.bag !== "lost" && a.bag !== "reported") return false;
  a.called = true;
  return true;
}

export function collect(a: AirportState): boolean {
  if (!a.called || (a.bag !== "lost" && a.bag !== "reported")) return false;
  a.bag = "found";
  return true;
}

export function leave(a: AirportState, ride: string): void {
  if (a.bag === "waiting") a.bag = "lost";
  a.ride = ride;
}

export interface Ride {
  id: string;
  label: string;
  price: number;
  caption: string;
  /** after the fade: where the player ends up (the usual Levi spawn by the hotel door); a promise holds the welcome back until a film is over */
  land?(s: SimState): void | Promise<void>;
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

export const BACK: Ride = {
  id: "back",
  label: "Lift back to Levi",
  caption: "Airport staff car · the driver is going to Levi anyway, and says so twice",
  price: 0,
  silent: true,
};

export const visiting = (a: AirportState | undefined): boolean => !!a && (!!a.ride || a.bag === "found");

export const ridesFor = (a: AirportState | undefined, rides: readonly Ride[]): Ride[] => (visiting(a) ? [BACK, ...rides.filter((r) => r.silent)] : [...rides]);

/** The lines the hall says, kept here so a test can check they name no keys (they read the same on a phone). */
export const LINES = {
  arrive: "Kittilä airport, −24 °C outside. Bags come out on belt 1, lost ones at the desk on the right. Buses and taxis to Levi: out the front doors.",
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
