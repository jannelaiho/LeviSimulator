/**
 * (outgames) Outdoor minigames, sim side: ice fishing (pilkkiminen) gear, the catch cooler, personal records,
 * selling / showing off the catch, and mölkky stakes. Plain serialisable data on SimState.minigames.
 *
 * The games themselves (jigging rhythm, reeling, pin physics, turn order) run render-side in src/minigames;
 * every change to money / fun / items / records comes through { type: "minigame", cmd } commands here.
 */
import { clamp, pick, toast } from "./state";
import type { SimState } from "./types";
import { reportScore } from "../scores/report"; // (scores) biggest fish

export type FishSpecies = "ahven" | "hauki" | "siika" | "made" | "harjus" | "nieria" | "kultaahven";

export interface FishDef {
  fi: string;
  en: string;
  /** relative bite chance */
  w: number;
  min: number;
  max: number;
  /** (made-up) lake record, kg */
  record: number;
  /** €/kg the kitchen pays (the hut pays 60 %) */
  price: number;
}

export const FISH: Record<FishSpecies, FishDef> = {
  ahven: { fi: "Ahven", en: "perch", w: 52, min: 0.06, max: 1.6, record: 1.94, price: 9 },
  hauki: { fi: "Hauki", en: "pike", w: 15, min: 0.5, max: 11, record: 13.7, price: 7 },
  siika: { fi: "Siika", en: "whitefish", w: 12, min: 0.25, max: 2.8, record: 3.4, price: 14 },
  made: { fi: "Made", en: "burbot", w: 9, min: 0.3, max: 3.5, record: 4.6, price: 12 },
  harjus: { fi: "Harjus", en: "grayling", w: 7, min: 0.2, max: 1.4, record: 1.8, price: 16 },
  nieria: { fi: "Nieriä", en: "arctic char", w: 4.5, min: 0.4, max: 4, record: 5.2, price: 22 },
  kultaahven: { fi: "Kulta-ahven", en: "golden perch (legendary)", w: 0.5, min: 0.8, max: 2.6, record: 2.9, price: 60 },
};

export const GEAR_PRICE = 12;

export interface Fish {
  sp: FishSpecies;
  kg: number;
}

export interface MinigameState {
  pilkki: boolean;
  auger: boolean;
  cooler: Fish[];
  /** personal best per species (kg) */
  best: Partial<Record<FishSpecies, number>>;
  caught: number;
  /** game minute of the last show-off (fun only once in a while) */
  showT: number;
  molkky: { played: number; won: number };
}

export type MinigameCommand =
  | { a: "buyGear" }
  | { a: "catch"; sp: FishSpecies; kg: number }
  | { a: "sell"; where: "hut" | "kitchen" }
  | { a: "showOff"; audience: number }
  /** pay the stake when a mölkky game starts */
  | { a: "molkkyStake"; bet: number }
  /** a mölkky game ended (pot = what the winner takes, only paid when won) */
  | { a: "molkkyEnd"; won: boolean; bet: number; pot: number; quit?: boolean };

export function minigamesOf(s: SimState): MinigameState {
  return (s.minigames ??= { pilkki: false, auger: false, cooler: [], best: {}, caught: 0, showT: -999, molkky: { played: 0, won: 0 } });
}

export const coolerValue = (m: MinigameState, where: "hut" | "kitchen"): number =>
  Math.round(m.cooler.reduce((a, f) => a + f.kg * FISH[f.sp].price, 0) * (where === "hut" ? 0.6 : 1));

export const fishName = (f: Fish): string => `${FISH[f.sp].fi} (${FISH[f.sp].en}), ${f.kg.toFixed(2)} kg`;

export function applyMinigameCommand(s: SimState, c: MinigameCommand): void {
  const m = minigamesOf(s);
  const st = s.stats;
  switch (c.a) {
    case "buyGear": {
      if (m.pilkki && m.auger) return;
      if (st.money < GEAR_PRICE) return toast(s, 'Pilkki-Pekka: "No money, no fish. That\'s the Lappish way."', "bad");
      st.money -= GEAR_PRICE;
      m.pilkki = m.auger = true;
      toast(s, `You rent a pilkki rod, a bucket and a hand auger (€${GEAR_PRICE}). Pekka: "Drill where the ice is thick. Not where I'm standing."`, "good");
      return;
    }
    case "catch": {
      const d = FISH[c.sp];
      if (!d || !m.pilkki || !(c.kg > 0)) return;
      const kg = Math.round(clamp(c.kg, d.min, d.max) * 100) / 100;
      m.cooler.push({ sp: c.sp, kg });
      reportScore("fish.big", kg, `${d.fi} (${d.en.replace(/ \(.*/, "")})`); // (scores)
      if (m.cooler.length > 30) m.cooler.shift();
      m.caught++;
      const prev = m.best[c.sp] ?? 0;
      let fun = 2 + kg * 1.5 + (c.sp === "kultaahven" ? 25 : 0);
      if (kg > prev) {
        m.best[c.sp] = kg;
        if (prev > 0) {
          fun += 5;
          toast(s, `New personal record: ${d.fi} ${kg.toFixed(2)} kg (was ${prev.toFixed(2)})!`, "good");
        }
      }
      if (kg > d.record) {
        fun += 30;
        toast(s, `LAKE RECORD! ${d.fi} ${kg.toFixed(2)} kg beats the ${d.record} kg legend on the hut wall. Pekka will never believe this.`, "good");
      }
      st.fun += fun;
      return;
    }
    case "sell": {
      if (!m.cooler.length) return;
      const v = coolerValue(m, c.where);
      const n = m.cooler.length;
      m.cooler = [];
      st.money += v;
      st.fun += 2;
      toast(
        s,
        c.where === "kitchen"
          ? `The chef weighs your ${n} fish with a professional frown and pays €${v}. "Tonight's special: whatever this is."`
          : `Pilkki-Pekka buys your ${n} fish for €${v}. "I'll sell them back to you smoked. Twice the price."`,
        "good",
      );
      return;
    }
    case "showOff": {
      if (!m.cooler.length) return;
      if (s.time - m.showT < 3) return;
      m.showT = s.time;
      const best = m.cooler.reduce((a, f) => (f.kg * FISH[f.sp].price > a.kg * FISH[a.sp].price ? f : a));
      st.fun += Math.min(8, 1 + best.kg * 1.2 + c.audience);
      if (!c.audience)
        toast(
          s,
          pick(s, ["You hold up your fish to nobody. The fish is also unimpressed.", "You show your catch to a lamp post. It says nothing. Typical Finn."]),
        );
      return;
    }
    case "molkkyStake": {
      const bet = clamp(Math.round(c.bet), 0, 20);
      if (bet > st.money) return;
      st.money -= bet;
      m.molkky.played++;
      return;
    }
    case "molkkyEnd": {
      const bet = clamp(Math.round(c.bet), 0, 20);
      if (c.won) {
        m.molkky.won++;
        st.money += clamp(Math.round(c.pot), 0, bet * 4);
        st.fun += 15;
      } else st.fun += c.quit ? 0 : 5;
      return;
    }
  }
}
