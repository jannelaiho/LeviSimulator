/**
 * What players tell each other about the village minigames, over the quest relay (old clients ignore unknown quest
 * ids, so no new message tag). Plain functions and one small book, no three.js, so a unit test can run them.
 *
 * Mölkky (questId "molkky"); the player who started the game (the host) runs it: the turns, the knocks and the scores.
 * data[0] is always the host, data[1] the host's game number:
 *   open  [host, run, bet, turn, seats, friend1, friend2]  host: the game is on (every few seconds and on a roster change)
 *   prog  [host, run, pinsA, pinsB]                        host: where the pins stand now (with every third open)
 *   join  [host, run]                                      a player at the pitch asks for a seat
 *   mark  [host, run, seat, yawMrad, power‰, xCm, zCm]      a throw: the host's own or a local's, or a friend's
 *   done  [host, run, seat, pinsA, pinsB, seats, code, pts] host: the throw's result (code = next turn * 8 + winner + 2)
 *   leave [host, run]                                      host: the game is over or called off; a friend: I left
 * Seats are 0 the host, 1 and 2 the two locals, 3 and 4 the friends (an id of 0 = nobody); a friend keeps their seat
 * after leaving, out, so seat numbers never move. Everyone replays a throw with their own physics, and the host's
 * result then sets the pins where the host's fell, so all screens agree after every throw.
 *
 * Ice fishing (questId "icefish"):
 *   mark  [xCm, zCm]                       I sat down at a hole here
 *   done  [xCm, zCm, species, grams]       I landed a fish here (species = index in FISH_ORDER)
 */
import type { FishSpecies } from "../sim/minigames";

export { ICEFISH_QID, MOLKKY_QID } from "../net/protocol";
/** seats: the host, the two locals, then up to two friends */
export const MOLKKY_SEATS = 5;
export const FRIEND_SEAT0 = 3;
export const PIN_COUNT = 12;
/** a game nobody has heard of for this long is gone (the host resends open every OPEN_EVERY_S) */
export const OPEN_EVERY_S = 3;
export const GAME_LOST_S = 12;
/** players further than this from the pitch neither see nor join the game */
export const WATCH_M = 90;
export const JOIN_M = 12;
export const FISH_SEE_M = 80;
export const FISH_ORDER: readonly FishSpecies[] = ["ahven", "hauki", "siika", "made", "harjus", "nieria", "kultaahven"];

const B36 = 36;
const SPAN = B36 * B36;
/** pin offsets are sent in cm, shifted by this so the field (about −3 m … +9 m from the line) fits two base-36 digits */
const PIN_SHIFT_CM = 400;

const digits2 = (v: number): string => {
  const c = Math.max(0, Math.min(SPAN - 1, Math.round(v)));
  return (c < B36 ? "0" : "") + c.toString(B36);
};
const read2 = (s: string, i: number): number => {
  const v = parseInt(s.slice(i, i + 2), B36);
  return Number.isFinite(v) ? v : -1;
};

/**
 * Pins as two strings: pin n's offset from the throwing line (metres across, then along the lane) at index n − 1,
 * four base-36 digits a pin, six pins a string (24 characters, inside the relay's 32).
 */
export function packPins(pins: readonly { n: number; across: number; along: number }[]): [string, string] {
  const at: string[] = new Array(PIN_COUNT).fill("0000");
  for (const p of pins) if (p.n >= 1 && p.n <= PIN_COUNT) at[p.n - 1] = digits2(p.across * 100 + PIN_SHIFT_CM) + digits2(p.along * 100 + PIN_SHIFT_CM);
  return [at.slice(0, 6).join(""), at.slice(6).join("")];
}

export function unpackPins(a: unknown, b: unknown): { n: number; across: number; along: number }[] | null {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== 24 || b.length !== 24) return null;
  const s = a + b;
  const out: { n: number; across: number; along: number }[] = [];
  for (let i = 0; i < PIN_COUNT; i++) {
    const x = read2(s, i * 4),
      z = read2(s, i * 4 + 2);
    if (x < 0 || z < 0) return null;
    out.push({ n: i + 1, across: (x - PIN_SHIFT_CM) / 100, along: (z - PIN_SHIFT_CM) / 100 });
  }
  return out;
}

export interface SeatScore {
  score: number;
  misses: number;
  out: boolean;
}

/** Scores as one string, two base-36 digits a seat: score * 4 + misses, where 3 misses means out. */
export function packSeats(seats: readonly SeatScore[]): string {
  return seats.map((p) => digits2(Math.max(0, Math.min(50, p.score)) * 4 + (p.out ? 3 : Math.max(0, Math.min(2, p.misses))))).join("");
}

export function unpackSeats(s: unknown): SeatScore[] | null {
  if (typeof s !== "string" || s.length < 6 || s.length > MOLKKY_SEATS * 2 || s.length % 2) return null;
  const out: SeatScore[] = [];
  for (let i = 0; i < s.length; i += 2) {
    const v = read2(s, i);
    if (v < 0 || v > 50 * 4 + 3) return null;
    const m = v & 3;
    out.push({ score: v >> 2, misses: m, out: m === 3 });
  }
  return out;
}

