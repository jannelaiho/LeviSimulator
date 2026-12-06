/**
 * (social) Handing things over: to NPCs (local) and to other players (over the quest relay, no worker change).
 *
 * The one transfer primitive: what you can give (giveables), take it out of your state (takeFrom), put it into
 * someone's state (putTo), per-game-day money caps. The (bum) "bum a cigarette" feature should use these too:
 *   giveables(s) / takeFrom(s, it) / putTo(s, it) / canHold(s, it) and GiveNet.offer(to, { kind: "cig", n: 1 }).
 *
 * Player to player (GiveNet): ["q", op, "give", data] on the existing quest relay (worker/room.ts validQuest only):
 *   open  [to, oid, kind, item, n, sips, total]   giver: "take this?" (the item stays with the giver)
 *   join  [giver, oid]                            receiver pressed E (once)
 *   done  [to, oid, kind, item, n, sips, total]   giver: removed it from its state just now → receiver adds it
 *   leave [peer, oid, why]                        declined / expired / gone / busy / full
 * The item leaves the giver only when the accept arrives (join) and the giver still has it; the receiver adds it
 * only on a "done" for the offer it accepted, once (dedupe by giver:oid). No answer = nothing moves.
 */
import type { SimState, ItemId } from "../sim";
import { carryOf } from "../sim/carry";
import { crimeOf } from "../sim/crime";
import { ITEMS } from "../sim/items";
import { drinkName } from "../sim";

export type GiveKind = "drink" | "cig" | "pack" | "eur";
export interface GiveItem {
  kind: GiveKind;
  /** drink: the item id */
  item?: ItemId;
  /** cigarettes / euros (drink: 1) */
  n: number;
  sips?: number;
  total?: number;
}

export const GIVE_QID = "give";
/** receiver's prompt (s); the giver's offer lives a little longer for the round trip */
export const OFFER_S = 8;
const GIVER_S = OFFER_S + 2;
/** accepted, waiting for "done" this long at most */
const ACK_S = 5;
/** between two offers / after a "no" from the same player */
const OFFER_CD_S = 3;
const DECLINED_CD_S = 20;
/** euros per game day: given away / received (anti-farming across characters) */
export const EUR_DAY_OUT = 100;
export const EUR_DAY_IN = 100;
export const EUR_STEPS = [10, 50];
/** how close to hand something over (m) */
export const GIVE_RANGE = 2.6;

interface GiftDay {
  day: number;
  outEur: number;
  inEur: number;
  /** player gives done (stats for tests) */
  given: number;
  got: number;
}
export function giftOf(s: SimState): GiftDay {
  const g = ((s as SimState & { gift?: GiftDay }).gift ??= { day: -1, outEur: 0, inEur: 0, given: 0, got: 0 });
  const day = Math.floor(s.time / 1440);
  if (g.day !== day) {
    g.day = day;
    g.outEur = g.inEur = 0;
  }
  return g;
}

export const isAlcohol = (id: ItemId | undefined): boolean => !!id && (ITEMS[id]?.intox ?? 0) > 0;

export function describe(it: GiveItem): string {
  if (it.kind === "drink") return it.item ? `the ${drinkName(it.item)}` : "a drink";
  if (it.kind === "cig") return it.n === 1 ? "a cigarette" : `${it.n} cigarettes`;
  if (it.kind === "pack") return `the pack (${it.n} cigarettes)`;
  return `€${it.n}`;
}

/** What you could hand over right now. */
export function giveables(s: SimState, money = true): GiveItem[] {
  const c = s.carry;
  const out: GiveItem[] = [];
  if (c?.hand && c.hand.sips > 0) out.push({ kind: "drink", item: c.hand.item, n: 1, sips: c.hand.sips, total: c.hand.total });
  if ((c?.cigs ?? 0) >= 1) out.push({ kind: "cig", n: 1 });
  if ((c?.cigs ?? 0) >= 2) out.push({ kind: "pack", n: c!.cigs });
  if (money) {
    const left = EUR_DAY_OUT - giftOf(s).outEur;
    for (const e of EUR_STEPS) if (s.stats.money >= e && left >= e) out.push({ kind: "eur", n: e });
  }
  return out;
}

