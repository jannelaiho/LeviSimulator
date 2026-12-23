import { kindDef } from "./kinds/registry";
import type { Command, SimState } from "../sim";
import { clamp } from "../sim/state";
import { hash01 } from "../npc/rng";
import { reportScore } from "../scores/report";
import { herdAt } from "./herd";
import type { Contests } from "./contest";
import { Path, type Places } from "./places";
import { barFirst, barMember, ENTOURAGE, STAG } from "../../../places/levi/content/events/barWalk";
import {
  bigairField,
  karaokeField,
  celebOf,
  dayPlan,
  mmToClock,
  raceOrder,
  raceOrderOn,
  REINDEER,
  REINDEER_ODDS,
  sculptureWinner,
  seedDay,
  seedT,
  slalomField,
  type Happening,
  type HappeningKind,
} from "./schedule";

export interface HappState {
  v: 1;
  done: string[];
  kinds: string[];
  ach: string[];
  bet?: { id: string; deer: number; amount: number } | null;
  vote?: { id: string; pick: number } | null;
  run?: { id: string; t: number; next: number; missed: number; still: number } | null;
  best?: { id: string; t: number; paid: boolean; won?: number } | null;
  dares?: { id: string; n: number; cd: number } | null;
  air?: AirRun | null;
  sled?: SledRun | null;
  heat?: { h: Happening; heat: number; time: number; missed: number } | null;
  finish?: { h: Happening; time: number; missed: number; wait: number } | null;
  kara?: { id: string; best: number; paid: boolean; sung: number } | null;
}

export interface AirResult {
  air: number;
  flips: number;
  halfSpins: number;
  name: string;
  landed: boolean;
  judges: number[];
  total: number;
  place: number;
}
export interface AirRun {
  id: string;
  phase: "ready" | "air" | "result";
  tries: number;
  t: number;
  airT: number;
  flip: number;
  spin: number;
  prevD: number;
  best: number;
  paid: boolean;
  won?: number;
  last: AirResult | null;
}
export interface SledRun {
  id: string;
  heat: number;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  stam: number;
  stop: number;
  next: number;
  missed: number;
  t: number;
  done: boolean;
  doneT: number;
  /** 0 until the friends in the heat are counted */
  place: number;
  of?: number;
  slot?: number;
}

const SLALOM_PRIZES = [150, 80, 40];
const AIR_PRIZES = [200, 100, 50];
export const AIR_TRIES = 3;
export const RAMP_L = 7,
  RAMP_H = 1.9;
export const rampH = (d: number) => (d <= -RAMP_L || d >= 0 ? 0 : RAMP_H * Math.pow((d + RAMP_L) / RAMP_L, 1.6));
export const JUDGES = ["Kaarina (FIN)", "Hansi (AUT)", "Ludvig (SWE)"] as const;
const TAU = Math.PI * 2;

export const DERBY_HEAT = 100,
  DERBY_LINEUP = 12,
  DERBY_LAPS = 2,
  DERBY_CPS = 6;
/** Sideways steps, in metres, that keep players who start together off each other's skis. */
const START_SIDE = [0, 1.4, -1.4, 2.8, -2.8];
/** Metres behind the start line and to its side, clear of the herder and within the course limit. */
export const DERBY_GRID = [
  [4, -4],
  [4, 6],
  [10, -2],
  [10, 6],
  [10, 2],
] as const;
/** How far the herder stands from the tent towards the start line, 0 to 1. */
export const DERBY_HERDER = 0.25;
const COURSE_LIMIT_M = 8;
const LICHEN_S = 2.5;
/** How far down the head of a tired reindeer is, 0 to 1, with `left` seconds of its meal to go. */
export const grazing = (left: number): number => (left > 0 ? Math.min(1, (LICHEN_S - left) * 2.5, left * 2.5) : 0);
const ON_PLACE_M = 1.2;

/** Friends at one sign-up point, which reaches 12 m to each side. */
const SIGN_UP_M = 25;
type Spot = { x: number; z: number };
/** `ready`: false for one who may stand on a place, but has not signed up. */
type Rival = Spot & { id: number; ready?: boolean };
const apart = (p: Spot, q: Spot) => Math.hypot(p.x - q.x, p.z - q.z);

/**
 * A start place nobody stands on. Friends signing up together, who cannot yet see each other move, part by counting the
 * lower ids still at the sign-up; whoever already stands on a place is left out of both counts.
 */
export function startPlace(places: readonly (readonly number[])[], me: Spot & { id: number }, others: readonly Rival[]): number {
  const holds = places.map(([x, z]) => others.find((o) => o.ready !== false && apart(o, { x, z }) < ON_PLACE_M));
  const free = holds.flatMap((o, i) => (o ? [] : [i]));
  const turn = others.filter((o) => o.id < me.id && !holds.includes(o) && apart(o, me) < SIGN_UP_M).length;
  return free.length ? free[turn % free.length] : turn % places.length;
}
export const DERBY_LANES = [-4, -1.4, 1.4, 4];
export const DERBY_NPCS = ["Aslak & Salama", "Pirjo & Pörrö", "Uula & Turbo-Tonttu", "Elle & Pertti", "Niilo & Lumipallo", "Sanna & Rudolfin Serkku"] as const;

/** How long the news of a friend who finished just before me may take, in real seconds. */
const NEWS_S = 1.5;
const hundredths = (seconds: number): number => Math.round(seconds * 100);

export function derbyHeat(heat: number, lapLen: number): { name: string; T: number; stopAt: number }[] {
  const out: { name: string; T: number; stopAt: number }[] = [];
  const off = Math.floor(hash01(heat, 91) * DERBY_NPCS.length);
  for (let i = 0; i < 3; i++) {
    const T = ((lapLen * DERBY_LAPS) / 8.6) * (0.92 + hash01(heat, 92 + i) * 0.38);
    out.push({ name: DERBY_NPCS[(off + i * 2) % DERBY_NPCS.length], T, stopAt: hash01(heat, 95 + i) < 0.3 ? 0.3 + hash01(heat, 98 + i) * 0.5 : -1 });
  }
  return out;
}
export function derbyNpcS(n: { T: number; stopAt: number }, t: number, total: number): number {
  if (t <= 0) return 0;
  const stop = n.stopAt > 0 ? 3 : 0;
  const T = n.T;
  const run = (tt: number) => {
    const k = Math.min(1, tt / (T - stop));
    return (k < 0.08 ? (k * k) / 0.16 : k - 0.04) / 0.96;
  };
  let tt = t;
  if (stop && t > n.stopAt * T) tt = Math.max(n.stopAt * T, t - stop);
  return Math.min(1, run(tt)) * total;
}

function airName(flips: number, dir: number, halfSpins: number): string {
  const deg = halfSpins * 180;
  const mult = flips === 2 ? "Double " : flips === 3 ? "Triple " : flips > 3 ? `${flips}x ` : "";
  if (flips && deg) return `${mult}${dir > 0 ? "Back" : "Front"} cork ${deg}`;
  if (flips) return `${mult}${dir > 0 ? "backflip" : "frontflip"}`.replace(/^./, (c) => c.toUpperCase());
  if (deg) return `${deg}${halfSpins % 2 ? " (landed switch)" : ""}`;
  return "Straight air";
}

type S = SimState & { happenings?: HappState };

export const SCULPTURES = ["Giant snowman with sunglasses", "Reindeer doing yoga", "Sauna stove (functional?)", "A ski boot, size 98"] as const;

export const ACHIEVEMENTS: Record<string, string> = {
  first: "Joiner — attended your first Levi happening",
  five: "Social butterfly — five different happenings",
  aurora: "Revontulet — saw the northern lights",
  podium: "Slalom podium",
  selfie: "Paparazzi — selfie with a celebrity",
  groom: "Honorary groom — three polttarit dares",
  deer: "Reindeer whisperer — won a bet",
  sauna: "Löyly legend — won the sauna marathon",
  coal: "Naughty list — Joulupukki gave you coal",
  storm: "Snow globe — survived a whiteout outdoors",
  air: "Send it — Big Air podium",
  derby: "Poromies — won a reindeer sled heat",
  karaoke: "Karaoke legend — topped karaoke night",
};

