/**
 * Petty crime and odd jobs (the money side of the brawling): the improvised weapon in your hand,
 * weapons lying in the snow, wallets, till hold-ups, the pantti bottle return, busking, shovelling,
 * bartending, the ski fence, and how a chat with the poliisi ends. Plain serialisable state on
 * SimState.crime (optional: old saves lack it). No three.js.
 *
 * The render / input side (src/player/crime.ts) finds the NPC, the till, the driveway… and sends
 * CrimeCommands; this module owns the money, heat and the toasts.
 */
import { GUNS, WEAPONS, isGun, isWeaponId, type GunId, type WeaponId } from "../combat/weapons";
import { confiscateGuns, loadedRounds } from "./guns"; // (shoot) loadedRounds
import { applyBrawlCommand, brawlState } from "./brawl";
import { carryOf, noteHand } from "./carry";
import { clamp, pick, rand, toast } from "./state";
import type { SimState, SimWorld, ToastKind } from "./types";
import { addHeat, clearWanted, escalate, wantedOf, wantedStars } from "./wanted";
import { bribeOutcome } from "../social/bribe"; // (social) "a voluntary administrative fee"
import { hourOfDay } from "./state"; // (social)

export interface GroundWeapon {
  id: number;
  w: WeaponId;
  x: number;
  z: number;
  yaw: number;
  dur: number;
  /** game minute it was put down */
  t: number;
  /** (throw) thrown and settled here (src/player/throwables.ts): body centre height + orientation [x, y, z, w] */
  y?: number;
  q?: number[];
  /** (throw) lying on the floor of this interior (local coords; tidied away once you leave the room) */
  interior?: string;
}

export interface CrimeState {
  /** the improvised weapon in your right hand */
  weapon: { id: WeaponId; dur: number } | null;
  /** weapons put down outdoors */
  ground: GroundWeapon[];
  nextId: number;
  /** empty cans / bottles in your pockets (pantti) */
  empties: number;
  /** lifetime: honest money, dishonest money, wallets */
  earned: number;
  loot: number;
  wallets: number;
  /** venue id -> game minute when its till is worth robbing again */
  tills: Record<string, number>;
  /** world spawn key (weapon / litter / driveway) -> game minute when it is back */
  taken: Record<string, number>;
  /** render hints */
  hitSeq: number;
  breakSeq: number;
  throwSeq: number;
  throwW: WeaponId | null;
  /** last money change for the "+€" popup */
  pop: { seq: number; amount: number };
  /** busking: seconds into the set (null = not busking) */
  busk: { t: number; coins: number; x?: number; z?: number } | null;
  /** (guns) owned guns -> rounds left (old saves lack it); the drawn one is also `weapon` */
  guns?: Partial<Record<GunId, number>>;
  /** (guns) shots fired (render hint) */
  shotSeq?: number;
  /** (guns) bought a gun before ("hunting licence?" only once) */
  licence?: boolean;
  /** (shoot) rounds in the magazine per gun (old saves / a key missing = a full magazine; src/sim/guns.ts loadedRounds) */
  loaded?: Partial<Record<GunId, number>>;
}

export type PoliceChoice = "apologise" | "pulla" | "argue" | "run" | "silent" | "bribe"; // (social) bribe