/** Could s take it (hands free for a drink, money cap)? null = yes, else the reason. */
export function canHold(s: SimState, it: GiveItem): string | null {
  if (it.kind === "drink") return s.carry?.hand && s.carry.hand.sips > 0 ? "Your hands are full: finish or put down your drink first." : null;
  if (it.kind === "eur")
    return giftOf(s).inEur + it.n > EUR_DAY_IN ? `You've been handed €${EUR_DAY_IN} today already. The tax office would like a word.` : null;
  return null;
}

/** Take it out of s (false = no longer there). */
export function takeFrom(s: SimState, it: GiveItem): boolean {
  const c = carryOf(s);
  if (it.kind === "drink") {
    if (!c.hand || c.hand.sips <= 0 || (it.item && c.hand.item !== it.item)) return false;
    c.hand = null;
    return true;
  }
  if (it.kind === "cig" || it.kind === "pack") {
    if (it.n < 1 || c.cigs < it.n) return false;
    c.cigs -= it.n;
    return true;
  }
  const g = giftOf(s);
  if (it.n <= 0 || s.stats.money < it.n || g.outEur + it.n > EUR_DAY_OUT) return false;
  money(s, -it.n);
  g.outEur += it.n;
  return true;
}

/** Put it into s (call canHold first). */
export function putTo(s: SimState, it: GiveItem): void {
  const c = carryOf(s);
  if (it.kind === "drink" && it.item && ITEMS[it.item]) {
    const total = Math.max(1, Math.min(20, Math.round(it.total ?? it.sips ?? 4)));
    c.hand = { item: it.item, sips: Math.max(1, Math.min(total, Math.round(it.sips ?? total))), total };
  } else if (it.kind === "cig" || it.kind === "pack") c.cigs += Math.max(0, Math.min(40, Math.round(it.n)));
  else if (it.kind === "eur") {
    const n = Math.max(0, Math.min(EUR_STEPS[EUR_STEPS.length - 1], Math.round(it.n)));
    money(s, n);
    giftOf(s).inEur += n;
  }
}

function money(s: SimState, amount: number): void {
  const c = crimeOf(s);
  s.stats.money = Math.round((s.stats.money + amount) * 100) / 100;
  c.pop = { seq: c.pop.seq + 1, amount };
}

// ------------------------------------------------------------------ wire

const toWire = (to: number, oid: number, it: GiveItem): (number | string)[] => [
  to,
  oid,
  it.kind,
  it.item ?? "",
  Math.round(it.n),
  Math.round(it.sips ?? 0),
  Math.round(it.total ?? 0),
];
function fromWire(d: unknown[]): GiveItem | null {
  const kind = d[2],
    item = d[3],
    n = Number(d[4]);
  if (kind !== "drink" && kind !== "cig" && kind !== "pack" && kind !== "eur") return null;
  if (!Number.isFinite(n) || n < 1) return null;
  if (kind === "drink" && (typeof item !== "string" || !(item in ITEMS))) return null;
  if (kind === "eur" && !EUR_STEPS.includes(n)) return null;
  return { kind, item: kind === "drink" ? (item as ItemId) : undefined, n, sips: Number(d[5]) || 0, total: Number(d[6]) || 0 };
}
const same = (a: GiveItem, b: GiveItem) => a.kind === b.kind && (a.item ?? "") === (b.item ?? "") && a.n === b.n;

const WHY = ["declined", "expired", "gone", "busy", "full"] as const;

export interface GiveNetHooks {
  send(op: string, qid: string, data: (number | string)[]): boolean;
  selfId(): number;
  getState(): SimState;
  toast(text: string, kind?: "info" | "good" | "bad"): void;
  /** (bum) one cigarette: push { a: "giveCig", player } / { a: "gotCig", player } (sim/bum.ts); absent = direct state change */
  cigOut?(nick: string): void;
  cigIn?(nick: string): void;
  /** seconds (tests may drive it) */
  now?(): number;
}