const DARES = [
  {
    text: "DARE: down a shot of Salmiakki-kossu in one go!",
    done: "You did it. Your face did a thing. The group chants your name (wrong name, but still).",
    fun: 15,
    intox: 12,
  },
  {
    text: "DARE: sing the chorus of a Finnish schlager to a stranger!",
    done: "'Ei oo, ei oo, ei oo…' A stranger joins in. Then three more. Goosebumps.",
    fun: 14,
    intox: 0,
  },
  {
    text: "DARE: belly-flop into the snowbank!",
    done: "FWUMP. Perfect form. The groom gives you a 9.5. You find snow in places snow should not be.",
    fun: 20,
    intox: 0,
  },
  {
    text: "DARE: wear the groom's reindeer antlers into the next bar!",
    done: "The bouncer looks at the antlers. Then at you. 'Respect.' You're in.",
    fun: 16,
    intox: 4,
  },
] as const;

/** What a podium still owes: a better place later in the same contest pays only the difference. */
function podiumPay(rec: { paid: boolean; won?: number }, prizes: readonly number[], place: number): number {
  const won = rec.won ?? (rec.paid ? prizes[0] : 0);
  const prize = prizes[place - 1] ?? 0;
  if (prize <= won) return 0;
  rec.won = prize;
  rec.paid = true;
  return prize - won;
}

const near = (s: SimState, x: number, z: number, r: number) => Math.hypot(s.player.x - x, s.player.z - z) <= r;
const outdoors = (s: SimState) => !s.interior && s.player.mode !== "inside" && !s.blackout;
const dayOfTime = (t: number) => Math.floor(t / 1440) + 1;

const o4 = [0, 0, 0, 0];
const o4b = [0, 0, 0, 0];

export const torchS = (P: Places, h: Happening, now: number) => clamp((now - h.start) / ((h.end - h.start) * 0.75), 0, 1) * P.torch.path.total;

export const RACE_BETS = 20,
  RACE_END = 42;

export function polttaritAt(P: Places, h: Happening, now: number, i: number, out: number[]): number[] {
  return barMember(P.barWalk, STAG, barFirst(P.barWalk, hash01(seedT(h), 3)), Math.max(0, now - h.start), i, out);
}
export function entourageAt(P: Places, h: Happening, now: number, i: number, out: number[], lag = 0): number[] {
  return barMember(P.barWalk, ENTOURAGE, barFirst(P.barWalk, hash01(seedT(h), 3)), Math.max(0, now - h.start) - lag, i, out);
}

export const STAR_FAR = -1,
  STAR_AWAY = 0,
  STAR_COMING = 1,
  STAR_HERE = 2;
const o6 = [0, 0, 0, 0, 0, 0];

export function livePos(P: Places, h: Happening, now: number, out: number[] = [0, 0, 0, 0]): number[] {
  switch (h.kind) {
    case "polttarit":
      polttaritAt(P, h, now, 0, o6);
      for (let k = 0; k < 4; k++) out[k] = o6[k];
      return out;
    case "celeb":
      entourageAt(P, h, now, 0, o6);
      for (let k = 0; k < 4; k++) out[k] = o6[k];
      return out;
    case "herd":
      herdAt(P, h, now, 0, out);
      return out;
    case "torch":
      P.torch.path.at(torchS(P, h, now), out);
      return out;
    default: {
      const pos = kindDef(h.kind)?.pos;
      if (pos) return pos(P, h, now, out);
      out[0] = h.x;
      out[1] = h.z;
      out[2] = out[3] = 0;
      return out;
    }
  }
}

export class Rules {
  private plans = new Map<number, Happening[]>();
  clearPlans(): void {
    this.plans.clear();
  }
  private lastNow = -1;

  sledIn = { f: 0, r: 0 };
  /** Which of the start places this player takes. */
  startSlot: (places: readonly (readonly number[])[], sleighs?: boolean) => number = () => 0;
  clock: () => number = () => Date.now() / 1000;

  /** What friends do in the same contests. */
  friends: Contests | null = null;

  starAt: (h: Happening, out: number[]) => number = () => STAR_FAR;

  constructor(readonly P: Places) {}

  at(h: Happening, now: number): number[] {
    return livePos(this.P, h, now, [0, 0, 0, 0]);
  }

  /** The slalom's first prize beyond the money: hands it over and returns what to say, or null when there is none. */
  onSlalomWin: ((s: SimState) => string | null) | null = null;

  shift = 0;
  setShift(n: number): void {
    if (n === this.shift) return;
    this.shift = n;
    this.plans.clear();
  }

  plan(day: number): Happening[] {
    let p = this.plans.get(day);
    if (!p) {
      // the world day, not the trip day: online, trip day 1's "yesterday" still has late happenings running just after world midnight
      p = day + this.shift >= 1 ? dayPlan(day + this.shift, this.P) : [];
      if (this.shift) {
        const k = this.shift * 1440;
        for (const h of p) {
          h.start -= k;
          h.end -= k;
          if (h.announce >= 0) h.announce -= k;
          h.wofs = k;
        }
      }
      this.plans.set(day, p);
      if (this.plans.size > 6) this.plans.delete(this.plans.keys().next().value as number);
    }
    return p;
  }

  around(now: number): Happening[] {
    const d = dayOfTime(now);
    return [...this.plan(d - 1).filter((h) => h.end > now - 60), ...this.plan(d)];
  }

  active(now: number, kind?: HappeningKind): Happening | null {
    for (const h of this.around(now)) if (now >= h.start && now < h.end && (!kind || h.kind === kind)) return h;
    return null;
  }

  state(s: S): HappState {
    if (!s.happenings || s.happenings.v !== 1) s.happenings = { v: 1, done: [], kinds: [], ach: [] };
    return s.happenings;
  }

  private once(hs: HappState, key: string): boolean {
    if (hs.done.includes(key)) return false;
    hs.done.push(key);
    return true;
  }

  private toast(s: SimState, text: string, kind: "info" | "good" | "bad" | "drunk" = "info"): void {
    s.events.push({ text, kind });
  }

  achieve(s: S, key: string): void {
    const hs = this.state(s);
    if (hs.ach.includes(key)) return;
    hs.ach.push(key);
    s.stats.fun += 10;
    s.events.push({ text: `🏆 Achievement: ${ACHIEVEMENTS[key] ?? key}`, kind: "good", after: true });
  }

  private attend(s: S, h: Happening): void {
    const hs = this.state(s);
    if (!hs.kinds.includes(h.kind)) {
      hs.kinds.push(h.kind);
      if (hs.kinds.length === 1) this.achieve(s, "first");
      if (hs.kinds.length === 5) this.achieve(s, "five");
    }
  }

  liftHold(now: number): boolean {
    return !!this.active(now, "storm");
  }