export type CrimeCommand =
  /** pick up / buy a weapon (price > 0: buying; ground = id of a weapon lying in the snow; fromHand = the empty glass) */
  | { a: "take"; w: WeaponId; key?: string; ground?: number; price?: number; fromHand?: boolean; text?: string; respawn?: number }
  | { a: "drop" }
  /** the weapon connected (durability) */
  | { a: "used" }
  | { a: "throw" }
  /** (throw) the weapon left your hands (src/player/throwables.ts) … and settled at (x, y, z) with pose q */
  | { a: "toss" }
  | { a: "tossLand"; w: WeaponId; x: number; y: number; z: number; q: number[]; dur: number; interior?: string | null }
  /** money in (rob / pickpocket / tips / pay). crime = counts as loot; heat > 0 adds poliisi interest */
  | { a: "gain"; amount: number; text: string; kind?: ToastKind; heat?: number; reason?: string; crime?: boolean; key?: string; respawn?: number }
  | { a: "pay"; amount: number; text: string }
  | { a: "heat"; amount: number; reason: string }
  | { a: "empties"; n: number; key?: string; respawn?: number }
  | { a: "pantti" }
  | { a: "fence" }
  | { a: "till"; venueId: string; name: string }
  | { a: "busk"; on: boolean }
  /** a passer-by tosses a coin into your hat (generous ~0.5..2) */
  | { a: "coin"; generous: number }
  | { a: "police"; choice: PoliceChoice; amount?: number; officer?: number; tired?: boolean } // (social) bribe: amount offered, officer seed, tired = test override
  /** (guns, src/player/guns.ts) buy a gun / a box of ammo at the hunting counter, draw it, sling it */
  | { a: "gun"; op: "buy" | "ammo" | "draw" | "holster" | "load" | "loadAll"; w: GunId } // (shoot) load = one round in, loadAll = a fresh magazine
  /** (guns) a shot: one round less; heat = "escalate" (★★★) or an amount; text = an optional toast */
  | { a: "fired"; w: GunId; heat?: "escalate" | number; reason?: string; text?: string; hitOnly?: boolean };

export function crimeOf(s: SimState): CrimeState {
  if (!s.crime) {
    s.crime = {
      weapon: null,
      ground: [],
      nextId: 1,
      empties: 0,
      earned: 0,
      loot: 0,
      wallets: 0,
      tills: {},
      taken: {},
      hitSeq: 0,
      breakSeq: 0,
      throwSeq: 0,
      throwW: null,
      pop: { seq: 0, amount: 0 },
      busk: null,
    };
  }
  return s.crime;
}

/** The weapon in hand (null = fists). */
export function heldWeapon(s: SimState): WeaponId | null {
  return s.crime?.weapon?.id ?? null;
}

/** Is a world spawn (weapon, can, driveway…) currently gone? */
export function spawnTaken(s: SimState, key: string): boolean {
  const t = s.crime?.taken[key];
  return t !== undefined && s.time < t;
}

const handsFull = (s: SimState): boolean => {
  const h = s.carry?.hand;
  return !!h && h.sips > 0;
};

function money(s: SimState, amount: number): void {
  const c = crimeOf(s);
  s.stats.money = Math.round((s.stats.money + amount) * 100) / 100;
  c.pop = { seq: c.pop.seq + 1, amount };
}