interface Out {
  to: number;
  nick: string;
  oid: number;
  it: GiveItem;
  t: number;
}
interface In {
  from: number;
  nick: string;
  oid: number;
  it: GiveItem;
  t: number;
  accepted: number;
}

export class GiveNet {
  out: Out | null = null;
  inc: In | null = null;
  private nextOid = 1 + Math.floor(Math.random() * 1000);
  private lastOffer = -1e9;
  private declinedBy = new Map<number, number>();
  private seen = new Set<string>();
  /** offers I accepted (giver:oid → item, time): a late "done" still lands, exactly once */
  private acc = new Map<string, { it: GiveItem; t: number }>();
  /** tests: what happened (plain) */
  readonly log: string[] = [];

  constructor(private h: GiveNetHooks) {}

  private now(): number {
    return this.h.now ? this.h.now() : performance.now() / 1000;
  }

  /** Can I offer now (no pending offer, cooldowns)? null = yes, else why not. */
  blocked(to: number): string | null {
    const t = this.now();
    if (this.out) return "You're already holding something out.";
    if (t - this.lastOffer < OFFER_CD_S) return "One thing at a time.";
    if (t - (this.declinedBy.get(to) ?? -1e9) < DECLINED_CD_S) return "They just said no. Give it a moment.";
    return null;
  }

  /** Giver: hold something out to player `to`. */
  offer(to: number, nick: string, it: GiveItem): boolean {
    if (this.blocked(to)) return false;
    const s = this.h.getState();
    if (!giveables(s).some((g) => same(g, it))) return false;
    const oid = this.nextOid++ % 1_000_000;
    if (!this.h.send("open", GIVE_QID, toWire(to, oid, it))) {
      this.h.toast("Couldn't reach the server. You keep it.", "bad");
      return false;
    }
    this.out = { to, nick, oid, it, t: this.now() };
    this.lastOffer = this.out.t;
    this.log.push(`offer ${to} ${oid} ${describe(it)}`);
    this.h.toast(`You hold out ${describe(it)} to ${nick}.`, "info");
    return true;
  }

  /** Receiver: E on the prompt. Sends the accept once. */
  accept(): boolean {
    const i = this.inc;
    if (!i || i.accepted) return false;
    const s = this.h.getState();
    const why = canHold(s, i.it);
    if (why) {
      this.h.toast(why, "bad");
      this.h.send("leave", GIVE_QID, [i.from, i.oid, 4]);
      this.inc = null;
      return true;
    }
    if (!this.h.send("join", GIVE_QID, [i.from, i.oid])) return false;
    i.accepted = this.now();
    this.acc.set(`${i.from}:${i.oid}`, { it: i.it, t: i.accepted });
    this.log.push(`accept ${i.from} ${i.oid}`);
    return true;
  }

  decline(): void {
    const i = this.inc;
    if (!i || i.accepted) return;
    this.h.send("leave", GIVE_QID, [i.from, i.oid, 0]);
    this.inc = null;
  }

  /** The prompt for the receiver ("Take Kalle's beer"), null when nothing is offered. */
  pendingLabel(): string | null {
    const i = this.inc;
    if (!i || i.accepted) return null;
    return `Take ${describe(i.it)} from ${i.nick}`;
  }

