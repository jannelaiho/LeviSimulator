/**
 * (things) Sim side of the things that do something: plain, serialisable state on SimState.things, no three.js.
 *
 *  - Heat (src/world/heat.ts): standing near a burning fire (or a hot tub, or with a hand warmer in your mitten)
 *    thaws the cold that the game still has: the jacketless chill (sim/coat.ts), the sweaty XC chill (sim/xc.ts)
 *    and wet clothes after the lake (sim/ice.ts). stats.warmth itself is pinned at 100 by sim/index.ts.
 *    Too close to an open flame for too long: a smoking-mitten line (cosmetic).
 *  - Local fire state: a log you fed (bigger, warmer for a while), a grill you lit. Local only (not shared online).
 *  - Rahaa ATM: a holiday account, a daily withdrawal, the parents' transfer, an emergency overdraft, receipts,
 *    the card-eating machine (drunk).
 *  - Vending machine jams, hand warmers, mailbox / outhouse / woodpile bits.
 *
 * Time: sim dt is real seconds; TIME_SCALE = 1 game minute per real second, so s.time units = seconds here too.
 */
import { clamp, day, hourOfDay, pick, rand, toast } from "../sim/state";
import { noteHand } from "../sim/carry";
import type { ItemId, SimState, SimWorld } from "../sim/types";
import type { MenuEntry } from "../sim/items";
import { heatAt, heatSources, type HeatSource } from "../world/heat";

export interface ThingsState {
  /** game minutes of hand warmer left */
  warmers: number;
  /** logs carried (0 / 1) */
  logs: number;
  /** heat id -> game time until a fed log burns down (local) */
  fed: Record<string, number>;
  /** grill id -> game time until it goes out (local) */
  lit: Record<string, number>;
  /** grill id where the makkara was already done this lighting */
  grilled: Record<string, number>;
  /** seconds standing right in a flame */
  close: number;
  singeCd: number;
  warmCd: number;
  /** last warmth this step (render hint: hands-out pose, tests) */
  heat: number;
  /** one card pack from a mailbox per trip (src/cards) */
  mailPack?: boolean;
  mailN: number;
  atm: AtmState;
  /** a vending machine holding your snack hostage */
  jam: { id: string; item: string; price: number } | null;
  /** the last command that reports back to the glue (ATM menu refresh, a mailbox pack): its tag and outcome */
  res?: { tag: number; pack: boolean };
}

/**
 * What the glue asks for (src/things/index.ts): every change to SimState.things goes through these on the
 * command queue. `tag` marks commands whose outcome the glue waits for (it reads `res`).
 */
export type ThingsCommand =
  | { a: "atm"; id: string; tag: number }
  | { a: "vend"; machine: string; id: string }
  | { a: "thump"; machine: string }
  | { a: "unjam"; machine: string }
  | { a: "mail"; cards: boolean; tag: number }
  | { a: "outhouse"; id: string }
  | { a: "log" }
  | { a: "feed"; heat: string }
  | { a: "grill"; heat: string };

export interface AtmState {
  /** holiday account balance (€) */
  bank: number;
  /** overdraft owed (€), paid back from the next money in */
  debt: number;
  /** game day of the last withdrawal / parents' transfer / overdraft */
  wdDay: number;
  parentsDay: number;
  odDay: number;
  /** the card is inside a machine until the day after this */
  eatenDay: number;
}

/** Numbers (see the report): the account is finite; new money only arrives when you are nearly broke. */
export const ATM = {
  BANK_START: 600,
  WITHDRAW: 200,
  FEE: 2,
  PARENTS: 80,
  PARENTS_BELOW: 50,
  OD_CASH: 20,
  OD_DEBT: 25,
  EAT_INTOX: 60,
  EAT_P: 0.12,
} as const;
/** game minutes */
export const WARMER_MIN = 180;
export const LOG_MIN = 120;
export const GRILL_MIN = 240;
export const WARMER_PRICE = 3;