  tick(s: S, dt: number, commands: Command[]): void {
    const now = s.time;
    const hs = this.state(s);
    const jump = this.lastNow >= 0 && Math.abs(now - this.lastNow) > 30;
    this.lastNow = now;
    const st = s.stats;
    const out = outdoors(s);
    this.settleMissedBet(s, now);
    for (const h of this.around(now)) {
      if (h.announce >= 0 && now >= h.announce && now < h.start && this.once(hs, h.id + ":a"))
        s.events.push({
          text: `📣 ${mmToClock(h.start)} ${h.title}${h.title.includes(h.place.replace(/^(at|on|in) /, "")) ? "" : " " + h.place} — ${h.blurb}`,
          kind: "info",
          announce: true,
        });
      if (now < h.start || now >= h.end + 3) continue;
      const live = now < h.end;
      if (live && (h.kind !== "celeb" || this.starShown(h)) && this.once(hs, h.id + ":s") && !jump) this.startToast(s, h);
      const pos = livePos(this.P, h, now, o4);
      const close = (r: number) => out && near(s, pos[0], pos[1], r);
      const prog = (now - h.start) / (h.end - h.start);
      switch (h.kind) {
        case "torch":
          if (live && close(220) && this.once(hs, h.id + ":see")) {
            st.fun += 6;
            this.attend(s, h);
            this.toast(s, "A ribbon of torches snakes down the slope. Even the drunks go quiet for a second.", "good");
          }
          if (prog > 0.6 && out && near(s, this.P.torch.base[0], this.P.torch.base[1], 70) && this.once(hs, h.id + ":glogi")) {
            st.fun += 15;
            st.intox = clamp(st.intox + 5, 0, 100);
            s.record.drinks++;
            this.attend(s, h);
            this.toast(s, "FREE GLÖGI! An instructor with a singed eyebrow hands you a steaming cup. Kippis!", "good");
          }
          break;
        case "fireworks":
          if (live && out && near(s, h.x, h.z, 900) && prog > 0.15 && this.once(hs, h.id + ":see")) {
            st.fun += 20;
            this.attend(s, h);
            this.toast(s, "Ooooh! Aaaah! Somebody's mitten is on fire. Worth it.", "good");
          }
          break;
        case "aurora":
          if (live && out && prog > 0.05 && this.once(hs, h.id + ":see")) {
            st.fun += 25;
            this.attend(s, h);
            this.achieve(s, "aurora");
            this.toast(s, "You stare up at the revontulet. A tourist next to you is crying. So are you, a little.", "good");
          }
          break;
        case "storm":
          if (live && out && prog > 0.5 && this.once(hs, h.id + ":in")) this.achieve(s, "storm");
          break;
        case "foam":
          if (live && close(22) && this.once(hs, h.id + ":foam")) {
            st.fun += 18;
            this.attend(s, h);
            this.toast(s, "You dive into the foam in ski boots. You are now 40% foam, 60% joy.", "good");
          }
          break;
        case "reindeer":
          this.tickRace(s, h, now, close(120));
          break;
        case "sculpture":
          this.tickSculpture(s, h, now, close(45));
          break;
        case "polttarit":
          if (hs.dares && hs.dares.id === h.id) hs.dares.cd -= dt;
          break;
        case "bus":
          if (live && now - h.start > 68 && close(40) && this.once(hs, h.id + ":hi")) {
            st.fun += 4;
            this.toast(s, "A tourist with three suitcases asks you where Santa lives. You point vaguely north. Everyone is happy.");
          }
          break;
        case "karaoke":
          if (live && s.interior && this.P.karaoke && s.interior.id.split(":")[0] === this.P.karaoke.id && this.once(hs, h.id + ":in")) {
            st.fun += 5;
            this.attend(s, h);
            this.toast(s, "🎤 Karaoke night! Somebody is murdering a tango on stage. Walk up to the KARAOKE sign and press E to sign up.", "good");
          }
          break;
        case "derby":
        case "bigair":
          if (live && close(60) && this.once(hs, h.id + ":see")) {
            st.fun += 4;
            this.attend(s, h);
          }
          break;
        case "celeb":
        case "santa":
        case "sauna":
        case "slalom":
        case "live":
          break;
      }
      if (!live && this.once(hs, h.id + ":e")) this.endToast(s, h);
    }
    this.tickSlalom(s, dt, commands);
    this.tickAir(s, dt);
    if (hs.done.length > 200) {
      const d = dayOfTime(now) + this.shift;
      hs.done = hs.done.filter((k) => Number(k.split(":")[0]) >= d - 1);
    }
  }

  private starShown(h: Happening): boolean {
    const c = this.starAt(h, o4b);
    return c === STAR_FAR || c === STAR_HERE;
  }

  private startToast(s: S, h: Happening): void {
    switch (h.kind) {
      case "aurora":
        return this.toast(s, "🌌 REVONTULET! The northern lights are out — look north! Everyone in the street just stopped.", "good");
      case "celeb": {
        const c = celebOf(seedDay(h));
        return this.toast(
          s,
          `🤳 OMG is that ${c.name}, ${c.what}? Spotted near the bars, a crowd is forming. (walk up to them and press E for a selfie)`,
          "good",
        );
      }
      case "storm":
        return this.toast(s, "🌨️ WHITEOUT. Lifts are on hold until it blows over. Visibility: your own nose, on a good day.", "bad");
      case "bus":
        return;
      default:
        return;
    }
  }

  private endToast(s: S, h: Happening): void {
    switch (h.kind) {
      case "storm":
        return this.toast(s, "The storm has blown over. Lifts are running again. The world is very, very white.", "good");
      case "slalom":
        return this.slalomResults(s, h);
      case "bigair":
        return this.airResults(s, h);
      case "karaoke":
        return this.karaokeResults(s, h);
      case "aurora":
        return this.toast(s, "The revontulet fade. Somewhere, a camera roll has 400 blurry green photos.");
    }
  }

  private tickRace(s: S, h: Happening, now: number, close: boolean): void {
    const hs = this.state(s);
    const t = now - h.start;
    if (t >= RACE_BETS && this.once(hs, h.id + ":go")) {
      if (close) this.toast(s, "🦌 AND THEY'RE OFF! Six reindeer, six sleighs, zero sense of direction.", "info");
      if (close) this.attend(s, h);
    }
    if (t >= RACE_END && this.once(hs, h.id + ":res")) {
      const order = raceOrder(h);
      const w = order[0];
      const lines = [
        `${REINDEER[order[order.length - 1]]} stopped halfway to eat a tourist's hat.`,
        `${REINDEER[order[1]]} was leading until it saw a lichen.`,
        `${REINDEER[order[2]]} ran the course backwards. Twice.`,
      ];
      const bet = hs.bet && hs.bet.id === h.id ? hs.bet : null;
      let msg = `🦌 Reindeer race result: ${REINDEER[w]} wins! ${lines[Math.floor(hash01(seedT(h), 9) * 3)]}`;
      if (bet) msg += this.settleBet(s, bet, w);
      if (bet || close) this.toast(s, msg, bet && bet.deer === w ? "good" : "info");
    }
  }

  private settleBet(s: S, bet: NonNullable<HappState["bet"]>, winner: number): string {
    this.state(s).bet = null;
    if (bet.deer !== winner) return ` Your €${bet.amount} on ${REINDEER[bet.deer]} is now reindeer feed.`;
    const win = bet.amount * REINDEER_ODDS[winner];
    s.stats.money += win;
    s.stats.fun += 20;
    this.achieve(s, "deer");
    return ` Your bet pays €${win}!`;
  }

  /** Sleep, a blackout or time away can carry the clock past the whole race. */
  private settleMissedBet(s: S, now: number): void {
    const bet = this.state(s).bet;
    if (!bet) return;
    const raceDay = parseInt(bet.id, 10);
    // offline days count from the trip's start and online days from the world's: only a bet of the same count can be over
    if (raceDay < this.shift / 2) return;
    let over = (raceDay - this.shift) * 1440;
    for (const h of this.plan(raceDay - this.shift)) if (h.id === bet.id) over = h.end + 3;
    if (now < over) return;
    const winner = raceOrderOn(raceDay)[0];
    const won = bet.deer === winner;
    this.toast(s, `🦌 You missed the reindeer race: ${REINDEER[winner]} won.${this.settleBet(s, bet, winner)}`, won ? "good" : "info");
  }

  private tickSculpture(s: S, h: Happening, now: number, close: boolean): void {
    const hs = this.state(s);
    const n = Math.max(1, this.P.sculptures.length);
    if (close && now - h.start > 120 && this.once(hs, h.id + ":see")) {
      s.stats.fun += 6;
      this.attend(s, h);
      this.toast(s, "Snow sculptors at work. One of them is using a cheese grater. Art.");
    }
    if (now >= h.end && this.once(hs, h.id + ":res")) {
      const w = sculptureWinner(h, n);
      const v = hs.vote && hs.vote.id === h.id ? hs.vote.pick : -1;
      if (v >= 0 || close)
        this.toast(
          s,
          `☃️ Snow sculpture winner: "${SCULPTURES[w % SCULPTURES.length]}"!${v === w ? " You voted for it! +fun, and the sculptor hugs you. Cold hug." : v >= 0 ? " Your pick lost. The judges were bribed with pulla." : ""}`,
          v === w ? "good" : "info",
        );
      if (v === w) s.stats.fun += 15;
    }
  }

