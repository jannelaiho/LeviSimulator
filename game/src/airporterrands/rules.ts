/** the compensation at the desk, and what the bag held, in whole euros */
export const BAG_FEE = 45;
/** the fare and the most a quick run adds to it */
export const FLIGHT_FEE = 50;
export const FLIGHT_TIP = 40;
/** metres from the tourist that E reaches them, and from the airport door that the hall opens */
export const TOURIST_REACH = 3.5;
export const DOOR_REACH = 3.5;
/** seconds of running a player gets: the walk at a jog, and some slack */
export const SLACK_S = 25;
export const JOG_MPS = 3.5;
/** real seconds in the village before the airport rings: a call during the ride there makes no sense */
export const SETTLE_S = 60;
export const settling = (left: number, inVillage: boolean, dt: number): number => (inVillage ? Math.max(0, left - dt) : SETTLE_S);
/** metres the tourist trails behind the player */
export const TRAIL_M = 1.6;

export const runLimit = (metres: number): number => Math.round(SLACK_S + Math.max(0, metres) / JOG_MPS);

export const tip = (left: number, limit: number): number => (limit > 0 && left > 0 ? Math.round((FLIGHT_TIP * Math.min(1, left / limit)) / 5) * 5 : 0);

export const LINES = {
  call: "Kittilä airport called: a bag with your reference has turned up. The lost-luggage desk has it.",
  collect: (eur: number) =>
    `The clerk lifts your bag onto the desk. One sock is missing, a tin of reindeer pâté has been added, and €${eur} comes with an apology form. Welcome, bag.`,
  start: (secs: number) => `"My flight leaves soon!" Run with them to the airport door, ${secs} seconds. They are right behind you.`,
  win: (eur: number) => `The tourist waves from the gate and hands you €${eur}. "Best taxi in Lapland, and you did not even charge a fare."`,
  late: "The departures board flips to GATE CLOSED. The tourist sits down on their suitcase and starts to laugh, then to cry, then to look up trains.",
  hurry: "10 seconds. The tourist is already counting the ways to miss this flight.",
} as const;
