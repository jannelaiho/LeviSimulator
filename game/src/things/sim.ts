import { clamp, day, hourOfDay, pick, rand, toast, TIME_SCALE } from "../sim/state";
import { noteHand } from "../sim/carry";
import type { ItemId, SimState, SimWorld } from "../sim/types";
import type { MenuEntry } from "../sim/items";
import { heatAt, heatSources, type HeatSource } from "../world/heat";
import type { AtmState, ThingsCommand, ThingsState } from "./simTypes";
export type { AtmState, ThingsCommand, ThingsState } from "./simTypes";

export const ATM = {
  BANK_START: 800,
  WITHDRAW: 250,
  FEE: 2,
  PARENTS: 100,
  PARENTS_BELOW: 200,
  OD_CASH: 50,
  OD_DEBT: 60,
  EAT_INTOX: 60,
  EAT_P: 0.12,
} as const;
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

export function thingsView(s: SimState): Readonly<ThingsState> {
  return (s as { things?: ThingsState }).things ?? EMPTY;
}

export function atmCardIn(s: SimState): boolean {
  return thingsView(s).atm.eatenDay === day(s);
}

function heatById(id: string): HeatSource | null {
  for (const h of heatSources()) if (h.id === id) return h;
  return null;
}

function report(s: SimState, tag: number): void {
  thingsOf(s).res = { tag };
}