  private tickSlalom(s: S, dt: number, commands: Command[]): void {
    const hs = this.state(s);
    if (hs.finish) {
      hs.finish.wait -= dt;
      if (this.newsIn(hs.finish.h.id, hs.finish.wait <= 0)) this.settleSlalom(s, hs.finish);
    }
    const run = hs.run;
    if (!run) return;
    const sl = this.P.slalom;
    const p = s.player;
    const h = this.active(s.time, "slalom");
    if (!h || h.id !== run.id) {
      hs.run = null;
      return this.toast(s, "Race over — the timing hut closed while you were still out there. Legend.", "bad");
    }
    const [sx, sz] = sl.start;
    const started = Math.hypot(p.x - sx, p.z - sz) > 6 || run.t > 0;
    if (!started) return;
    run.t += dt;
    if (p.mode !== "ski" && p.mode !== "crashed") run.still += dt;
    else run.still = 0;
    while (run.next < sl.gates.length) {
      const g = sl.gates[run.next];
      const d = Math.hypot(p.x - g.x, p.z - g.z);
      if (d < 5.5) {
        run.next++;
        continue;
      }
      const g2 = sl.gates[run.next + 1];
      if (g2 && Math.hypot(p.x - g2.x, p.z - g2.z) < 5.5) {
        run.missed++;
        run.next++;
        this.toast(s, "Missed a gate! +2 s. Follow the green pillar to the next one.", "bad");
        continue;
      }
      break;
    }
    const [fx, fz] = sl.finish;
    if (Math.hypot(p.x - fx, p.z - fz) < 14) {
      run.missed += sl.gates.length - run.next;
      const time = Math.round((run.t + run.missed * 2) * 100) / 100;
      hs.run = null;
      if (s.stats.intox > 40) {
        s.stats.fun += 8;
        return this.toast(s, `DISQUALIFIED (${time.toFixed(2)} s). The jury smelled your breath from the timing hut. "Is that… jaloviina?"`, "drunk");
      }
      reportScore("ski.slalom", time, run.missed ? `${run.missed} gate${run.missed > 1 ? "s" : ""} missed` : "clean run");
      const prev = hs.best && hs.best.id === h.id ? hs.best : null;
      if (!prev || time < prev.t) hs.best = { id: h.id, t: time, paid: prev?.paid ?? false, won: prev?.won };
      this.friends?.finish(h.id, hundredths(hs.best!.t));
      if (hs.finish) this.settleSlalom(s, hs.finish);
      hs.finish = { h, time, missed: run.missed, wait: NEWS_S };
      if (this.newsIn(h.id, false)) this.settleSlalom(s, hs.finish);
      return;
    }
    if (run.still > 12 || run.t > 240 || Math.hypot(p.x - fx, p.z - fz) > sl.path.total + 150) {
      hs.run = null;
      this.toast(s, "Did not finish. The course marshal shrugs and writes 'lost' on the clipboard.", "bad");
    }
    void commands;
  }

  /** Whether everything is known that friends did before me; `late` when nobody still racing can be before me. */
  private newsIn(contest: string, late: boolean): boolean {
    const f = this.friends;
    return !f || (!f.catchingUp && (late || !f.waiting(contest)));
  }

  recallBest(s: S): void {
    const { best, air, heat } = this.state(s);
    if (heat) this.friends?.recall(this.heatContest(heat.heat), hundredths(heat.time));
    if (best) this.friends?.recall(best.id, hundredths(best.t));
    if (air?.best) this.friends?.recall(air.id, Math.round(air.best * 10));
  }

  private settleSlalom(s: S, f: NonNullable<HappState["finish"]>): void {
    const hs = this.state(s);
    hs.finish = null;
    const { h, time, missed } = f;
    const best = hs.best;
    if (best?.id !== h.id) return;
    const field = slalomField(h, this.P.slalom.path.total);
    const place = 1 + field.filter((n) => n.t < time).length + (this.friends?.better(h.id, hundredths(time)) ?? 0);
    const of = 1 + field.length + (this.friends?.entrants(h.id) ?? 0);
    let msg = `⛷️ FINISH: ${time.toFixed(2)} s${missed ? ` (${missed} missed gate${missed > 1 ? "s" : ""})` : ""} — place ${place}/${of}.`;
    s.stats.fun += 12;
    this.attend(s, h);
    const first = !best.paid;
    const pay = podiumPay(best, SLALOM_PRIZES, place);
    if (pay > 0) {
      s.stats.money += pay;
      if (first) s.stats.fun += 20;
      msg += first ? ` Podium! €${pay} prize money.` : ` A better podium place: €${pay} more.`;
      this.achieve(s, "podium");
    } else if (place > 3) {
      const [leader] = this.fastest(h.id, field);
      msg += ` Leader: ${leader.name} ${leader.t.toFixed(2)} s.`;
    }
    const prize = place === 1 ? this.onSlalomWin?.(s) : null;
    if (prize) msg += ` ${prize}`;
    this.toast(s, msg, place <= 3 ? "good" : "info");
  }

  /** The villagers and the friends who finished, best first. */
  private fastest(contest: string, field: readonly { name: string; t: number }[]): { name: string; t: number }[] {
    const friends = this.friends?.results(contest).map((f) => ({ name: f.name, t: f.value / 100 })) ?? [];
    return [...field.map(({ name, t }) => ({ name, t })), ...friends].sort((a, b) => a.t - b.t);
  }

  bigairScores(h: Happening): { name: string; score: number }[] {
    const friends = this.friends?.results(h.id).map((f) => ({ name: f.name, score: f.value / 10 })) ?? [];
    return [...bigairField(h).map(({ name, score }) => ({ name, score })), ...friends];
  }

  giveUpLabel(s: S): string | null {
    const hs = this.state(s);
    if (hs.run) return "give up the run";
    if (hs.sled && !hs.sled.done) return "give up the heat";
    return null;
  }

  sledding(s: S): boolean {
    const r = this.state(s).sled;
    return !!r && !r.done;
  }

  giveUp(s: S): boolean {
    const hs = this.state(s);
    if (hs.run) {
      hs.run = null;
      this.toast(s, "You ski out of the course and hand back the bib. The marshal writes 'did not finish (sensible)' on the clipboard.", "info");
      return true;
    }
    if (hs.sled && !hs.sled.done) {
      hs.sled = null;
      this.toast(s, "You climb out of the sleigh. Your reindeer looks relieved and wanders off to eat lichen. Did not finish.", "info");
      return true;
    }
    return false;
  }

  slalomStatus(s: S): { next: number; total: number; t: number; missed: number; started: boolean } | null {
    const run = this.state(s).run;
    if (!run) return null;
    return { next: run.next, total: this.P.slalom.gates.length, t: run.t, missed: run.missed, started: run.t > 0 };
  }

  private slalomResults(s: S, h: Happening): void {
    const hs = this.state(s);
    const field = slalomField(h, this.P.slalom.path.total);
    const mine = hs.best && hs.best.id === h.id ? hs.best.t : null;
    const rows = [...this.fastest(h.id, field), ...(mine !== null ? [{ name: "YOU", t: mine }] : [])].sort((a, b) => a.t - b.t).slice(0, 4);
    if (mine !== null || near(s, h.x, h.z, 250))
      this.toast(s, `🏁 Slalom final standings: ${rows.map((r, i) => `${i + 1}. ${r.name} ${r.t.toFixed(2)}`).join(" · ")}`, "info");
  }