export function thingsOf(s: SimState): ThingsState {
  const t = ((s as { things?: ThingsState }).things ??= {
    warmers: 0,
    logs: 0,
    fed: {},
    lit: {},
    grilled: {},
    close: 0,
    singeCd: 0,
    warmCd: 0,
    heat: 0,
    mailN: 0,
    atm: { bank: ATM.BANK_START, debt: 0, wdDay: 0, parentsDay: 0, odDay: 0, eatenDay: 0 },
    jam: null,
  });
  return t;
}

const EMPTY: ThingsState = {
  warmers: 0,
  logs: 0,
  fed: {},
  lit: {},
  grilled: {},
  close: 0,
  singeCd: 0,
  warmCd: 0,
  heat: 0,
  mailN: 0,
  atm: { bank: ATM.BANK_START, debt: 0, wdDay: 0, parentsDay: 0, odDay: 0, eatenDay: 0 },
  jam: null,
};

/** Read-only: the things state, or the starting values when nothing has happened yet (creates nothing). */
export function thingsView(s: SimState): Readonly<ThingsState> {
  return (s as { things?: ThingsState }).things ?? EMPTY;
}

/** The glue's reading of an ATM: is the card stuck inside today? */
export function atmCardIn(s: SimState): boolean {
  return thingsView(s).atm.eatenDay === day(s);
}

function heatById(id: string): HeatSource | null {
  for (const h of heatSources()) if (h.id === id) return h;
  return null;
}

function report(s: SimState, tag: number, pack: boolean): void {
  thingsOf(s).res = { tag, pack };
}

/** Apply one command. Returns an item to buy through the normal buy path (the vending machine), else null. */
export function applyThingsCommand(s: SimState, cmd: ThingsCommand): ItemId | null {
  switch (cmd.a) {
    case "atm":
      atmPick(s, cmd.id);
      report(s, cmd.tag, false);
      return null;
    case "vend": {
      const got = vendPick(s, cmd.machine, cmd.id);
      return got && got !== "warmers" ? (got as ItemId) : null;
    }
    case "thump": {
      const got = vendThump(s, cmd.machine);
      return got && got !== "warmers" ? (got as ItemId) : null;
    }
    case "unjam":
      vendGone(s, cmd.machine);
      return null;
    case "mail":
      report(s, cmd.tag, mailPeek(s, cmd.cards).pack);
      return null;
    case "outhouse":
      outhouseUse(s, cmd.id);
      return null;
    case "log":
      takeLog(s);
      return null;
    case "feed": {
      const h = heatById(cmd.heat);
      if (h) feedFire(s, h);
      return null;
    }
    case "grill": {
      const h = heatById(cmd.heat);
      if (!h || h.kind !== "grill") return null;
      if ((thingsOf(s).lit[h.id] ?? 0) > s.time) grillMakkara(s, h);
      else lightGrill(s, h);
      return null;
    }
  }
  return null;
}

/** Local multiplier for a source: fed log 1.6, lit grill 1, else 0 (= as the world has it). */
export function boostOf(s: SimState, h: HeatSource): number {
  const t = (s as { things?: ThingsState }).things;
  if (!t) return 0;
  if ((t.fed[h.id] ?? 0) > s.time) return 1.6;
  if ((t.lit[h.id] ?? 0) > s.time) return 1;
  return 0;
}

/** the state boostNow reads: set just before each heatAt call, so the tick passes no new closure */
let boostState: SimState | null = null;
const boostNow = (h: HeatSource): number => (boostState ? boostOf(boostState, h) : 0);

const SINGE = [
  "Your mitten starts smoking. You wave it about. It smokes more. Lesson learned. Probably.",
  "A smell of burnt wool. That's your mitten. Step back, firestarter.",
  "Your eyebrows are now 20 % shorter and 100 % more interesting.",
  "The bottom of your jacket is steaming like a reindeer stew. A little back, maybe.",
];
const WARM = [
  "You hold your hands to the fire. Feeling comes back to your fingers, one by one. They are not happy about it.",
  "Fire. The oldest heater in Lapland. Your toes send a thank-you card.",
  "You thaw by the fire. Strangers nod. This is the most social a Finn gets.",
];
const DRY = "Steam rises off you by the fire. Your jeans unfreeze with a sad crackle. Dry-ish!";