export function applyThingsCommand(s: SimState, cmd: ThingsCommand): ItemId | null {
  switch (cmd.a) {
    case "atm":
      atmPick(s, cmd.id);
      report(s, cmd.tag);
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
      mailPeek(s);
      report(s, cmd.tag);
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

export function boostOf(s: SimState, h: HeatSource): number {
  const t = (s as { things?: ThingsState }).things;
  if (!t) return 0;
  if ((t.fed[h.id] ?? 0) > s.time) return 1.6;
  if ((t.lit[h.id] ?? 0) > s.time) return 1;
  return 0;
}

let boostState: SimState | null = null;
const boostNow = (h: HeatSource): number => (boostState ? boostOf(boostState, h) : 0);

const SINGE = [
  "Your mitten starts smoking. You wave it about. It smokes more.",
  "A smell of burnt wool. That's your mitten. Step back.",
  "Your eyebrows are now 20% shorter and 100% more interesting.",
  "Your jacket is steaming like a reindeer stew. A little back, maybe.",
];
const WARM = [
  "Feeling comes back to your fingers. They are not happy about it.",
  "Your toes send a thank-you card.",
  "Strangers nod. This is the most social a Finn gets.",
];
const DRY = "Your jeans unfreeze with a sad crackle. Dry-ish!";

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
  if (T.warmers > 0) T.warmers = Math.max(0, T.warmers - dt * TIME_SCALE);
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
  s.stats.warmth = clamp(s.stats.warmth + heat * 2 * dt, 0, 100);
  if (was && T.warmCd <= 0 && hit.heat > 0.3) {
    T.warmCd = 90;
    toast(s, pick(s, WARM), "good");
  }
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

const RECEIPT = [
  '"Have you considered NOT buying the €19 burger?"',
  '"Lapland thanks you for your contribution."',
  "Most of it is fees.",
  '"Glögi is not an investment."',
];

function atmDay(s: SimState): { a: AtmState; d: number } {
  return { a: thingsOf(s).atm, d: day(s) };
}

const withdrawable = (a: AtmState): number => Math.min(ATM.WITHDRAW, Math.max(0, a.bank - a.debt));

export function atmMenu(s: SimState): MenuEntry[] {
  const a = thingsView(s).atm,
    d = day(s);
  if (a.eatenDay === d) return [{ kind: "action", id: "atm:eaten", label: "Stare at the machine (it has your card)" }];
  const out: MenuEntry[] = [];
  const room = withdrawable(a);
  if (a.wdDay !== d && room > ATM.FEE) out.push({ kind: "action", id: "atm:withdraw", label: `Withdraw €${room} (daily limit, €${ATM.FEE} fee)` });
  else if (room <= ATM.FEE && a.debt > 0 && a.bank > 0)
    out.push({ kind: "action", id: "atm:repay", label: `Pay €${Math.round(Math.min(a.debt, a.bank))} off the overdraft` });
  else if (a.wdDay === d) out.push({ kind: "action", id: "atm:limit", label: "Withdraw (today's limit is used up)" });
  out.push({ kind: "action", id: "atm:balance", label: "Balance + receipt" });
  if (a.parentsDay !== d && s.stats.money + a.bank < ATM.PARENTS_BELOW)
    out.push({ kind: "action", id: "atm:parents", label: `Ask the parents for a transfer (€${ATM.PARENTS})` });
  if (a.odDay !== d && s.stats.money < 1)
    out.push({ kind: "action", id: "atm:overdraft", label: `Emergency overdraft: €${ATM.OD_CASH} now, €${ATM.OD_DEBT} later` });
  return out;
}

function payDebt(a: AtmState): number {
  const pay = Math.min(a.debt, Math.max(0, a.bank));
  a.debt -= pay;
  a.bank -= pay;
  return pay;
}

export function atmPick(s: SimState, id: string, name = "Rahaa"): boolean {
  const { a, d } = atmDay(s);
  const st = s.stats;
  if (id === "atm:eaten") return (void toast(s, `${name}: "CARD RETAINED." Try again tomorrow.`, "bad"), false);
  if ((id === "atm:withdraw" || id === "atm:parents" || id === "atm:overdraft") && st.intox > ATM.EAT_INTOX && rand(s) < ATM.EAT_P) {
    a.eatenDay = d;
    toast(s, `Three tries, three different PINs. ${name} keeps your card until tomorrow.`, "drunk");
    return false;
  }
  switch (id) {
    case "atm:withdraw": {
      if (a.wdDay === d) return (void toast(s, "Daily limit reached. The machine suggests 'budgeting'.", "bad"), true);
      const amt = withdrawable(a);
      if (amt <= ATM.FEE) return (void toast(s, `${name}: INSUFFICIENT FUNDS.`, "bad"), true);
      const paid = payDebt(a);
      a.bank -= amt;
      a.wdDay = d;
      st.money += amt - ATM.FEE;
      toast(s, `€${amt} out. (€${ATM.FEE} fee, because Lapland.)${paid ? ` €${paid} went to the overdraft.` : ""} Account: €${Math.round(a.bank)}.`, "good");
      return true;
    }
    case "atm:repay": {
      const paid = payDebt(a);
      toast(s, `€${Math.round(paid)} went to the overdraft. ${a.debt ? `You still owe €${Math.round(a.debt)}.` : "You owe nothing."}`, "good");
      return true;
    }
    case "atm:limit":
      toast(s, `Today's €${ATM.WITHDRAW} is already out. The limit resets at midnight.`);
      return true;
    case "atm:balance":
      toast(s, `RECEIPT · Wallet €${Math.floor(st.money)} · Holiday account €${Math.round(a.bank)}${a.debt ? ` · Owed €${a.debt}` : ""}. ${pick(s, RECEIPT)}`);
      return true;
    case "atm:parents": {
      if (a.parentsDay === d) return (void toast(s, 'The parents already sent money today: "AGAIN??"', "bad"), true);
      if (st.money + a.bank >= ATM.PARENTS_BELOW) return (void toast(s, "You're not broke enough to call home. Yet.", "info"), true);
      a.parentsDay = d;
      a.bank += ATM.PARENTS;
      const paid = payDebt(a);
      toast(
        s,
        pick(s, [
          `Mum sent €${ATM.PARENTS} and a voice message about wearing a hat.`,
          `Dad transferred €${ATM.PARENTS}. Reference: "FOOD NOT SHOTS".`,
          `€${ATM.PARENTS} from the parents. Reference: "Last time (this week)".`,
        ]) +
          (paid ? ` €${paid} went to the overdraft.` : "") +
          " It's in the account: withdraw it.",
        "good",
      );
      if (a.wdDay === d && a.bank > 0) {
        a.wdDay = 0;
      }
      return true;
    }
    case "atm:overdraft": {
      if (a.odDay === d || st.money >= 1) return (void toast(s, "Overdraft refused.", "bad"), true);
      a.odDay = d;
      a.debt += ATM.OD_DEBT;
      st.money += ATM.OD_CASH;
      toast(s, `€${ATM.OD_CASH} now, €${ATM.OD_DEBT} back later. The bank calls this "a service".`, "drunk");
      return true;
    }
  }
  return false;
}

export interface VendItem {
  id: string;
  label: string;
  price: number;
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
  if (t.jam?.id === machine) return [{ kind: "action", id: "vend:stuck", label: "Thump the machine (your snack is stuck)" }];
  return VEND.map((v) => ({ kind: "action" as const, id: v.id, label: v.label, price: v.price }));
}

export function vendPick(s: SimState, machine: string, id: string): string | null {
  const v = VEND.find((q) => q.id === id);
  if (!v) return null;
  const st = s.stats;
  const t = thingsOf(s);
  if (t.jam?.id === machine) return null;
  if (st.money < v.price) return (void toast(s, `€${v.price}. You have €${Math.floor(st.money)}.`, "bad"), null);
  if (rand(s) < 0.1) {
    st.money -= v.price;
    t.jam = { id: machine, item: v.item ?? "warmers", price: v.price };
    toast(s, `Your ${v.label.split(" (")[0].toLowerCase()} hangs there, mocking you. It needs a thump.`, "bad");
    return null;
  }
  if (!v.item) {
    st.money -= v.price;
    t.warmers = WARMER_MIN;
    toast(s, "A little pocket sun. Wet clothes dry faster for a while.", "good");
    return "warmers";
  }
  return v.item;
}

export function vendGone(s: SimState, machine: string): void {
  const t = thingsOf(s);
  const j = t.jam;
  if (!j || j.id !== machine) return;
  t.jam = null;
  s.stats.money += j.price;
}

export function vendThump(s: SimState, machine: string): string | null {
  const t = thingsOf(s);
  const j = t.jam;
  if (!j || j.id !== machine) return null;
  if (rand(s) < 0.6) {
    t.jam = null;
    if (j.item === "warmers") {
      t.warmers = WARMER_MIN;
      toast(s, "The hand warmers drop. Violence: 1, vending machine: 0.", "good");
      return "warmers";
    }
    s.stats.money += j.price;
    toast(s, "THUMP. It drops!", "good");
    return j.item;
  }
  toast(
    s,
    pick(s, [
      "THUMP. Nothing. A passer-by nods in sympathy.",
      "THUMP. The snack wobbles. Hope is a dangerous thing.",
      "THUMP. Your foot hurts. The munkki does not care.",
    ]),
    "bad",
  );
  return null;
}

const JUNK = [
  'A letter for "The Current Resident". You are not the current resident.',
  "A seed catalogue. In Lapland. Optimism.",
  'A postcard from Tenerife: "Wish you were here. It\'s +24." Cruel.',
  "An electricity bill. You put it back very, very gently.",
  "Empty, except for a single, frozen ladybird.",
  'A flyer: "Lost: one reindeer. Answers to Pertti. Does not answer."',
];

export function mailPeek(s: SimState): void {
  thingsOf(s).mailN++;
  toast(s, pick(s, JUNK));
}

export function outhouseBusy(s: SimState, id: string): boolean {
  let h = Math.floor(s.time / 10) * 2654435761;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) % 100 < 20;
}

export function outhouseUse(s: SimState, id: string): void {
  if (outhouseBusy(s, id))
    return void toast(s, pick(s, ['"VARATTU!" (Occupied!) Then a long, cold sigh.', "Locked. Someone inside is humming the national anthem. Slowly."]), "bad");
  const st = s.stats;
  const b = st.bladder ?? 0;
  st.bladder = 0;
  toast(
    s,
    b > 30
      ? pick(s, ["The seat is as cold as the air. Relief, though.", "Styrofoam seat, frozen solid. Lapland luxury."])
      : pick(s, ["At least it's out of the wind. Very peaceful. Very cold.", "Someone has left a gossip magazine from 1997. You read about a royal wedding."]),
    b > 30 ? "good" : "info",
  );
}

export function takeLog(s: SimState): boolean {
  const t = thingsOf(s);
  if (t.logs >= 1) return (void toast(s, "One log at a time."), false);
  t.logs = 1;
  toast(s, "Heavier than it looks. Any fire will take it.", "good");
  return true;
}

export function feedFire(s: SimState, h: HeatSource): void {
  const t = thingsOf(s);
  if (!t.logs) return;
  t.logs = 0;
  t.fed[h.id] = s.time + LOG_MIN;
  toast(s, pick(s, ["The fire roars up. Everyone moves one step back, then two steps closer.", "The fire crackles its approval."]), "good");
}

export function lightGrill(s: SimState, h: HeatSource): void {
  const t = thingsOf(s);
  t.lit[h.id] = s.time + GRILL_MIN;
  delete t.grilled[h.id];
  toast(s, "Warm hands, guilty conscience.", "good");
}

export function grillMakkara(s: SimState, h: HeatSource): void {
  const t = thingsOf(s);
  if (t.grilled[h.id]) return void toast(s, "The cooler is empty. So is your conscience.");
  t.grilled[h.id] = 1;
  s.stats.fun += 2;
  s.stats.energy = clamp(s.stats.energy + 10, 0, 100);
  noteHand(s, "eat", "makkara");
  toast(s, "Their last makkara: charred outside, lava inside. Perfect.", "good");
}