export function applyCrimeCommand(s: SimState, cmd: CrimeCommand, w: SimWorld): void {
  const c = crimeOf(s);
  const p = s.player;
  const st = s.stats;
  switch (cmd.a) {
    case "take": {
      if (!isWeaponId(cmd.w)) return;
      if (p.mode !== "walk" && p.mode !== "ski" && p.mode !== "inside") return;
      if (cmd.fromHand) {
        const h = s.carry?.hand;
        if (!h || h.sips > 0 || c.weapon) return;
        carryOf(s).hand = null;
        c.weapon = { id: "bottle", dur: 1 };
        return;
      }
      if (handsFull(s)) return toast(s, "Your hands are full of drink. Finish it (or put it down) first.", "info");
      const price = cmd.price ?? 0;
      if (price > 0 && st.money < price) return toast(s, `That costs €${price}. Your wallet disagrees.`, "bad");
      if (c.weapon && isGun(c.weapon.id))
        c.weapon = null; // (guns) slung over the shoulder, not dropped
      else if (c.weapon) drop(s); // swap: the old one goes in the snow
      if (s.carry?.hand) {
        // an empty glass: it goes on the snowbank
        s.carry.hand = null;
      }
      let dur = WEAPONS[cmd.w].dur;
      if (cmd.ground !== undefined) {
        const g = c.ground.find((q) => q.id === cmd.ground);
        if (!g) return;
        dur = g.dur;
        c.ground = c.ground.filter((q) => q !== g);
      }
      if (cmd.key) c.taken[cmd.key] = s.time + (cmd.respawn ?? 240);
      if (price > 0) money(s, -price);
      c.weapon = { id: cmd.w, dur };
      toast(
        s,
        cmd.text ??
          `You pick up ${WEAPONS[cmd.w].a}. ${WEAPONS[cmd.w].throwOnly ? "LMB: throw." : WEAPONS[cmd.w].throwable ? "LMB: swing · Shift+LMB: throw." : "LMB: swing it."} (Put it down like a drink.)`,
        "good",
      );
      return;
    }
    case "drop":
      drop(s);
      return;
    case "used": {
      const wp = c.weapon;
      if (!wp) return;
      c.hitSeq++;
      wp.dur--;
      if (wp.dur <= 0) {
        c.breakSeq++;
        const def = WEAPONS[wp.id];
        c.weapon = null;
        if (def.breakText) toast(s, def.breakText, "drunk");
      }
      return;
    }
    case "throw": {
      const wp = c.weapon;
      if (!wp || !WEAPONS[wp.id].throwable) return;
      c.throwSeq++;
      c.throwW = wp.id;
      c.weapon = null;
      return;
    }
    case "toss": {
      // (throw) any improvised weapon (guns are slung, never thrown)
      if (!c.weapon || isGun(c.weapon.id)) return;
      c.weapon = null;
      return;
    }
    case "tossLand": {
      // (throw) the thrown thing lies where it settled: pick it up again with E
      if (!isWeaponId(cmd.w) || isGun(cmd.w) || cmd.w === "snowball") return;
      if (![cmd.x, cmd.y, cmd.z].every(Number.isFinite) || !Array.isArray(cmd.q) || cmd.q.length !== 4 || !cmd.q.every(Number.isFinite)) return;
      const dur = Math.max(1, Math.min(WEAPONS[cmd.w].dur, Math.round(cmd.dur) || 1));
      c.ground.push({
        id: c.nextId++,
        w: cmd.w,
        x: cmd.x,
        z: cmd.z,
        yaw: 0,
        dur,
        t: s.time,
        y: cmd.y,
        q: cmd.q.slice(0, 4),
        ...(cmd.interior ? { interior: cmd.interior } : {}),
      });
      if (c.ground.length > 16) c.ground.shift();
      return;
    }
    case "gain": {
      const amt = Math.max(0, Math.round(cmd.amount * 100) / 100);
      money(s, amt);
      if (cmd.crime) {
        c.loot += amt;
        st.fun += 2;
      } else {
        c.earned += amt;
        st.fun += 1;
      }
      if (cmd.key) c.taken[cmd.key] = s.time + (cmd.respawn ?? 120);
      if (cmd.text) toast(s, cmd.text, cmd.kind ?? (cmd.crime ? "drunk" : "good"));
      if (cmd.heat) addHeat(s, cmd.heat, cmd.reason);
      return;
    }
    case "pay": {
      const amt = Math.min(st.money, Math.max(0, cmd.amount));
      money(s, -amt);
      if (cmd.text) toast(s, cmd.text, "bad");
      return;
    }
    case "heat":
      addHeat(s, cmd.amount, cmd.reason);
      return;
    case "empties": {
      c.empties = Math.min(99, c.empties + cmd.n);
      if (cmd.key) c.taken[cmd.key] = s.time + (cmd.respawn ?? 180);
      if (c.empties === 1 || c.empties % 5 === 0)
        toast(
          s,
          `Pantti! ${c.empties} empt${c.empties === 1 ? "y" : "ies"} in your pockets, clinking. The return machine at the shop pays €0.15–0.40 each.`,
          "info",
        );
      return;
    }
    case "pantti": {
      if (c.empties <= 0) return toast(s, "You have no empties. The machine blinks at you, disappointed.", "info");
      let sum = 0;
      for (let i = 0; i < c.empties; i++) sum += [0.15, 0.15, 0.2, 0.4][Math.floor(rand(s) * 4)];
      sum = Math.round(sum * 100) / 100;
      const n = c.empties;
      c.empties = 0;
      money(s, sum);
      c.earned += sum;
      st.fun += 1;
      toast(
        s,
        `The pantti machine swallows ${n} empt${n === 1 ? "y" : "ies"} with a satisfying *KRRT-KRRT*. Receipt: €${sum.toFixed(2)}. ${pick(s, PANTTI)}`,
        "good",
      );
      return;
    }
    case "fence": {
      const d = s.drive;
      const sk = d?.skis;
      if (!d || !sk || !st.hasSkis) return toast(s, '"No skis, no deal." The guy behind the bus shelter goes back to his energy drink.', "info");
      const price = Math.round((sk.kind === "race" ? 90 : sk.kind === "board" ? 70 : sk.kind === "kids" ? 25 : 55) * (0.8 + rand(s) * 0.4));
      d.taken = d.taken.filter((q) => q !== sk.itemId);
      d.skis = null;
      d.chaser = null;
      st.hasSkis = false;
      if (p.mode === "ski") p.mode = "walk";
      money(s, price);
      c.loot += price;
      st.fun += 3;
      toast(s, `"${pick(s, FENCE)}" He hands you €${price} for the ${sk.label}. Nobody saw anything. Especially not you.`, "drunk");
      addHeat(s, 6, "fencing stolen skis");
      return;
    }
    case "till": {
      if (!c.weapon) return toast(s, "You make a finger gun at the cashier. She laughs. You leave.", "info");
      const until = c.tills[cmd.venueId];
      const wp = WEAPONS[c.weapon.id];
      if (until !== undefined && s.time < until) {
        toast(s, `"Again?! The till is EMPTY, you took it all!" The cashier at ${cmd.name} hits the alarm anyway, out of principle.`, "bad");
        addHeat(s, 20, "a second hold-up at the same shop");
        return;
      }
      const silly = c.weapon.id === "chicken" || c.weapon.id === "baguette" || c.weapon.id === "fish" || c.weapon.id === "snowball";
      const amt = Math.round(silly ? 25 + rand(s) * 50 : 80 + rand(s) * 170);
      c.tills[cmd.venueId] = s.time + 24 * 60;
      money(s, amt);
      c.loot += amt;
      st.fun += 6;
      brawlState(s).bans[cmd.venueId] = s.time + 240;
      toast(
        s,
        silly
          ? `You wave ${wp.a} at the cashier. She is laughing too hard to resist and hands over €${amt} from the till "for the performance". Then she presses the alarm.`
          : `"HANDS UP! Er… KÄDET YLÖS!" The cashier sighs, hands over €${amt} from the till and presses the silent alarm, which is not silent at all.`,
        "bad",
      );
      addHeat(s, 70, "armed robbery of a till");
      return;
    }
    case "busk": {
      if (cmd.on) {
        if (p.mode !== "walk") return;
        c.busk = { t: 0, coins: 0, x: p.x, z: p.z };
        toast(
          s,
          st.intox < 15
            ? "You start singing. Sober. Quietly. In tune. A very Finnish performance. (Stand still; walk away to stop.)"
            : st.intox > 70
              ? "You start singing. Loudly. The lyrics are about reindeer and they don't rhyme. (Stand still; walk away to stop.)"
              : "You start busking: a heartfelt Finnish tango with ski-boot percussion. (Stand still; walk away to stop.)",
          "drunk",
        );
      } else if (c.busk) {
        const got = c.busk.coins;
        c.busk = null;
        toast(
          s,
          got > 0 ? `Set over. You made €${got.toFixed(2)} in coins and one button.` : "Set over. Tough crowd. It's −22 °C, to be fair.",
          got > 0 ? "good" : "info",
        );
      }
      return;
    }
    case "coin":
      buskCoin(s, cmd.generous);
      return;
    case "police":
      if (cmd.choice === "bribe")
        policeBribe(s, cmd.amount ?? 0, cmd.officer ?? NaN, w, cmd.tired); // (social)
      else policeTalk(s, cmd.choice, w);
      return;
    case "gun":
      gunCommand(s, cmd.op, cmd.w);
      return;
    case "fired": {
      const g = c.guns;
      if (!isGun(cmd.w) || !g || g[cmd.w] === undefined) return;
      if (!cmd.hitOnly) {
        // a round fired (hitOnly: a slow flare landing on someone later)
        if (!(g[cmd.w]! > 0)) return;
        g[cmd.w] = g[cmd.w]! - 1;
        if (GUNS[cmd.w].mag) (c.loaded ??= {})[cmd.w] = Math.max(0, loadedRounds(s, cmd.w, g[cmd.w]! + 1) - 1); // (shoot) one out of the magazine
        c.shotSeq = (c.shotSeq ?? 0) + 1;
      }
      if (cmd.heat === "escalate") escalate(s, cmd.reason ?? "Firing a gun in the village", cmd.text);
      else {
        if (typeof cmd.heat === "number" && cmd.heat > 0) addHeat(s, cmd.heat, cmd.reason);
        if (cmd.text) toast(s, cmd.text, "info");
      }
      return;
    }
  }
}