  kickerRel(x: number, z: number): [number, number] {
    const K = this.P.kicker;
    const rx = x - K.lip[0],
      rz = z - K.lip[1];
    return [rx * K.dir[0] + rz * K.dir[1], rx * -K.dir[1] + rz * K.dir[0]];
  }

  private tickAir(s: S, dt: number): void {
    const hs = this.state(s);
    const a = hs.air;
    if (!a) return;
    const h = this.active(s.time, "bigair");
    if (!h || h.id !== a.id) {
      hs.air = null;
      if (a.phase !== "result") this.toast(s, "The Big Air contest is over. The judges have gone to the bar to argue.", "info");
      return;
    }
    const p = s.player;
    const [d, lat] = this.kickerRel(p.x, p.z);
    if (a.phase === "ready") {
      a.t += dt;
      if (p.mode === "ski" && Math.abs(lat) < 3) {
        const gy = this.wy(p.x, p.z);
        if (d > -RAMP_L && d < 0 && (p.grounded || p.y < gy + RAMP_H + 0.6)) {
          p.y = gy + rampH(d);
          p.grounded = true;
          p.trick = null;
          p.airTime = 0;
        }
        if (a.prevD < 0 && a.prevD > -30 && d >= 0 && d < 12) {
          const v = Math.hypot(p.vx, p.vz);
          p.vy = Math.min(13, 2.8 + 0.62 * Math.max(v, 5));
          p.y = this.wy(p.x, p.z) + RAMP_H;
          p.grounded = false;
          p.airTime = 0;
          p.trick = null;
          a.phase = "air";
          a.airT = 0;
          a.flip = a.spin = 0;
          a.tries++;
          a.prevD = d;
          return;
        }
      }
      a.prevD = d;
      if (d > 14 && p.mode === "ski") {
        a.phase = "result";
        a.last = null;
        return this.toast(
          s,
          "You went AROUND the kicker. Judge Ludvig writes something long in Swedish. (E at the landing: tow back up, no jump used.)",
          "bad",
        );
      }
      if (a.t > 150) {
        a.phase = "result";
        a.last = null;
        this.toast(s, "The starter got bored and waved the next rider through. (E at the judges' table: try again.)", "info");
      }
      return;
    }
    if (a.phase === "air") {
      a.airT += dt;
      if (p.trick) {
        a.flip = p.trick.flip;
        a.spin = p.trick.spin;
      }
      if (!(p.grounded || p.mode === "crashed") || a.airT < 0.15) return;
      this.scoreJump(s, h, a);
    }
  }

  private scoreJump(s: S, h: Happening, a: AirRun): void {
    const st = s.stats;
    const landed = s.player.mode !== "crashed";
    const flips = Math.round(Math.abs(a.flip) / TAU),
      halfSpins = Math.round(Math.abs(a.spin) / Math.PI);
    const air = Math.round(a.airT * 10) / 10;
    const airPts = clamp(a.airT * 1.6, 0, 4.5);
    const rotPts = Math.min(6, flips * 2.6 + halfSpins * 0.9 + (flips && halfSpins ? 0.8 : 0));
    let raw = airPts + rotPts;
    if (!landed) raw *= 0.25;
    const judges = JUDGES.map((_, i) => {
      let b = (hash01(seedT(h), a.tries * 7 + i, 33) - 0.5) * 1.2;
      if (i === 1 && halfSpins) b += 0.5;
      if (i === 2) b -= 0.4; // Ludvig is never impressed
      if (i === 0 && st.intox > 40) b -= 0.5;
      return clamp(Math.round((raw + b) * 2) / 2, 0, 10);
    });
    const total = judges.reduce((q, j) => q + j, 0);
    const field = bigairField(h);
    a.best = Math.max(a.best, total);
    this.friends?.finish(h.id, Math.round(a.best * 10));
    const place = 1 + field.filter((f) => f.score > a.best).length + (this.friends?.better(h.id, Math.round(a.best * 10), true) ?? 0);
    const of = 1 + field.length + (this.friends?.entrants(h.id) ?? 0);
    const name = landed ? airName(flips, Math.sign(a.flip), halfSpins) : "Spectacular bail";
    if (landed) reportScore("ski.bigair", total, name);
    a.last = { air, flips, halfSpins, name, landed, judges, total, place };
    a.phase = "result";
    st.fun += 6 + total * 0.6;
    this.attend(s, h);
    let msg = `🎿 ${name}, ${air.toFixed(1)} s air. Judges: ${JUDGES.map((j, i) => `${j.split(" ")[0]} ${judges[i].toFixed(1)}`).join(" · ")} = ${total.toFixed(1)}/30. Best so far: ${a.best.toFixed(1)}, place ${place}/${of}.`;
    const first = !a.paid;
    const pay = podiumPay(a, AIR_PRIZES, place);
    if (pay > 0) {
      st.money += pay;
      if (first) st.fun += 20;
      msg += first ? ` Podium! €${pay}.` : ` A better podium place: €${pay} more.`;
      this.achieve(s, "air");
    }
    msg +=
      a.tries < AIR_TRIES
        ? ` (E near the landing: tow back up, ${AIR_TRIES - a.tries} jump${AIR_TRIES - a.tries > 1 ? "s" : ""} left)`
        : " That was your last jump.";
    this.toast(s, msg, landed ? "good" : "bad");
  }

  airStatus(s: S): AirRun | null {
    const a = this.state(s).air;
    return a && this.active(s.time, "bigair")?.id === a.id ? a : null;
  }

  private airResults(s: S, h: Happening): void {
    const hs = this.state(s);
    const mine = hs.air && hs.air.id === h.id && hs.air.best > 0 ? hs.air.best : null;
    const rows = [...this.bigairScores(h).map((f) => ({ name: f.name, t: f.score })), ...(mine !== null ? [{ name: "YOU", t: mine }] : [])]
      .sort((a, b) => b.t - a.t)
      .slice(0, 4);
    if (mine !== null || near(s, h.x, h.z, 250))
      this.toast(s, `🏁 Big Air final: ${rows.map((r, i) => `${i + 1}. ${r.name} ${r.t.toFixed(1)}`).join(" · ")}`, "info");
  }

  private wy(x: number, z: number): number {
    return this.heightAt ? this.heightAt(x, z) : 0;
  }
  heightAt: ((x: number, z: number) => number) | null = null;

