/**
 * Sim side of the found things: plain serialisable state on SimState.loot (optional: old saves lack it).
 *
 *  - taken: which of today's loot spots are gone (yours and, online, everyone's in the room); `key` = room + world
 *    day, so a new day (or another room) starts with a full world again.
 *  - pocket: up to POCKET_MAX small things (equipment-wheel slots, src/player/wheels.ts equipExtras). Weapons are
 *    not here: a found weapon is crime.weapon like any shovel (src/sim/crime.ts).
 *  - lamp: the headlamp is switched on.
 * No three.js. The render / input side is src/loot/index.ts.
 */
import type { SimState, SimWorld } from "../sim/types";
import { clamp, pick, toast } from "../sim/state";
import { noteHand } from "../sim/carry";
import { applyCrimeCommand, crimeOf } from "../sim/crime";
import { addHeat } from "../sim/wanted";
import { brawlState } from "../sim/brawl";
import { POCKET, POCKET_MAX, WALLET_OWNERS, isPocketId, type PocketId } from "./defs";
import { GUNS, WEAPONS, isGun, type GunId } from "../combat/weapons";
import { wx } from "../weather/state";

export interface PocketItem {
  id: PocketId;
  n: number;
  owner?: number;
}

export interface LootState {
  key: string;
  taken: number[];
  pocket: PocketItem[];
  lamp?: boolean;
}

export type LootCommand =
  | { a: "taken"; key: string; idx: number[] }
  | { a: "pocket"; id: PocketId; owner?: number }
  | { a: "gun"; id: GunId }
  | { a: "use"; i: number }
  | { a: "spend"; i: number }
  | { a: "remove"; i: number }
  | { a: "return"; i: number }
  | { a: "lamp" }
  | { a: "flare" }
  | { a: "pebble" }
  | { a: "unground"; id: number };

export function lootOf(s: SimState): LootState {
  return (s.loot ??= { key: "", taken: [], pocket: [] });
}

const FOOD_LINES = ["Your knees stop shaking.", "You feel 12 % more Finnish.", "Somewhere, a grandmother approves.", "Sisu restored."];

function heal(s: SimState, amount: number): void {
  const b = brawlState(s);
  b.groggy = Math.max(0, (b.groggy ?? 0) - amount);
  b.stunRecent = Math.max(0, (b.stunRecent ?? 0) - amount * 2);
  b.dignity = clamp(b.dignity + amount * 10, 0, 100);
}