// ------------------------------------------------------------------ guns (src/player/guns.ts)

function gunCommand(s: SimState, op: "buy" | "ammo" | "draw" | "holster" | "load" | "loadAll", id: GunId): void {
  if (!isGun(id)) return;
  const c = crimeOf(s);
  const g = (c.guns ??= {});
  const def = GUNS[id],
    wd = WEAPONS[id];
  switch (op) {
    case "buy": {
      if (g[id] !== undefined) return gunCommand(s, "ammo", id);
      if (s.stats.money < def.price) return toast(s, `${wd.name}: €${def.price}. Your wallet disagrees.`, "bad");
      money(s, -def.price);
      g[id] = def.box;
      if (c.loaded) delete c.loaded[id]; // (shoot) a new gun comes with a full magazine
      toast(
        s,
        !c.licence
          ? `"Metsästyskortti?" (Hunting licence?) You show your lift pass. He studies it for a long time, shrugs, and rings up ${wd.a} with ${def.box} ${def.ammoName}. Draw it from the equipment wheel (hold I).`
          : `${wd.name} and ${def.box} ${def.ammoName}. He doesn't ask this time. Equipment wheel (hold I) to draw it.`,
        "good",
      );
      c.licence = true;
      return;
    }
    case "ammo": {
      if (g[id] === undefined) return;
      if (s.stats.money < def.boxPrice) return toast(s, `A box of ${def.ammoName} is €${def.boxPrice}. Your wallet disagrees.`, "bad");
      if (g[id]! >= def.box * 4) return toast(s, `"That's plenty," he says. "Moose don't come in herds."`, "info");
      money(s, -def.boxPrice);
      g[id] = g[id]! + def.box;
      toast(s, `+${def.box} ${def.ammoName} (${g[id]} now).`, "good");
      return;
    }
    case "draw": {
      const p = s.player;
      if (g[id] === undefined || (p.mode !== "walk" && p.mode !== "ski")) return;
      if (handsFull(s)) return toast(s, "Your hands are full of drink. Finish it (or put it down) first.", "info");
      if (c.weapon?.id === id) return;
      if (c.weapon && !isGun(c.weapon.id)) drop(s);
      if (s.carry?.hand) s.carry.hand = null; // the empty glass goes on the snowbank
      c.weapon = { id, dur: 999 };
      return;
    }
    case "load": // (shoot) one round / shell from the box into the magazine
    case "loadAll": {
      // (shoot) a fresh magazine (as many as there are)
      if (g[id] === undefined || !def.mag) return;
      const have = loadedRounds(s, id);
      (c.loaded ??= {})[id] = Math.min(def.mag, g[id]!, op === "load" ? have + 1 : def.mag);
      return;
    }
    case "holster":
      if (c.weapon?.id === id) c.weapon = null;
      return;
  }
}