  derbyGrid(slot = 0): [number, number] {
    const D = this.P.derby;
    const [back, l] = DERBY_GRID[slot];
    return [D.start[0] - D.dir[0] * back - D.dir[1] * l, D.start[1] - D.dir[1] * back + D.dir[0] * l];
  }
  derbyCp(k: number, out: number[] = [0, 0, 0, 0]): number[] {
    const L = this.P.derby.loop;
    return L.at((((k % DERBY_CPS) + 1) / DERBY_CPS) * L.total - (k % DERBY_CPS === DERBY_CPS - 1 ? 0.5 : 0), out);
  }
  offCourse(x: number, z: number): number {
    const pts = this.P.derby.loop.pts;
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1],
        [bx, bz] = pts[i];
      const dx = bx - ax,
        dz = bz - az,
        l2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
  }

  /** A heat signed up for before the derby closes is still run to its end. */
  inHeat(s: S, h: Happening): boolean {
    const r = s.happenings?.sled;
    return !!r && r.id === h.id;
  }

  stepSled(s: S, dt: number): void {
    const hs = this.state(s);
    if (hs.heat) this.settleHeat(s, hs.heat);
    const r = hs.sled;
    if (!r) return;
    const p = s.player;
    const D = this.P.derby;
    const h = this.around(s.time).find((q) => q.id === r.id);
    if (!h) {
      hs.sled = null;
      if (!r.done) this.toast(s, "The derby is over. The herders take the reindeer home. Yours looks relieved.", "info");
      return;
    }
    if ((p.mode !== "walk" && p.mode !== "ski") || s.interior || Math.hypot(p.x - r.x, p.z - r.z) > 12) {
      hs.sled = null;
      return this.toast(s, "You let go of the reins. Your reindeer trots off to eat someone's hat.", "bad");
    }
    const t = this.clock() - r.heat * DERBY_HEAT - DERBY_LINEUP;
    if (r.done) {
      r.doneT += dt;
      if (r.doneT > 8) {
        hs.sled = null;
        return;
      }
    }
    if (t < 0 && !r.done) {
      [r.x, r.z] = this.derbyGrid(r.slot);
      r.yaw = Math.atan2(-D.dir[0], -D.dir[1]);
      r.vx = r.vz = 0;
    } else {
      const inp = r.done ? { f: -1, r: 0 } : this.sledIn;
      if (!r.done) r.t = t;
      let target = inp.f > 0.1 ? 10 : inp.f < -0.1 ? 0.5 : 6;
      if (r.stop > 0) {
        r.stop -= dt;
        target = 0;
      } else if (inp.f > 0.1) {
        r.stam -= 13 * dt;
        if (r.stam <= 0) {
          r.stam = 0;
          r.stop = LICHEN_S;
          this.toast(s, "Your reindeer is out of puff and stops to eat lichen. Ease off the W!", "bad");
        }
      } else r.stam = Math.min(100, r.stam + 9 * dt);
      if (this.offCourse(r.x, r.z) > COURSE_LIMIT_M) target *= 0.45;
      const sp = Math.hypot(r.vx, r.vz);
      const ns = sp + (target - sp) * (1 - Math.exp(-(target > sp ? 0.8 : 1.6) * dt));
      r.yaw -= inp.r * 1.6 * dt * Math.min(1, 0.35 + sp / 6);
      const fx = -Math.sin(r.yaw),
        fz = -Math.cos(r.yaw);
      const k = 1 - Math.exp(-(D.lake ? 2.2 : 5) * dt);
      let ux = sp > 0.2 ? r.vx / sp : fx,
        uz = sp > 0.2 ? r.vz / sp : fz;
      ux += (fx - ux) * k;
      uz += (fz - uz) * k;
      const ul = Math.hypot(ux, uz) || 1;
      r.vx = (ux / ul) * ns;
      r.vz = (uz / ul) * ns;
      r.x += r.vx * dt;
      r.z += r.vz * dt;
      if (!r.done) {
        const total = DERBY_LAPS * DERBY_CPS;
        while (r.next < total) {
          const c = this.derbyCp(r.next);
          if (Math.hypot(r.x - c[0], r.z - c[1]) < 9) {
            r.next++;
            if (r.next % DERBY_CPS === 0 && r.next < total) this.toast(s, `🛷 Lap ${r.next / DERBY_CPS} done! One more. ${r.t.toFixed(1)} s`, "info");
            continue;
          }
          const c2 = r.next + 1 < total ? this.derbyCp(r.next + 1) : null;
          if (c2 && Math.hypot(r.x - c2[0], r.z - c2[1]) < 9) {
            r.next++;
            r.missed++;
            this.toast(s, "Missed a marker! +3 s. Follow the green pillar.", "bad");
            continue;
          }
          break;
        }
        if (r.next >= total) {
          r.done = true;
          const time = Math.round((r.t + r.missed * 3) * 100) / 100;
          r.t = time;
          this.friends?.finish(this.heatContest(r.heat), hundredths(time));
          hs.heat = { h, heat: r.heat, time, missed: r.missed };
          this.settleHeat(s, hs.heat);
        } else if (t > DERBY_HEAT - DERBY_LINEUP - 3) {
          hs.sled = null;
          return this.toast(s, "Did not finish. The race is over; your reindeer has unionised and refuses to continue.", "bad");
        }
      }
    }
    p.x = r.x;
    p.z = r.z;
    p.y = this.wy(r.x, r.z) + 0.5;
    p.yaw = r.yaw;
    p.vx = p.vy = p.vz = 0;
    p.speed = 0;
    p.grounded = true;
    p.mode = "walk";
    p.butt = false;
  }

  /** Everybody races by one clock: once it is past my time, whoever beat me has said so. */
  private settleHeat(s: S, f: NonNullable<HappState["heat"]>): void {
    const contest = this.heatContest(f.heat);
    if (!this.newsIn(contest, this.clock() - f.heat * DERBY_HEAT - DERBY_LINEUP >= f.time + NEWS_S)) return;
    const hs = this.state(s);
    hs.heat = null;
    const { h, time, missed } = f;
    const npcs = derbyHeat(f.heat, this.P.derby.loop.total).map((n) => ({ name: n.name, t: n.T }));
    const place = 1 + npcs.filter((n) => n.t < time).length + (this.friends?.better(contest, hundredths(time)) ?? 0);
    const of = 1 + npcs.length + (this.friends?.entrants(contest) ?? 0);
    if (hs.sled?.heat === f.heat) {
      hs.sled.place = place;
      hs.sled.of = of;
    }
    reportScore("town.derby", time, missed ? `${missed} marker${missed > 1 ? "s" : ""} missed` : place === 1 ? "heat winner" : `place ${place}`);
    s.stats.fun += 15 + Math.max(0, 4 - place) * 5;
    this.attend(s, h);
    let msg = `🏁 FINISH! ${time.toFixed(2)} s${missed ? ` (+${missed * 3} s missed markers)` : ""}: place ${place}/${of}.`;
    if (place === 1) {
      s.stats.money += 80;
      msg += " You WIN the heat: €80 and a reindeer-hide medal. Your reindeer expects a share.";
      this.achieve(s, "derby");
    } else {
      const [winner] = this.fastest(contest, npcs);
      msg += ` Winner: ${winner.name} ${winner.t.toFixed(2)} s.`;
    }
    this.toast(s, msg, place === 1 ? "good" : "info");
  }

  friendsAhead(heat: number): number {
    return this.friends?.ahead(this.heatContest(heat)) ?? 0;
  }
  friendsIn(heat: number): number {
    return this.friends?.entrants(this.heatContest(heat)) ?? 0;
  }

  /** Tells friends how far I am in the derby or the slalom. */
  shareRace(s: S): void {
    if (!this.friends) return;
    const { sled, run } = this.state(s);
    if (sled && !sled.done) {
      if (sled.next !== this.sharedGates) this.sharedAt = hundredths(sled.t);
      this.sharedGates = sled.next;
      this.friends.race(this.heatContest(sled.heat), sled.next, this.sharedAt);
    } else if (run) {
      if (run.next !== this.sharedGates) this.sharedAt = hundredths(run.t);
      this.sharedGates = run.next;
      this.friends.race(run.id, run.next, this.sharedAt);
    } else this.friends.race("", 0, 0);
  }
  private heatContest(heat: number): string {
    if (heat !== this.sharedHeat) {
      this.sharedHeat = heat;
      this.sharedContest = `derby:${heat}`;
    }
    return this.sharedContest;
  }
  private sharedHeat = -1;
  private sharedContest = "";
  private sharedGates = -1;
  private sharedAt = 0;

  /** Whether a contest a friend tells of can be going on now. */
  knownContest(now: number, contest: string): boolean {
    if (!contest.startsWith("derby:")) return this.around(now).some((h) => h.id === contest);
    return Math.abs(Number(contest.slice(6)) - Math.floor(this.clock() / DERBY_HEAT)) <= 1;
  }

  sledStatus(s: S): (SledRun & { wait: number; lap: number; laps: number; cps: number }) | null {
    const r = this.state(s).sled;
    if (!r) return null;
    const wait = r.heat * DERBY_HEAT + DERBY_LINEUP - this.clock();
    return { ...r, wait, lap: Math.min(DERBY_LAPS, Math.floor(r.next / DERBY_CPS) + 1), laps: DERBY_LAPS, cps: DERBY_CPS };
  }

  karaokeHere(s: S): Happening | null {
    const K = this.P.karaoke;
    if (!K || !s.interior || s.interior.id.split(":")[0] !== K.id) return null;
    return this.active(s.time, "karaoke");
  }

  karaokeResult(s: S, h: Happening, res: { score: number; acc: number; combo: number; song: string; quit: boolean; relaxed?: boolean }): void {
    const hs = this.state(s);
    const st = s.stats;
    const k = hs.kara && hs.kara.id === h.id ? hs.kara : (hs.kara = { id: h.id, best: 0, paid: false, sung: 0 });
    k.sung++;
    this.attend(s, h);
    if (res.quit) {
      st.fun += 2;
      return this.toast(s, "You flee the stage mid-song. The crowd politely applauds the empty microphone.", "bad");
    }
    k.best = Math.max(k.best, res.score);
    reportScore("town.karaoke", res.score, res.song, res.relaxed);
    const field = karaokeField(h);
    const place = field.filter((f) => f.score > k.best).length + 1;
    st.fun += 8 + res.score / 40;
    const crowd =
      res.acc > 0.85
        ? "The whole bar sings the chorus back at you. A ski instructor cries into his lonkero."
        : res.acc > 0.65
          ? "Solid! People are swaying. One guy lifts his lighter (it's a phone torch)."
          : res.acc > 0.4
            ? "Mixed reviews. The bartender turned the volume down 'by accident'."
            : "Brutal. A dog outside howls in sympathy. The crowd claps, mostly so it stops.";
    let msg = `🎤 "${res.song}": ${res.score} pts (${Math.round(res.acc * 100)}% on beat, best combo ${res.combo}). ${crowd} Leaderboard place ${place}/${field.length + 1}.`;
    if (place === 1 && !k.paid) {
      k.paid = true;
      st.money += 50;
      st.fun += 15;
      msg += " TOP OF THE BOARD: a €50 bar tab!";
      this.achieve(s, "karaoke");
    }
    this.toast(s, msg, res.acc > 0.5 ? "good" : "info");
  }

  private karaokeResults(s: S, h: Happening): void {
    const hs = this.state(s);
    const mine = hs.kara && hs.kara.id === h.id && hs.kara.best > 0 ? hs.kara.best : null;
    const rows = [...karaokeField(h).map((f) => ({ name: f.name, t: f.score })), ...(mine !== null ? [{ name: "YOU", t: mine }] : [])]
      .sort((a, b) => b.t - a.t)
      .slice(0, 4);
    if (mine !== null || this.karaokeHere(s) || (s.interior && this.P.karaoke && s.interior.id.split(":")[0] === this.P.karaoke.id))
      this.toast(s, `🎤 Karaoke night final: ${rows.map((r, i) => `${i + 1}. ${r.name} ${r.t}`).join(" · ")}`, "info");
  }

  action(s: S): { label: string; h: Happening } | null {
    if (!outdoors(s) || (s.player.mode !== "walk" && s.player.mode !== "ski")) return null;
    const now = s.time;
    const hs = this.state(s);
    for (const h of this.around(now)) {
      const pos = livePos(this.P, h, now, o4);
      const pre = h.kind === "reindeer" || h.kind === "slalom" ? 45 : 0;
      if (now < h.start - pre || now >= h.end) continue;
      const t = now - h.start;
      switch (h.kind) {
        case "reindeer":
          if (t < RACE_BETS && near(s, this.P.field.stand[0], this.P.field.stand[1], 10)) {
            const b = hs.bet && hs.bet.id === h.id ? hs.bet : null;
            const nxt = b ? (b.deer + 1) % REINDEER.length : 0;
            return { label: b ? `Switch bet to ${REINDEER[nxt]} (${REINDEER_ODDS[nxt]}:1)` : `Bet €20 on ${REINDEER[0]} (${REINDEER_ODDS[0]}:1)`, h };
          }
          break;
        case "slalom":
          if (t >= 0 && !hs.run && near(s, this.P.slalom.office[0], this.P.slalom.office[1], 12))
            return { label: "Register for the slalom (free snowmobile ride to the start)", h };
          break;
        case "bigair": {
          const K = this.P.kicker;
          const a = hs.air && hs.air.id === h.id ? hs.air : null;
          if (t >= 0 && !a && near(s, K.table[0], K.table[1], 12)) return { label: "Register for Big Air (free snowmobile tow to the start)", h };
          if (a && a.phase === "result" && a.tries < AIR_TRIES && (near(s, K.land[0], K.land[1], 250) || near(s, K.table[0], K.table[1], 30)))
            return { label: `Snowmobile tow back up: jump ${a.tries + 1}/${AIR_TRIES}`, h };
          break;
        }
        case "derby":
          if (t >= 0 && !hs.sled && near(s, this.P.derby.tent[0], this.P.derby.tent[1], 10)) return { label: "Sign up for the next reindeer heat", h };
          break;
        case "sculpture":
          if (now >= h.end - 60) {
            const i = this.nearestSculpture(s, 8);
            if (i >= 0 && !(hs.vote?.id === h.id && hs.vote.pick === i)) return { label: `Vote for "${SCULPTURES[i % SCULPTURES.length]}"`, h };
          }
          break;
        case "santa":
          if (near(s, pos[0], pos[1], 6) && !hs.done.includes(h.id + ":santa")) return { label: "Sit on Joulupukki's lap (you are an adult)", h };
          break;
        case "sauna":
          if (near(s, pos[0], pos[1], 9) && !hs.done.includes(h.id + ":sauna")) return { label: "Enter the sauna marathon", h };
          break;
        case "polttarit":
          if (near(s, pos[0], pos[1], 7) && (!hs.dares || hs.dares.id !== h.id || (hs.dares.cd <= 0 && hs.dares.n < 4)))
            return { label: "Take the polttarit dare", h };
          break;
        case "celeb": {
          // only at the celebrity this client draws (never at an empty bar while the crowd is still walking in)
          const c = this.starAt(h, o4b);
          if (c === STAR_AWAY) break;
          const q = c === STAR_FAR ? pos : o4b;
          if (near(s, q[0], q[1], 6) && !hs.done.includes(h.id + ":selfie")) return { label: `Selfie with ${celebOf(seedDay(h)).name}`, h };
          break;
        }
      }
    }
    return null;
  }

  nearestSculpture(s: SimState, r: number): number {
    let best = -1,
      bd = r;
    this.P.sculptures.forEach((q, i) => {
      const d = Math.hypot(s.player.x - q[0], s.player.z - q[1]);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  act(s: S, commands: Command[], rnd: () => number = Math.random): boolean {
    const a = this.action(s);
    if (!a) return false;
    const { h } = a;
    const hs = this.state(s);
    switch (h.kind) {
      case "reindeer":
        return this.actReindeer(s, h, hs);
      case "bigair":
        return this.actBigair(s, h, hs, commands);
      case "derby":
        return this.actDerby(s, h, hs, commands);
      case "slalom":
        return this.actSlalom(s, h, hs, commands);
      case "sculpture":
        return this.actSculpture(s, h, hs);
      case "santa":
        return this.actSanta(s, h, hs);
      case "sauna":
        return this.actSauna(s, h, hs, rnd);
      case "polttarit":
        return this.actPolttarit(s, h, hs);
      case "celeb":
        return this.actCeleb(s, h, hs);
    }
    return false;
  }

  private actReindeer(s: S, h: Happening, hs: HappState): boolean {
    const st = s.stats;
    const b = hs.bet && hs.bet.id === h.id ? hs.bet : null;
    if (b) {
      b.deer = (b.deer + 1) % REINDEER.length;
      this.toast(s, `Bet moved to ${REINDEER[b.deer]} (${REINDEER_ODDS[b.deer]}:1). The bookie (a herder named Aslak) sighs.`);
    } else {
      if (hs.bet) {
        st.money += hs.bet.amount;
        this.toast(s, `Aslak finds your old bet on ${REINDEER[hs.bet.deer]} in the wrong book and hands your €${hs.bet.amount} back.`);
        hs.bet = null;
      }
      if (st.money < 20) {
        this.toast(s, "You need €20 to bet. Aslak accepts no IOUs, and no reindeer.", "bad");
        return true;
      }
      st.money -= 20;
      hs.bet = { id: h.id, deer: 0, amount: 20 };
      this.toast(s, `€20 on ${REINDEER[0]} (${REINDEER_ODDS[0]}:1). Press E again to switch reindeer before the start.`, "good");
    }
    return true;
  }

  private actBigair(s: S, h: Happening, hs: HappState, commands: Command[]): boolean {
    const st = s.stats;
    if (!st.hasSkis) {
      this.toast(
        s,
        "Judge Kaarina looks at your boots: 'Skis. This is a SKI jump. The sauna marathon is that way.' (Rent skis first: phone → SkiBuddy, or a hut at the lift.)",
        "bad",
      );
      return true;
    }
    let a = hs.air && hs.air.id === h.id ? hs.air : null;
    if (!a) a = hs.air = { id: h.id, phase: "ready", tries: 0, t: 0, airT: 0, flip: 0, spin: 0, prevD: -99, best: 0, paid: false, last: null };
    a.phase = "ready";
    a.t = 0;
    a.prevD = -99;
    const K = this.P.kicker;
    const places = START_SIDE.map((side) => [K.start[0] - K.dir[1] * side, K.start[1] + K.dir[0] * side]);
    const [x, z] = places[this.startSlot(places)];
    commands.push({ type: "teleport", x, z, yaw: Math.atan2(-K.dir[0], -K.dir[1]) });
    if (s.player.mode !== "ski") commands.push({ type: "toggleSkis" });
    if (st.intox > 40) this.toast(s, "Judge Hansi sniffs. 'Liquid courage, ja? Very traditional. Go.'", "drunk");
    this.toast(
      s,
      `🎿 Jump ${a.tries + 1}/${AIR_TRIES}: you're at the top. Push off (W) and ride straight at the kicker under the green pillar. In the air: let go of W, then hold S = backflip, W = frontflip, A/D = spin. Land on your skis! Judges score air time + rotation.`,
      "good",
    );
    return true;
  }

  private actDerby(s: S, h: Happening, hs: HappState, commands: Command[]): boolean {
    const D = this.P.derby;
    const now = this.clock();
    let heat = Math.floor(now / DERBY_HEAT);
    if (now - heat * DERBY_HEAT > DERBY_LINEUP - 4) heat++;
    const slot = this.startSlot(
      DERBY_GRID.map((_, i) => this.derbyGrid(i)),
      true,
    );
    const [gx, gz] = this.derbyGrid(slot);
    hs.sled = {
      id: h.id,
      heat,
      x: gx,
      z: gz,
      yaw: Math.atan2(-D.dir[0], -D.dir[1]),
      vx: 0,
      vz: 0,
      stam: 100,
      stop: 0,
      next: 0,
      missed: 0,
      t: 0,
      done: false,
      doneT: 0,
      place: 0,
      slot,
    };
    s.player.x = gx;
    s.player.z = gz;
    if (s.player.mode === "ski") commands.push({ type: "toggleSkis" });
    const wait = Math.max(0, Math.round(heat * DERBY_HEAT + DERBY_LINEUP - now));
    this.toast(
      s,
      `🛷 A herder hands you the reins. Heat starts in ${wait} s. W = "Hyvä poro!" (faster, but it tires), S = brake, A/D = steer. ${DERBY_LAPS} laps through the green pillars; it's ice, so steer early!`,
      "good",
    );
    return true;
  }

  private actSlalom(s: S, h: Happening, hs: HappState, commands: Command[]): boolean {
    const st = s.stats;
    if (!st.hasSkis) {
      this.toast(s, "Race office: 'Skis? No? This is a SKI race.' (Rent skis first: phone → SkiBuddy, or a hut at the lift.)", "bad");
      return true;
    }
    if (st.intox > 40) this.toast(s, "Race official squints at you: 'Fine. But if you sing in the start gate, you're out.'", "drunk");
    const sp = this.P.slalom.path;
    const o = sp.at(3);
    const places = START_SIDE.map((side) => [o[0] - o[3] * side, o[1] + o[2] * side]);
    const [x, z] = places[this.startSlot(places)];
    commands.push({ type: "teleport", x, z, yaw: Math.atan2(-o[2], -o[3]) });
    if (s.player.mode !== "ski") commands.push({ type: "toggleSkis" });
    hs.run = { id: h.id, t: 0, next: 0, missed: 0, still: 0 };
    this.toast(
      s,
      `A snowmobile drops you at the start hut. Ski DOWNHILL through the ${this.P.slalom.gates.length} gates: follow the glowing green pillar and pass close to each flag. Missed gate = +2 s. The clock starts when you push off (W). Finish under the banner at the bottom!`,
      "good",
    );
    return true;
  }

  private actSculpture(s: S, h: Happening, hs: HappState): boolean {
    const st = s.stats;
    const i = this.nearestSculpture(s, 8);
    const first = hs.vote?.id !== h.id;
    hs.vote = { id: h.id, pick: i };
    this.toast(s, `You voted for "${SCULPTURES[i % SCULPTURES.length]}". Results at 17:00.`, "good");
    if (first) st.fun += 3;
    this.attend(s, h);
    return true;
  }

  private actSanta(s: S, h: Happening, hs: HappState): boolean {
    const st = s.stats;
    hs.done.push(h.id + ":santa");
    this.attend(s, h);
    const naughty = st.intox > 30 || (s.brawl?.heat ?? 0) > 10 || s.record.drinks > 12;
    if (naughty) {
      st.fun += 12;
      this.toast(s, `Joulupukki looks at you for a long time. "${s.record.drinks} drinks, hmm?" He hands you a lump of coal. The kids applaud.`, "drunk");
      this.achieve(s, "coal");
    } else {
      st.fun += 15;
      st.money += 5;
      this.toast(s, '"Ho ho hoo! Have you been nice?" You get woollen socks and a €5 gift card for… a sock shop.', "good");
    }
    return true;
  }

  private actSauna(s: S, h: Happening, hs: HappState, rnd: () => number): boolean {
    const st = s.stats;
    hs.done.push(h.id + ":sauna");
    this.attend(s, h);
    const mins = Math.round(8 + rnd() * 10 + st.intox * 0.08);
    const rivals = [14, 11, 9].map((m, i) => m + Math.floor(hash01(seedT(h), i) * 5));
    const place = rivals.filter((m) => m > mins).length + 1;
    st.fun += 15;
    let msg = `🧖 You lasted ${mins} min at 105 °C, then sprinted into the avanto. SCREAM. Place ${place}/4.`;
    if (place === 1) {
      st.money += 100;
      st.fun += 15;
      msg += " WINNER: €100 and a birch-whisk trophy!";
      this.achieve(s, "sauna");
    } else msg += ` The winner, an 80-year-old local called Veikko, lasted ${Math.max(...rivals)} min and is not even sweating.`;
    this.toast(s, msg, place === 1 ? "good" : "info");
    return true;
  }

  private actPolttarit(s: S, h: Happening, hs: HappState): boolean {
    const st = s.stats;
    if (!hs.dares || hs.dares.id !== h.id) hs.dares = { id: h.id, n: 0, cd: 0 };
    const d = DARES[hs.dares.n % DARES.length];
    hs.dares.n++;
    hs.dares.cd = 20;
    st.fun += d.fun;
    st.intox = clamp(st.intox + d.intox, 0, 100);
    if (d.intox) s.record.drinks++;
    this.attend(s, h);
    this.toast(s, `${d.text} … ${d.done}`, d.intox ? "drunk" : "good");
    if (hs.dares.n === 3) this.achieve(s, "groom");
    return true;
  }

  private actCeleb(s: S, h: Happening, hs: HappState): boolean {
    const st = s.stats;
    hs.done.push(h.id + ":selfie");
    st.fun += 25;
    this.attend(s, h);
    const c = celebOf(seedDay(h));
    this.toast(s, `📸 Selfie with ${c.name}! They signed your ski helmet. Your blurry thumb is in the photo, but it counts.`, "good");
    this.achieve(s, "selfie");
    return true;
  }
}

export { Path };
