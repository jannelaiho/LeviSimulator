import type { SimState, SimWorld } from "../sim/types";
import { clamp, pick, toast } from "../sim/state";
import { noteHand } from "../sim/carry";
import { grantLiftPass } from "../sim/liftPass";
import { applyCrimeCommand, crimeOf } from "../sim/crime";
import { addHeat } from "../sim/wanted";
import { brawlState } from "../sim/brawl";
import { POCKET, POCKET_MAX, WALLET_OWNERS, isPocketId } from "./defs";
import { GUNS, WEAPONS, isGun } from "../combat/weapons";
import { wx } from "../weather/state";
import type { LootCommand, LootState } from "./simTypes";
export type { LootCommand, LootState, PocketItem } from "./simTypes";

export function lootOf(s: SimState): LootState {
  return (s.loot ??= { key: "", taken: [], pocket: [] });
}

const KEPT_LISTS = 4;
const NONE: readonly number[] = [];
export function takenUnder(L: LootState | undefined, key: string): readonly number[] {
  if (L?.key === key) return L.taken;
  if (L?.before) for (const b of L.before) if (b.key === key) return b.taken;
  return NONE;
}

const FOOD_LINES = ["Your knees stop shaking.", "You feel 12% more Finnish.", "Somewhere, a grandmother approves.", "Sisu restored."];

function heal(s: SimState, amount: number): void {
  const b = brawlState(s);
  b.groggy = Math.max(0, (b.groggy ?? 0) - amount);
  b.stunRecent = Math.max(0, (b.stunRecent ?? 0) - amount * 2);
  b.dignity = clamp(b.dignity + amount * 10, 0, 100);
}

function markTaken(s: SimState, cmd: Extract<LootCommand, { a: "taken" }>): void {
  const L = lootOf(s);
  if (typeof cmd.key !== "string" || !Array.isArray(cmd.idx)) return;
  if (L.key !== cmd.key) {
    const taken = takenUnder(L, cmd.key).slice();
    const others = (L.before ?? []).filter((b) => b.key !== cmd.key);
    if (L.key) L.before = [{ key: L.key, taken: L.taken }, ...others].slice(0, KEPT_LISTS);
    L.key = cmd.key;
    L.taken = taken;
  }
  for (const i of cmd.idx) if (Number.isInteger(i) && i >= 0 && i < 512 && !L.taken.includes(i)) L.taken.push(i);
  return;
}

function pickUpPocket(s: SimState, cmd: Extract<LootCommand, { a: "pocket" }>): void {
  const L = lootOf(s);
  if (!isPocketId(cmd.id) || L.pocket.length >= POCKET_MAX) return;
  const def = POCKET[cmd.id];
  const n = cmd.left && cmd.left > 0 ? Math.min(def.uses, Math.floor(cmd.left)) : def.uses;
  L.pocket.push({ id: cmd.id, n, ...(cmd.id === "wallet" ? { owner: Math.max(0, Math.min(WALLET_OWNERS.length - 1, cmd.owner ?? 0)) } : {}) });
  toast(s, `${def.found} (Hold I to use it.)`, "good");
  return;
}

function pickUpGun(s: SimState, cmd: Extract<LootCommand, { a: "gun" }>): void {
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

function pickUpFlare(s: SimState): void {
  const c = crimeOf(s);
  const g = (c.guns ??= {});
  const had = g.flaregun !== undefined;
  g.flaregun = (g.flaregun ?? 0) + 1;
  toast(
    s,
    had ? "A spare flare, still sealed. +1 flare." : "An orange flare pistol with one flare, left in a rescue box. Hold I to draw it. One shot: make it count.",
    "good",
  );
  return;
}

function spendPebble(s: SimState): void {
  const c = crimeOf(s);
  const wp = c.weapon;
  if (!wp || wp.id !== "slingshot") return;
  if (--wp.dur <= 0) {
    c.weapon = null;
    toast(s, WEAPONS.slingshot.breakText ?? "Out of pebbles.", "info");
  }
  return;
}

function returnWallet(s: SimState, cmd: Extract<LootCommand, { a: "return" }>, w: SimWorld): void {
  const L = lootOf(s);
  const st = s.stats;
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
      text: `${o.name} the ${o.label} nearly cries. "Kiitos! Kiitos!" They press €${reward} finder's fee into your hand. The village hears about it. (The poliisi are less interested in you.)`,
      kind: "good",
    },
    w,
  );
  addHeat(s, -15);
  st.fun += 2;
  return;
}

function usePocketItem(s: SimState, cmd: Extract<LootCommand, { a: "use" }>, w: SimWorld): void {
  const L = lootOf(s);
  const st = s.stats;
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
        grantLiftPass(s);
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

export function applyLootCommand(s: SimState, cmd: LootCommand, w: SimWorld): void {
  const L = lootOf(s);
  switch (cmd.a) {
    case "taken":
      return markTaken(s, cmd);
    case "pocket":
      return pickUpPocket(s, cmd);
    case "gun":
      return pickUpGun(s, cmd);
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
    case "flare":
      return pickUpFlare(s);
    case "unground": {
      const c = crimeOf(s);
      c.ground = c.ground.filter((g) => g.id !== cmd.id);
      return;
    }
    case "pebble":
      return spendPebble(s);
    case "return":
      return returnWallet(s, cmd, w);
    case "use":
      return usePocketItem(s, cmd, w);
  }
}