function drop(s: SimState): void {
  const c = crimeOf(s);
  const p = s.player;
  const wp = c.weapon;
  if (!wp) return;
  c.weapon = null;
  const def = WEAPONS[wp.id];
  if (isGun(wp.id)) return; // (guns) slung over the shoulder, never left in the snow
  if (p.mode === "inside") {
    toast(s, `You leave ${def.a} in the corner. The staff will find it eventually.`, "info");
    return;
  }
  if (wp.id === "snowball") {
    toast(s, "You drop the snowball. It rejoins its family.", "info");
    return;
  }
  const fx = -Math.sin(p.yaw),
    fz = -Math.cos(p.yaw);
  c.ground.push({ id: c.nextId++, w: wp.id, x: p.x + fx * 0.9, z: p.z + fz * 0.9, yaw: p.yaw + 0.7, dur: wp.dur, t: s.time });
  if (c.ground.length > 16) c.ground.shift();
  toast(s, `You put ${def.a} down in the snow.`, "info");
}

/** Per-step: busking coins, ground weapons ageing. */
export function tickCrime(s: SimState, dt: number): void {
  const c = s.crime;
  if (!c) return;
  const p = s.player;
  // (guns) no guns indoors, at the wheel or on a lift: slung automatically
  if (c.weapon && isGun(c.weapon.id) && (p.mode === "inside" || s.interior || p.mode === "drive" || p.mode === "lift")) c.weapon = null;
  if (c.busk) {
    c.busk.t += dt;
    const moved = Math.hypot(p.x - (c.busk.x ?? p.x), p.z - (c.busk.z ?? p.z)) > 2.5;
    if (p.mode !== "walk" || p.speed > 0.6 || moved || (s.brawl?.downT ?? 0) > 0 || c.busk.t > 90)
      applyCrimeCommand(s, { a: "busk", on: false }, null as unknown as SimWorld);
  }
  // (throw) the staff tidy up whatever you threw around in a room once you've left it
  if (c.ground.length && c.ground.some((g) => g.interior && g.interior !== s.interior?.id))
    c.ground = c.ground.filter((g) => !g.interior || g.interior === s.interior?.id);
  if (c.ground.length && rand(s) < dt * 0.2) {
    // forgotten weapons get tidied away after a while (when you're not around)
    c.ground = c.ground.filter((g) => s.time - g.t < 180 || !!g.interior || Math.hypot(g.x - p.x, g.z - p.z) < 60); // (throw) indoor: see above
  }
}