/** Every sim step, after sim/coat.ts: heat effects outdoors, timers. */
export function tickThings(s: SimState, w: SimWorld, dt: number): void {
  void w;
  const t = (s as { things?: ThingsState }).things;
  const p = s.player;
  const outdoors = p.mode !== "inside" && !s.interior;
  if (!t) {
    // nothing to do unless something about you is cold: then the heat check needs the state
    if (!outdoors || !(s.coat?.chill || s.ice?.wet || s.xc?.chill)) return;
  }
  const T = t ?? thingsOf(s);
  if (T.warmers > 0) T.warmers = Math.max(0, T.warmers - dt);
  if (T.singeCd > 0) T.singeCd -= dt;
  if (T.warmCd > 0) T.warmCd -= dt;
  if (!outdoors || p.mode === "lift") {
    T.heat = 0;
    T.close = 0;
    return;
  }
  boostState = s;
  const hit = heatAt(p.x, p.z, hourOfDay(s), boostNow);
  const near = hit.near,
    dist = hit.dist;
  const heat = hit.heat + (T.warmers > 0 ? 0.35 : 0);
  T.heat = heat;
  if (heat <= 0.02) {
    T.close = 0;
    return;
  }
  // thaw: the coat chill rises 1.4-2.3 /s outdoors in a hoodie (sim/coat.ts); a fire basket at ~1.5 m beats it
  let was = false;
  const c = s.coat;
  if (c && c.chill > 0) {
    was ||= c.chill > 20;
    c.chill = clamp(c.chill - heat * 4 * dt, 0, 100);
    if (c.chill < 20) c.stage = 0;
  }
  const x = s.xc;
  if (x && x.chill > 0) {
    was ||= x.chill > 0.2;
    x.chill = clamp(x.chill - heat * 0.06 * dt, 0, 1);
  }
  const ice = s.ice;
  if (ice && ice.wet > 0 && !ice.swim) {
    was = true;
    const before = ice.wet;
    ice.wet = Math.max(0, ice.wet - heat * 5 * dt);
    if (before > 0 && ice.wet <= 0) toast(s, DRY, "good");
  }
  s.stats.warmth = clamp(s.stats.warmth + heat * 2 * dt, 0, 100); // (pinned at 100 today; here for when cold comes back)
  if (was && T.warmCd <= 0 && hit.heat > 0.3) {
    T.warmCd = 90;
    toast(s, pick(s, WARM), "good");
  }
  // singe: standing (almost) in an open flame
  if (near?.flame && dist < 1.15 && p.speed < 0.6) {
    T.close += dt;
    if (T.close > 6 && T.singeCd <= 0) {
      T.close = 0;
      T.singeCd = 90;
      s.stats.fun += 1;
      toast(s, pick(s, SINGE), "bad");
    }
  } else T.close = Math.max(0, T.close - dt * 2);
}

// ------------------------------------------------------------------ Rahaa ATM

const RECEIPT = [
  'The receipt adds: "Have you considered NOT buying the €19 burger?"',
  'Printed at the bottom: "Lapland thanks you for your contribution."',
  "The receipt is longer than your ski run. Most of it is fees.",
  'Small print: "Glögi is not an investment."',
];

function atmDay(s: SimState): { a: AtmState; d: number } {
  return { a: thingsOf(s).atm, d: day(s) };
}

/** What the machine offers now (menu entries; ids "atm:*"). */
export function atmMenu(s: SimState): MenuEntry[] {
  const a = thingsView(s).atm,
    d = day(s);
  if (a.eatenDay === d) return [{ kind: "action", id: "atm:eaten", label: "Your card is inside the machine. Stare at it" }];
  const out: MenuEntry[] = [];
  const room = Math.min(ATM.WITHDRAW, Math.max(0, a.bank));
  if (a.wdDay !== d && room > 0) out.push({ kind: "action", id: "atm:withdraw", label: `Withdraw €${room} (daily limit, €${ATM.FEE} fee)` });
  else if (a.wdDay === d) out.push({ kind: "action", id: "atm:limit", label: "Withdraw (today's limit is used up)" });
  out.push({ kind: "action", id: "atm:balance", label: "Balance + receipt" });
  if (a.parentsDay !== d && s.stats.money + a.bank < ATM.PARENTS_BELOW)
    out.push({ kind: "action", id: "atm:parents", label: `Ask the parents for a transfer (€${ATM.PARENTS})` });
  if (a.odDay !== d && s.stats.money < 1)
    out.push({ kind: "action", id: "atm:overdraft", label: `Emergency overdraft: €${ATM.OD_CASH} now, €${ATM.OD_DEBT} later` });
  return out;
}

