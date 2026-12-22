import type { SimState } from "../sim/types";
import { cabinOf, minutesToCheckOut, RENT_NIGHTS, RENT_PRICE } from "./catalogue";
import { cabinOfRoom, type Guests, inOwnRoom, parseRoom } from "./guests";

/** sim minutes before noon when a host inside hears that the rent runs out: a real minute */
export const WARN_MIN = 30;
const ENDED_KEEP = 16;

export interface CheckOutStep {
  /** null leaves an earlier notice as it is, "" takes it back */
  say: string | null;
  out: boolean;
}
const STAY: CheckOutStep = { say: null, out: false };

/** Nobody stays in a cabin whose key has gone back, host or guest. */
export class CheckOut {
  /** friends' rooms whose key went back, with the friend's name; whoever is in one, or still on the way in, goes out */
  private readonly ended = new Map<string, string>();
  private warned = 0;
  private told = "";

  /** A friend says that the key to a room is gone. True when this player had an invitation there. */
  hear(guests: Guests, id: number, nick: string, room: unknown, senderInside: boolean): boolean {
    if (typeof room !== "string") return false;
    const other = guests.hasPass(room);
    const invited = guests.ended(id, room, nick);
    if ((invited || (!other && senderInside)) && !guests.hasPass(room)) {
      this.ended.set(room, nick);
      if (this.ended.size > ENDED_KEEP) this.ended.delete(this.ended.keys().next().value as string);
    }
    return invited;
  }

  welcomeAgain(room: string): void {
    this.ended.delete(room);
  }

  step(s: SimState): CheckOutStep {
    const id = s.interior?.id;
    const cabin = id ? cabinOfRoom(id) : null;
    if (!id || !cabin) {
      this.told = "";
      return STAY;
    }
    if (inOwnRoom(s, id)) {
      const until = cabinOf(s).rent?.until ?? 0;
      const left = minutesToCheckOut(s, cabin);
      if (left === null || left > WARN_MIN || this.warned === until) return STAY;
      this.warned = until;
      return { say: `Check-out is at noon today. ${RENT_NIGHTS} more nights are €${RENT_PRICE}: open Cabins on your phone.`, out: false };
    }
    if (id === cabin || parseRoom(id)?.token === cabinOf(s).room) return { say: "", out: true };
    const host = this.ended.get(id);
    if (host === undefined) return STAY;
    const say = this.told === id ? null : `Check-out: ${host}'s key goes back, so everybody out.`;
    this.told = id;
    return { say, out: true };
  }
}