/** A coin from a passer-by (render side picks who and when). Returns the amount. */
export function buskCoin(s: SimState, generous: number): number {
  const c = s.crime;
  if (!c?.busk) return 0;
  const drunk = s.stats.intox;
  // best between tipsy and drunk; sober is dull, blackout-drunk is scary
  const mood = drunk < 15 ? 0.6 : drunk < 35 ? 1 : drunk < 65 ? 1.5 : drunk < 80 ? 0.9 : 0.4;
  const amt = Math.round((0.2 + rand(s) * 1.8) * mood * generous * 100) / 100;
  c.busk.coins += amt;
  money(s, amt);
  c.earned += amt;
  return amt;
}

// ------------------------------------------------------------------ the poliisi just want a word

function policeTalk(s: SimState, choice: PoliceChoice, w: SimWorld): void {
  const st = s.stats;
  const wq = wantedOf(s);
  const b = brawlState(s);
  const drunk = st.intox;
  const why = (wq.reason || "the commotion").toLowerCase();
  if (choice === "run") {
    wq.talk = false;
    escalate(s, "Ran from a friendly chat with the poliisi", '★★★ You bolt mid-sentence. "…ja sitten… HEI!" The friendly chat is now a chase.');
    return;
  }
  const r = rand(s);
  let outcome: "warn" | "fine" | "arrest";
  if (choice === "pulla") outcome = r < 0.92 ? "warn" : "fine";
  else if (choice === "apologise") outcome = r < (drunk > 70 ? 0.6 : 0.85) ? "warn" : "fine";
  else if (choice === "argue") outcome = drunk > 50 ? (r < 0.5 ? "arrest" : "fine") : r < 0.35 ? "warn" : r < 0.85 ? "fine" : "arrest";
  else outcome = r < 0.7 ? "warn" : "fine";
  if (b.knockdowns >= 6 && outcome === "warn") outcome = "fine"; // a one-person crime wave
  const arrests = wq.arrests;
  if (outcome === "arrest") {
    toast(s, pick(s, ARGUE_ARREST), "bad");
    applyBrawlCommand(s, { a: "arrested" }, w);
    return;
  }
  if (choice === "pulla") {
    if (st.money >= 3) money(s, -3);
    noteHand(s, "give", "pulla");
    toast(s, pick(s, PULLA), "good");
  } else if (choice === "apologise") toast(s, pick(s, SORRY), "info");
  else if (choice === "argue") toast(s, pick(s, ARGUE), "info");
  if (outcome === "fine") {
    const fine = Math.min(st.money, 40 + Math.round(rand(s) * 4) * 10);
    money(s, -fine);
    toast(s, `A €${fine} fine for ${why}. "Maksa eräpäivään mennessä." (Pay by the due date.) They wish you a nice holiday. They mean it.`, "bad");
  } else toast(s, pick(s, WARN).replace("{why}", why), "good");
  if (isGun(crimeOf(s).weapon?.id)) confiscateGuns(s); // (guns) chatting with the poliisi with a gun in hand
  clearWanted(s);
  wq.arrests = arrests; // a chat is not an arrest
  b.knockdowns = Math.max(0, b.knockdowns - 2);
  st.fun += 3;
}