export const resultCode = (next: number, winner: number): number => next * 8 + winner + 2;
export const readCode = (code: number): { next: number; winner: number } => ({ next: Math.floor(code / 8), winner: (code % 8) - 2 });

/** A game at the pitch that someone else hosts, as far as this player has heard. */
export interface HeardGame {
  host: number;
  run: number;
  bet: number;
  turn: number;
  seats: SeatScore[];
  friends: [number, number];
  heard: number;
}

/**
 * The host's answer to a join: the seat the asker gets (3 or 4), or -1. A player who is already in keeps their
 * seat; nobody gets in once the game is over, or when both friend seats were ever taken.
 */
export function seatFor(friends: readonly number[], id: number, over: boolean): number {
  if (id <= 0) return -1;
  const had = friends.indexOf(id);
  if (had >= 0) return FRIEND_SEAT0 + had;
  if (over) return -1;
  const free = friends.indexOf(0);
  return free < 0 ? -1 : FRIEND_SEAT0 + free;
}

/**
 * Which hosted game this player follows: the one it already follows while it lasts, else the first it hears.
 * onMsg returns the parsed message when it belongs to the followed game, so the caller only applies those.
 */
export class MolkkyFollow {
  game: HeardGame | null = null;

  constructor(private selfId: () => number) {}

  /** a message from player `id`; null when it is not about the game this player follows (or is malformed) */
  onMsg(
    id: number,
    op: string,
    data: readonly unknown[],
    now: number,
  ):
    | { op: "open"; game: HeardGame }
    | { op: "mark"; seat: number; yaw: number; power: number; x: number; z: number }
    | { op: "done"; seat: number; pins: { n: number; across: number; along: number }[]; seats: SeatScore[]; next: number; winner: number; pts: number }
    | { op: "leave"; who: number }
    | { op: "prog"; pins: { n: number; across: number; along: number }[] }
    | null {
    const host = data[0],
      run = data[1];
    if (typeof host !== "number" || typeof run !== "number" || host <= 0 || host === this.selfId()) return null;
    const g = this.game;
    if (op === "open") {
      if (id !== host || data.length !== 7) return null;
      if (g && (g.host !== host || g.run !== run) && now - g.heard < GAME_LOST_S) return null;
      const seats = unpackSeats(data[4]);
      const [bet, turn, f1, f2] = [data[2], data[3], data[5], data[6]];
      if (!seats || typeof bet !== "number" || typeof turn !== "number" || typeof f1 !== "number" || typeof f2 !== "number") return null;
      if (turn < 0 || turn >= seats.length) return null;
      const game: HeardGame = { host, run, bet: Math.max(0, Math.min(20, bet)), turn, seats, friends: [f1, f2], heard: now };
      this.game = game;
      return { op, game };
    }
    if (!g || g.host !== host || g.run !== run) return null;
    if (op === "prog") {
      const pins = id === host && data.length === 4 ? unpackPins(data[2], data[3]) : null;
      return pins ? { op, pins } : null;
    }
    if (op === "leave") {
      if (id === host) this.game = null;
      return { op, who: id };
    }
    if (op === "mark") {
      const [seat, yaw, power, x, z] = data.slice(2) as number[];
      if (data.length !== 7 || ![seat, yaw, power, x, z].every((v) => typeof v === "number")) return null;
      if (seat < 0 || seat >= g.seats.length) return null;
      // the host throws for itself and the locals, a friend only from their own seat
      if (id === host ? seat >= FRIEND_SEAT0 : g.friends[seat - FRIEND_SEAT0] !== id) return null;
      return { op, seat, yaw: yaw / 1000, power: Math.max(0, Math.min(1, power / 1000)), x: x / 100, z: z / 100 };
    }
    if (op === "done") {
      if (id !== host || data.length !== 8) return null;
      const pins = unpackPins(data[3], data[4]);
      const seats = unpackSeats(data[5]);
      const [seat, code, pts] = [data[2], data[6], data[7]];
      if (!pins || !seats || typeof seat !== "number" || typeof code !== "number" || typeof pts !== "number") return null;
      const { next, winner } = readCode(code);
      if (next < 0 || next >= seats.length || winner < -2 || winner >= seats.length) return null;
      g.seats = seats;
      g.turn = next;
      g.heard = now;
      return { op, seat, pins, seats, next, winner, pts };
    }
    return null;
  }

  /** forget a game whose host has gone quiet; true when one was dropped */
  expire(now: number): boolean {
    if (!this.game || now - this.game.heard < GAME_LOST_S) return false;
    this.game = null;
    return true;
  }

  /** the seat this player has in the followed game, or -1 */
  mySeat(): number {
    const g = this.game;
    const i = g ? g.friends.indexOf(this.selfId()) : -1;
    return i < 0 ? -1 : FRIEND_SEAT0 + i;
  }
}