/** Money into the account pays the overdraft first. */
function payDebt(a: AtmState): number {
  const pay = Math.min(a.debt, Math.max(0, a.bank));
  a.debt -= pay;
  a.bank -= pay;
  return pay;
}

/** Run a menu choice. Returns true if the menu should stay open (refreshed). */
export function atmPick(s: SimState, id: string, name = "Rahaa"): boolean {
  const { a, d } = atmDay(s);
  const st = s.stats;
  if (id === "atm:eaten")
    return (
      void toast(s, `${name}: "CARD RETAINED. CONTACT YOUR BANK." It is Saturday night in Lapland. Your bank is asleep. Try again tomorrow.`, "bad"), false
    );
  // drunk: the machine may keep the card (back tomorrow)
  if ((id === "atm:withdraw" || id === "atm:parents" || id === "atm:overdraft") && st.intox > ATM.EAT_INTOX && rand(s) < ATM.EAT_P) {
    a.eatenDay = d;
    toast(
      s,
      `You type your PIN three times. Three different PINs. ${name} swallows your card with a satisfied click. It'll spit it back out tomorrow.`,
      "drunk",
    );
    return false;
  }
  switch (id) {
    case "atm:withdraw": {
      if (a.wdDay === d) return (void toast(s, "Daily limit reached. The machine suggests 'budgeting'. You don't know that word.", "bad"), true);
      const amt = Math.min(ATM.WITHDRAW, Math.max(0, a.bank));
      if (amt <= 0) return (void toast(s, `${name}: INSUFFICIENT FUNDS. Even the machine looks embarrassed.`, "bad"), true);
      a.bank -= amt;
      a.wdDay = d;
      st.money += amt - ATM.FEE;
      toast(s, `${name} counts out €${amt}. (€${ATM.FEE} fee, because Lapland.) Account: €${Math.round(a.bank)}.`, "good");
      return true;
    }
    case "atm:limit":
      toast(s, `Today's €${ATM.WITHDRAW} is already out. The limit resets at midnight. Your liver thanks the bank.`);
      return true;
    case "atm:balance":
      toast(s, `RECEIPT · Wallet €${Math.floor(st.money)} · Holiday account €${Math.round(a.bank)}${a.debt ? ` · Owed €${a.debt}` : ""}. ${pick(s, RECEIPT)}`);
      return true;
    case "atm:parents": {
      if (a.parentsDay === d) return (void toast(s, 'The parents already sent money today. Mum\'s text: "AGAIN??"', "bad"), true);
      if (st.money + a.bank >= ATM.PARENTS_BELOW) return (void toast(s, "You're not broke enough to call home. Yet.", "info"), true);
      a.parentsDay = d;
      a.bank += ATM.PARENTS;
      const paid = payDebt(a);
      toast(
        s,
        pick(s, [
          `Mum sent €${ATM.PARENTS} and a voice message about wearing a hat. It's 4 minutes long.`,
          `Dad transferred €${ATM.PARENTS}. Reference: "FOOD NOT SHOTS".`,
          `€${ATM.PARENTS} from the parents. Reference: "Last time (this week)".`,
        ]) +
          (paid ? ` €${paid} went straight to the overdraft.` : "") +
          " It's in the account: withdraw it.",
        "good",
      );
      if (a.wdDay === d && a.bank > 0) {
        // the transfer is for emergencies: let one more withdrawal through today
        a.wdDay = 0;
      }
      return true;
    }
    case "atm:overdraft": {
      if (a.odDay === d || st.money >= 1) return (void toast(s, "Overdraft refused. The machine has seen your type before.", "bad"), true);
      a.odDay = d;
      a.debt += ATM.OD_DEBT;
      st.money += ATM.OD_CASH;
      toast(s, `Emergency overdraft: €${ATM.OD_CASH} now, €${ATM.OD_DEBT} back later. The bank calls this "a service". You call it a kebab.`, "drunk");
      return true;
    }
  }
  return false;
}