// (social) "a voluntary administrative fee": src/social/bribe.ts decides; almost always a bribery charge on top
export function policeBribe(s: SimState, amount: number, officer: number, w: SimWorld, forceTired?: boolean): void {
  const st = s.stats;
  const wq = wantedOf(s);
  const b = brawlState(s);
  const why = (wq.reason || "the commotion").toLowerCase();
  amount = Math.max(0, Math.min(Math.round(amount), Math.floor(st.money)));
  if (amount > 0) noteHand(s, "give", "eur");
  const out = bribeOutcome({
    amount,
    stars: Math.max(wq.level, wantedStars(s)),
    reason: wq.reason || "",
    hour: hourOfDay(s),
    officer,
    knockdowns: b.knockdowns,
    roll: rand(s),
    roll2: rand(s),
    forceTired,
  });
  const log = ((s as SimState & { bribes?: { n: number; last: string; fine: number } }).bribes ??= { n: 0, last: "", fine: 0 });
  log.n++;
  log.last = out.outcome;
  log.fine = 0;
  if (out.outcome === "arrest") {
    toast(s, out.line, "bad");
    applyBrawlCommand(s, { a: "arrested" }, w);
    return;
  }
  const arrests = wq.arrests;
  if (out.outcome === "coffee") {
    money(s, -out.paid);
    toast(s, out.line, "good");
  } else {
    const fine = Math.min(st.money, out.fine);
    log.fine = fine;
    money(s, -fine);
    toast(s, out.line, "bad");
    toast(s, `A €${fine} fine: ${why}, plus attempted bribery of an official. They keep your offer out of it. Out of principle.`, "bad");
  }
  if (isGun(crimeOf(s).weapon?.id)) confiscateGuns(s);
  clearWanted(s);
  wq.arrests = arrests;
  b.knockdowns = Math.max(0, b.knockdowns - 2);
  st.fun += out.outcome === "coffee" ? 4 : 2;
}

const PANTTI = ["Very Finnish of you.", "The machine plays a little jingle. You feel like a responsible citizen.", "A pensioner behind you nods with respect."];
const FENCE = ["Nice skis. Never seen them before. Never seeing them again.", "Ski swap. Very eco.", "My cousin needs skis. My cousin always needs skis."];
const PULLA = [
  "You offer a cardamom pulla. The officer takes it, breaks it in half and gives half to his partner. Trust established.",
  '"Onks tää kotitekoinen?" (Is it home-made?) It is not. They eat it anyway. The mood improves dramatically.',
];
const SORRY = [
  '"Anteeksi! Sorry! Förlåt!" You apologise in three languages. The officer nods slowly.',
  "You apologise so sincerely that the younger officer looks like he might cry.",
];
const ARGUE = [
  "You explain that technically, legally, philosophically, it was the reindeer's fault. The officer writes something down.",
  "You argue. The officer listens with the patience of a man who has done 20 winters in Lapland.",
];
const ARGUE_ARREST = [
  'You argue. Loudly. With your finger in his reflective vest. "Okei. Putka."',
  '"Do you know who I am?" you ask. "Soon we will," the officer replies, reaching for the handcuffs.',
];
const WARN = [
  '"Ei enää, okei?" (No more, okay?) A stern look, a nod, and they stroll back to the van. Warning only for {why}.',
  '"This is Lapland. We are calm here. Be calm." You are let off with a warning for {why}.',
  'The officer sighs, says "Turisti…" to his partner, and lets you off with a warning. They head back for coffee.',
];