export function applyLootCommand(s: SimState, cmd: LootCommand, w: SimWorld): void {
  const L = lootOf(s);
  const st = s.stats;
  switch (cmd.a) {
    case "taken": {
      if (typeof cmd.key !== "string" || !Array.isArray(cmd.idx)) return;
      if (L.key !== cmd.key) {
        L.key = cmd.key;
        L.taken = [];
      }
      for (const i of cmd.idx) if (Number.isInteger(i) && i >= 0 && i < 512 && !L.taken.includes(i)) L.taken.push(i);
      return;
    }
    case "pocket": {
      if (!isPocketId(cmd.id) || L.pocket.length >= POCKET_MAX) return;
      const def = POCKET[cmd.id];
      L.pocket.push({ id: cmd.id, n: def.uses, ...(cmd.id === "wallet" ? { owner: Math.max(0, Math.min(WALLET_OWNERS.length - 1, cmd.owner ?? 0)) } : {}) });
      toast(s, `${def.found} (Hold I to use it.)`, "good");
      return;
    }
    case "gun": {
      if (!isGun(cmd.id)) return;
      const c = crimeOf(s);
      const g = (c.guns ??= {});
      if (g[cmd.id] !== undefined) {
        toast(s, `You already have ${WEAPONS[cmd.id].a}.`, "info");
        return;
      }
      const def = GUNS[cmd.id];
      g[cmd.id] = cmd.id === "flaregun" ? 1 : def.box;
      if (def.mag) (c.loaded ??= {})[cmd.id] = Math.min(def.mag, g[cmd.id]!);
      toast(s, `You find ${WEAPONS[cmd.id].a} with ${g[cmd.id]} ${def.ammoName}. Hold I to draw it.`, "good");
      return;
    }
    case "remove":
      if (L.pocket[cmd.i]?.id === "headlamp") L.lamp = false;
      L.pocket.splice(cmd.i, 1);
      return;
    case "spend": {
      const it = L.pocket[cmd.i];
      if (!it) return;
      if (--it.n <= 0) L.pocket.splice(cmd.i, 1);
      return;
    }
    case "lamp":
      if (!L.pocket.some((q) => q.id === "headlamp")) L.lamp = false;
      else L.lamp = !L.lamp;
      return;
    case "flare": {
      const c = crimeOf(s);
      const g = (c.guns ??= {});
      const had = g.flaregun !== undefined;
      g.flaregun = (g.flaregun ?? 0) + 1;
      toast(
        s,
        had
          ? "A spare flare, still sealed. +1 flare."
          : "An orange flare pistol with one flare, left in a rescue box. Hold I to draw it. One shot: make it count.",
        "good",
      );
      return;
    }
    case "unground": {
      const c = crimeOf(s);
      c.ground = c.ground.filter((g) => g.id !== cmd.id);
      return;
    }
    case "pebble": {
      const c = crimeOf(s);
      const wp = c.weapon;
      if (!wp || wp.id !== "slingshot") return;
      if (--wp.dur <= 0) {
        c.weapon = null;
        toast(s, WEAPONS.slingshot.breakText ?? "Out of pebbles.", "info");
      }
      return;
    }
    case "return": {
      const it = L.pocket[cmd.i];
      if (!it || it.id !== "wallet") return;
      L.pocket.splice(cmd.i, 1);
      const o = WALLET_OWNERS[it.owner ?? 0];
      const reward = 10 + Math.floor(s.time % 7) * 2;
      applyCrimeCommand(
        s,
        {
          a: "gain",
          amount: reward,
          text: `${o.name} the ${o.label} nearly cries. "Kiitos! Kiitos!" They press €${reward} finder's fee into your hand. The village hears about it. (Less heat.)`,
          kind: "good",
        },
        w,
      );
      addHeat(s, -15);
      st.fun += 2;
      return;
    }
    case "use": {
      const it = L.pocket[cmd.i];
      if (!it) return;
      const spend = () => {
        if (--it.n <= 0) L.pocket.splice(L.pocket.indexOf(it), 1);
      };
      switch (it.id) {
        case "thermos":
          if (s.coat) s.coat.chill = Math.max(0, s.coat.chill - 30);
          st.intox = clamp(st.intox - 8, 0, 100);
          noteHand(s, "drink", "thermos");
          toast(
            s,
            `A cup of thermos coffee, black as polar night. Warm all the way down, and the world wobbles a little less.${it.n > 1 ? " One cup left." : " The thermos is empty."}`,
            "good",
          );
          spend();
          return;
        case "sausage":
          heal(s, 0.6);
          st.intox = clamp(st.intox - 5, 0, 100);
          if (s.coat) s.coat.chill = Math.max(0, s.coat.chill - 10);
          st.fun += 1;
          noteHand(s, "eat", "sausage");
          toast(s, `Makkara! Charred outside, mysterious inside. ${pick(s, FOOD_LINES)}`, "good");
          spend();
          return;
        case "pulla":
          heal(s, 0.4);
          st.intox = clamp(st.intox - 3, 0, 100);
          st.fun += 1;
          noteHand(s, "eat", "pulla");
          toast(s, `Cardamom pulla. ${pick(s, FOOD_LINES)}`, "good");
          spend();
          return;
        case "warmers": {
          if (s.coat) s.coat.chill = Math.max(0, s.coat.chill - 45);
          const cold = wx.kind === "cold";
          wx.battery = Math.min(100, wx.battery + (cold ? 30 : 10));
          toast(
            s,
            `You crack a hand warmer: one in your mitten, one taped to your phone.${cold ? " In this cold snap the battery perks right up." : ""}${it.n > 1 ? " One left." : ""}`,
            "good",
          );
          spend();
          return;
        }
        case "wallet": {
          const amt = 20 + Math.floor((s.time * 7.3) % 41);
          spend();
          applyCrimeCommand(
            s,
            {
              a: "gain",
              amount: amt,
              crime: true,
              heat: 6,
              reason: "keeping a lost wallet",
              text: `You pocket the €${amt} and drop the wallet in a bin. Somewhere, ${WALLET_OWNERS[it.owner ?? 0].name} is retracing their steps.`,
            },
            w,
          );
          return;
        }
        case "skipass":
          spend();
          if (!st.hasLiftPass) {
            st.hasLiftPass = true;
            toast(s, "You clip the lost day pass to your jacket. The lifts beep green. The photo is a bearded man called Teuvo. Act natural.", "good");
          } else
            applyCrimeCommand(
              s,
              {
                a: "gain",
                amount: 5,
                text: "You already have a pass. The ticket office gives you €5 for handing it in. Honesty: rewarded, modestly.",
                kind: "good",
              },
              w,
            );
          return;
        default:
          return;
      }
    }
  }
}