// ------------------------------------------------------------------ vending machine

export interface VendItem {
  id: string;
  label: string;
  price: number;
  /** an ItemId bought through the normal buy path (sim/commands.ts); absent = handled here */
  item?: string;
}
export const VEND: VendItem[] = [
  { id: "vend:patteri", label: "Patteri energy drink (blue, alarming)", price: 4, item: "patteri" },
  { id: "vend:munkki", label: "Munkki (vacuum-packed, from 2019)", price: 4, item: "munkki" },
  { id: "vend:water", label: "Bottle of water", price: 2, item: "water" },
  { id: "vend:warmers", label: `Hand warmers (pocket sun, ${Math.round(WARMER_MIN / 60)} h)`, price: WARMER_PRICE },
];

export function vendMenu(s: SimState, machine: string): MenuEntry[] {
  const t = thingsView(s);
  if (t.jam?.id === machine) return [{ kind: "action", id: "vend:stuck", label: "Your snack is stuck. Thump the machine" }];
  return VEND.map((v) => ({ kind: "action" as const, id: v.id, label: v.label, price: v.price }));
}

/**
 * Pay; maybe jam. Returns the item id to buy through the normal path (the caller pushes { type: "buy" } and the
 * price is refunded first so the buy path charges it), "warmers" when handled, or null (jammed / no money).
 */
export function vendPick(s: SimState, machine: string, id: string): string | null {
  const v = VEND.find((q) => q.id === id);
  if (!v) return null;
  const st = s.stats;
  const t = thingsOf(s);
  if (t.jam?.id === machine) return null;
  if (st.money < v.price)
    return (void toast(s, `€${v.price}. You have €${Math.floor(st.money)}. The machine blinks "INSERT COINS" at you, judgementally.`, "bad"), null);
  if (rand(s) < 0.1) {
    st.money -= v.price;
    t.jam = { id: machine, item: v.item ?? "warmers", price: v.price };
    toast(s, `The spiral turns… and stops. Your ${v.label.split(" (")[0].toLowerCase()} hangs there, tilted, mocking you. It needs a thump.`, "bad");
    return null;
  }
  if (!v.item) {
    st.money -= v.price;
    t.warmers = WARMER_MIN;
    toast(s, "You crack the hand warmer. A little pocket sun. Fires feel warmer and wet clothes dry faster for a while.", "good");
    return "warmers";
  }
  return v.item;
}

/**
 * The machine holding your snack is not in this world any more (a save from before it moved): the price comes back
 * and the jam is forgotten, so no "thump it" waits at a machine that is not there.
 */
export function vendGone(s: SimState, machine: string): void {
  const t = thingsOf(s);
  const j = t.jam;
  if (!j || j.id !== machine) return;
  t.jam = null;
  s.stats.money += j.price;
}

/** A thump: 60 % it drops (returns what to hand out, money already paid), else a line. */
export function vendThump(s: SimState, machine: string): string | null {
  const t = thingsOf(s);
  const j = t.jam;
  if (!j || j.id !== machine) return null;
  if (rand(s) < 0.6) {
    t.jam = null;
    if (j.item === "warmers") {
      t.warmers = WARMER_MIN;
      toast(s, "THUMP. The hand warmers drop. Violence: 1, vending machine: 0.", "good");
      return "warmers";
    }
    s.stats.money += j.price; // the buy path charges it again
    toast(s, "THUMP. It drops! The machine hums, defeated.", "good");
    return j.item;
  }
  toast(
    s,
    pick(s, [
      "THUMP. Nothing. A passer-by gives you a slow, sympathetic nod.",
      "THUMP. The snack wobbles. Hope is a dangerous thing.",
      "THUMP. Your foot hurts. The munkki does not care.",
    ]),
    "bad",
  );
  return null;
}

// ------------------------------------------------------------------ yard bits

