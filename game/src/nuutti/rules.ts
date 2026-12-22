import type { ItemId, SimState } from "../sim/types";
import { ITEMS } from "../sim/items";
import { POCKET } from "../loot/defs";

export const GOATS = 4;
export const START_H = 16;
export const END_H = 24;
export const REACH_M = 3.6;
export const DOOR_M = 5;
export const FRIEND_M = 3;
export const BUS_FARE = 13;
export const SHARE = 15;
export const DANCE_S = 12;
export const KNOCK_AGAIN_S = 20;

export interface NuuttiState {
  day: number;
  /** 0 not met, 1 fed, 2 they found nothing and helped themselves */
  met: 0 | 1 | 2;
  took: string;
  coat: boolean;
  asked: number;
}

export const newEvening = (day: number): NuuttiState => ({ day, met: 0, took: "", coat: false, asked: 0 });

const isCount = (v: unknown, below: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < below;

export function readEvening(saved: unknown): NuuttiState | null {
  if (typeof saved !== "object" || saved === null) return null;
  const { day, met, took, coat, asked } = saved as Partial<Record<keyof NuuttiState, unknown>>;
  if (!isCount(day, Number.MAX_SAFE_INTEGER) || !isCount(met, 3) || !isCount(asked, 1 << 16)) return null;
  return { day, met: met as 0 | 1 | 2, took: typeof took === "string" ? took : "", coat: coat === true && met === 1, asked };
}

export interface Leftover {
  name: string;
  hand: ItemId | null;
  pocket: number;
}

const EDIBLE = ["pulla", "sausage"] as const;

/** Writes what the player could give away into `out`; allocation-free, the prompt asks every frame. */
export function leftoverOf(s: SimState, out: Leftover): boolean {
  out.hand = null;
  out.pocket = -1;
  const pocket = s.loot?.pocket;
  if (pocket)
    for (let i = 0; i < pocket.length; i++)
      for (const id of EDIBLE)
        if (pocket[i].id === id && pocket[i].n > 0) {
          out.pocket = i;
          out.name = POCKET[id].name.toLowerCase();
          return true;
        }
  const hand = s.carry?.hand;
  if (!hand || hand.sips <= 0) return false;
  out.hand = hand.item;
  out.name = (ITEMS[hand.item].short ?? ITEMS[hand.item].name).toLowerCase();
  return true;
}

export function takeLeftover(s: SimState, l: Leftover): void {
  if (l.hand) {
    if (s.carry) s.carry.hand = null;
    return;
  }
  const pocket = s.loot?.pocket;
  const it = pocket?.[l.pocket];
  if (pocket && it && --it.n <= 0) pocket.splice(l.pocket, 1);
}

export const LINES = {
  walk: [
    '"Which one of you has the ticket home?"',
    '"In Ostrobothnia the cabins are closer together."',
    '"I cannot see anything. I have not seen anything since Oulu."',
    '"The driver made us put the horns in the luggage."',
  ],
  door: [
    '"Good evening from Nuutti! Is there any ham left?"',
    '"We came nine hours by bus. We can smell the casserole."',
    '"Christmas ends tonight. We are here for what remains of it."',
    '"Mä-ä-ä. That means open the door."',
  ],
  fed: ['"Now it is over. Good Christmas. Seven out of ten."', '"Next year with mustard."', '"He is dancing. He is sixty-eight."'],
  gave: (what: string) => `They pass your ${what} from goat to goat. Christmas is now officially over. They have a spare coat, if you want one.`,
  back: (what: string, decor: string) => `They pass your ${what} from goat to goat and give back the ${decor}. One corner is chewed.`,
  tookDecor: (decor: string) => `Nothing left? Then the goats take the ${decor}. It is your turn to find something for them before midnight.`,
  tookFare: (eur: number) => `Nothing left? Then the goats take €${eur} for the bus home. They write you a receipt.`,
  broke: "Nothing left, and an empty wallet. The goats look at each other. The one made of straw pats your shoulder.",
  coat: "The coat weighs eleven kilos and has been worn since 1954. The mask was a ham box this morning. Follow the goats to the next door.",
  off: "You give the coat back. You will smell of it until Easter.",
  gone: "The bus is leaving, and the coat goes with it.",
  share: [
    (eur: number) => `They open, shout, shut, and open again with a whole casserole. Your share: €${eur} and a prune.`,
    (eur: number) => `"We thought you were the cleaner." Your share: €${eur} and the heel of a ham.`,
    (eur: number) => `They ask if this is an app. Your share: €${eur} and half a gingerbread house.`,
    (eur: number) => `A child asks the straw one if it is real. Nobody answers. Your share: €${eur} and cold rice porridge.`,
  ],
  heard: "Something is knocking on your door. It has horns.",
  heardBand: "Something is knocking on the cabin door. It has several pairs of horns.",
  gaveFriend: (what: string, nick: string) => `${nick} eats your ${what} through the mask. You decide not to look.`,
  gotFromFriend: (nick: string) => `Leftovers from ${nick}. You eat them through the slot in the ham box.`,
} as const;