  /** Quest relay message (true = it was ours). */
  receive(id: number, nick: string, op: string, qid: string, data: unknown[]): boolean {
    if (qid !== GIVE_QID) return false;
    const me = this.h.selfId();
    if (!me || id === me || Number(data[0]) !== me) return true;
    const oid = Number(data[1]);
    const s = this.h.getState();
    if (op === "open") {
      const it = fromWire(data);
      if (!it || !Number.isFinite(oid)) return true;
      if (this.inc && this.inc.from !== id) {
        this.h.send("leave", GIVE_QID, [id, oid, 3]); // one pending offer per receiver
        return true;
      }
      if (this.inc?.accepted) return true;
      this.inc = { from: id, nick, oid, it, t: this.now(), accepted: 0 };
      this.log.push(`offered ${id} ${oid} ${describe(it)}`);
      return true;
    }
    if (op === "join") {
      const o = this.out;
      if (!o || o.to !== id || o.oid !== oid) return true; // stale / double press: nothing (more) moves
      this.out = null;
      if (this.now() - o.t > GIVER_S) {
        this.h.send("leave", GIVE_QID, [id, oid, 1]);
        this.log.push(`late ${id} ${oid}`);
        return true;
      }
      // one cigarette goes through the (bum) sim commands (sim/bum.ts giveCig / gotCig): checked here, taken on send
      const viaBum = o.it.kind === "cig" && o.it.n === 1 && !!this.h.cigOut;
      if (viaBum ? (s.carry?.cigs ?? 0) < 1 : !takeFrom(s, o.it)) {
        this.h.send("leave", GIVE_QID, [id, oid, 2]);
        this.h.toast(`You no longer have ${describe(o.it)}.`, "bad");
        return true;
      }
      if (!this.h.send("done", GIVE_QID, toWire(id, oid, o.it))) {
        if (!viaBum) putTo(s, o.it); // never sent: it stays with you
        if (o.it.kind === "eur") {
          const g = giftOf(s);
          g.outEur -= o.it.n;
          g.inEur -= o.it.n;
        }
        this.h.toast("The connection hiccupped. You keep it.", "bad");
        return true;
      }
      giftOf(s).given++;
      this.log.push(`gave ${id} ${oid}`);
      if (viaBum)
        this.h.cigOut!(o.nick); // its own toast + fun
      else {
        this.h.toast(`${o.nick} takes ${describe(o.it)}.`, "good");
        s.stats.fun += 1;
      }
      return true;
    }
    if (op === "done") {
      const key = `${id}:${oid}`;
      const a = this.acc.get(key);
      if (this.seen.has(key) || !a) return true;
      const it = fromWire(data);
      if (!it || !same(it, a.it)) return true;
      this.seen.add(key);
      this.acc.delete(key);
      if (this.inc && this.inc.from === id && this.inc.oid === oid) this.inc = null;
      if (canHold(s, it)) return true; // changed meanwhile: cannot happen for drinks (checked on accept, nothing else fills hands that fast)
      giftOf(s).got++;
      this.log.push(`got ${id} ${oid}`);
      if (it.kind === "cig" && it.n === 1 && this.h.cigIn) return (this.h.cigIn(nick), true); // (bum) lit for you / into the pack
      putTo(s, it);
      this.h.toast(`${nick} hands you ${describe(it)}.${it.kind === "drink" ? " Q: sip." : ""}`, "good");
      return true;
    }
    if (op === "leave") {
      const why = WHY[Number(data[2])] ?? "declined";
      if (this.out && this.out.to === id && this.out.oid === oid) {
        this.out = null;
        if (why === "declined") this.declinedBy.set(id, this.now());
        this.h.toast(
          why === "busy"
            ? `${nick} is busy with someone else's offer.`
            : why === "full"
              ? `${nick}'s hands are full.`
              : `${nick} doesn't take it. You keep it.`,
          "info",
        );
        this.log.push(`back ${why}`);
      }
      if (this.inc && this.inc.from === id && this.inc.oid === oid) {
        this.inc = null;
        if (why === "expired") this.h.toast(`Too slow: ${nick} kept it.`, "info");
      }
      return true;
    }
    return true;
  }

  /** Expire offers (call every frame). */
  update(): void {
    const t = this.now();
    if (this.out && t - this.out.t > GIVER_S) {
      this.h.toast(`${this.out.nick} didn't take it. You keep ${describe(this.out.it)}.`, "info");
      this.log.push(`expired ${this.out.oid}`);
      this.out = null;
    }
    const i = this.inc;
    if (i && !i.accepted && t - i.t > OFFER_S) this.inc = null;
    for (const [k, a] of this.acc) if (t - a.t > 60) this.acc.delete(k);
    if (i && i.accepted && t - i.accepted > ACK_S) {
      this.inc = null;
      this.h.toast(`The hand-over with ${i.nick} fell through.`, "info");
    }
  }
}