const JUNK = [
  'Junk mail: a pizza menu, a gym flyer and a letter for "The Current Resident". You are not the current resident.',
  "A seed catalogue. In December. At −25 °C. Optimism is Finland's quiet superpower.",
  'A postcard from Tenerife: "Wish you were here. It\'s +24." Cruel.',
  "An electricity bill. You put it back very, very gently.",
  "Empty. Except for a single, frozen ladybird. You close the lid with respect.",
  'A flyer: "Lost: one reindeer. Answers to Pertti. Does not answer."',
];

/** Peek into a mailbox: a line; rarely (once per trip) a card pack (the caller hands it out). */
export function mailPeek(s: SimState, cards: boolean): { pack: boolean } {
  const t = thingsOf(s);
  t.mailN++;
  if (cards && !t.mailPack && t.mailN >= 2 && rand(s) < 0.04) {
    t.mailPack = true;
    toast(s, 'Between the flyers: a card pack addressed to "Whoever finds this". That\'s you!', "good");
    return { pack: true };
  }
  toast(s, pick(s, JUNK) + (rand(s) < 0.3 ? " (Reading other people's mail. Classy.)" : ""));
  return { pack: false };
}

/** Is this outhouse taken right now? (changes every ~10 game minutes, same for everyone) */
export function outhouseBusy(s: SimState, id: string): boolean {
  let h = Math.floor(s.time / 10) * 2654435761;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) % 100 < 20;
}

export function outhouseUse(s: SimState, id: string): void {
  if (outhouseBusy(s, id))
    return void toast(
      s,
      pick(s, [
        '"VARATTU!" (Occupied!) says a voice from inside. Then a long, cold sigh.',
        "Locked. From inside, someone is humming the Finnish national anthem. Slowly.",
      ]),
      "bad",
    );
  const st = s.stats;
  const b = st.bladder ?? 0;
  st.bladder = 0;
  toast(
    s,
    b > 30
      ? pick(s, [
          "You use the outhouse. The seat is −25 °C. You make a sound you didn't know you could make. Relief, though.",
          "Huussi. Styrofoam seat, frozen solid. Lapland luxury. Much better.",
        ])
      : pick(s, [
          "You sit in the outhouse for a bit. Nothing to do here, but it's out of the wind. Very peaceful. Very cold.",
          "A moment of quiet in the huussi. Someone has left a gossip magazine from 1997. You read about a royal wedding.",
        ]),
    b > 30 ? "good" : "info",
  );
}

export function takeLog(s: SimState): boolean {
  const t = thingsOf(s);
  if (t.logs >= 1) return (void toast(s, "One log at a time. Your arms are not a forklift."), false);
  t.logs = 1;
  toast(s, "You take a birch log from the pile. It's heavier than it looks. Any fire will take it.", "good");
  return true;
}

export function feedFire(s: SimState, h: HeatSource): void {
  const t = thingsOf(s);
  if (!t.logs) return;
  t.logs = 0;
  t.fed[h.id] = s.time + LOG_MIN;
  toast(
    s,
    pick(s, [
      "You throw the log on. The fire roars up, sparks everywhere. Everyone moves one step back, then two steps closer.",
      "Log on! The fire crackles its approval. Instant campfire hero.",
    ]),
    "good",
  );
}

export function lightGrill(s: SimState, h: HeatSource): void {
  const t = thingsOf(s);
  t.lit[h.id] = s.time + GRILL_MIN;
  delete t.grilled[h.id];
  toast(s, "You get the neighbour's grill going with a lighter and sheer stubbornness. Warm hands, guilty conscience.", "good");
}

export function grillMakkara(s: SimState, h: HeatSource): void {
  const t = thingsOf(s);
  if (t.grilled[h.id]) return void toast(s, "You already grilled their last makkara. The cooler is empty. So is your conscience.");
  t.grilled[h.id] = 1;
  s.stats.fun += 2;
  s.stats.energy = clamp(s.stats.energy + 10, 0, 100);
  noteHand(s, "eat", "makkara");
  toast(s, "There's a makkara in the cooler by the grill. Was. It's yours now: charred outside, lava inside. Perfect.", "good");
}
