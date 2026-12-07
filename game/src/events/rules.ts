/**
 * Sim side of happenings: announcements, start/end toasts, attendance rewards, joining in (P), slalom
 * timing, bets, votes, dares, achievements. Mutates SimState stats and pushes toasts into s.events.
 * Saved state lives in an optional `happenings` field on SimState (old saves simply lack it).
 */
import type { Command, SimState } from "../sim";
import { clamp } from "../sim/state";
import { hash01 } from "../npc/rng";
import { reportScore } from "../scores/report"; // (scores) slalom / big air / derby / karaoke results
import { Path, type Places } from "./places";
import { barFirst, barMember, ENTOURAGE, STAG } from "./barWalk";
import {
  bigairField,
  karaokeField,
  celebOf,
  dayPlan,
  mmToClock,
  raceOrder,
  REINDEER,
  REINDEER_ODDS,
  sculptureWinner,
  seedDay, // (clock)
  seedT, // (clock)
  slalomField,
  type Happening,
  type HappeningKind,
} from "./schedule";

export interface HappState {
  v: 1;
  /** ids (and id:tag pairs) already handled: announced, started, ended, rewards claimed */
  done: string[];
  /** kinds attended (achievement) */
  kinds: string[];
  ach: string[];
  bet?: { id: string; deer: number; amount: number } | null;
  vote?: { id: string; pick: number } | null;
  /** slalom run in progress (t = seconds) */
  run?: { id: string; t: number; next: number; missed: number; still: number } | null;
  /** best slalom result per event */
  best?: { id: string; t: number; paid: boolean } | null;
  dares?: { id: string; n: number; cd: number } | null;
  /** big air: registered rider (phase ready = in-run, air = flying, result = waiting for another go) */
  air?: AirRun | null;
  /** reindeer sled derby: the sled you're driving (heat = wall-clock heat index, see DERBY_HEAT) */
  sled?: SledRun | null;
  /** karaoke night: your best score + whether the bar-tab prize was paid */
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
  /** lichen break (s) */
  stop: number;
  next: number;
  missed: number;
  t: number;
  done: boolean;
  doneT: number;
  place: number;
}

/** Big air: jumps per rider per contest. */
export const AIR_TRIES = 3;
/** Kicker ramp: length before the lip (m) and lip height (m). */
export const RAMP_L = 7,
  RAMP_H = 1.9;
export const rampH = (d: number) => (d <= -RAMP_L || d >= 0 ? 0 : RAMP_H * Math.pow((d + RAMP_L) / RAMP_L, 1.6));
export const JUDGES = ["Kaarina (FIN)", "Hansi (AUT)", "Ludvig (SWE)"] as const;
const TAU = Math.PI * 2;

/** Reindeer derby heats run on the wall clock so everyone online races the same heat. */
export const DERBY_HEAT = 100,
  DERBY_LINEUP = 12,
  DERBY_LAPS = 2,
  DERBY_CPS = 6;
export const DERBY_LANES = [-4, -1.4, 1.4, 4];
export const DERBY_NPCS = ["Aslak & Salama", "Pirjo & Pörrö", "Uula & Turbo-Tonttu", "Elle & Pertti", "Niilo & Lumipallo", "Sanna & Rudolfin Serkku"] as const;

/** The three NPC sleds of a heat: who, their finish time (s after the start) and a lichen stop. */
export function derbyHeat(heat: number, lapLen: number): { name: string; T: number; stopAt: number }[] {
  const out: { name: string; T: number; stopAt: number }[] = [];
  const off = Math.floor(hash01(heat, 91) * DERBY_NPCS.length);
  for (let i = 0; i < 3; i++) {
    const T = ((lapLen * DERBY_LAPS) / 8.6) * (0.92 + hash01(heat, 92 + i) * 0.38);
    out.push({ name: DERBY_NPCS[(off + i * 2) % DERBY_NPCS.length], T, stopAt: hash01(heat, 95 + i) < 0.3 ? 0.3 + hash01(heat, 98 + i) * 0.5 : -1 });
  }
  return out;
}
/** Distance along the race (0..laps*lap) an NPC sled has covered t s after the start. */
export function derbyNpcS(n: { T: number; stopAt: number }, t: number, total: number): number {
  if (t <= 0) return 0;
  const stop = n.stopAt > 0 ? 3 : 0; // stood eating lichen for 3 s
  const T = n.T;
  const run = (tt: number) => {
    const k = Math.min(1, tt / (T - stop));
    return (k < 0.08 ? (k * k) / 0.16 : k - 0.04) / 0.96; // short acceleration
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

const near = (s: SimState, x: number, z: number, r: number) => Math.hypot(s.player.x - x, s.player.z - z) <= r;
const outdoors = (s: SimState) => !s.interior && s.player.mode !== "inside" && !s.blackout;
const dayOfTime = (t: number) => Math.floor(t / 1440) + 1;

const o4 = [0, 0, 0, 0];
const o4b = [0, 0, 0, 0];

/** Torch descent: lead skier distance along the path. */
export const torchS = (P: Places, h: Happening, now: number) => clamp((now - h.start) / ((h.end - h.start) * 0.75), 0, 1) * P.torch.path.total;

/** Reindeer race phases: bets until +20 min, race +20..+42, results after. */
export const RACE_BETS = 20,
  RACE_END = 42;

/** Member i of the polttarit group (0 = the groom, who leads): [x, z, dirX, dirZ, ringX, ringZ], see barMember. */
export function polttaritAt(P: Places, h: Happening, now: number, i: number, out: number[]): number[] {
  return barMember(P.barWalk, STAG, barFirst(P.barWalk, hash01(seedT(h), 3)), Math.max(0, now - h.start), i, out);
}
/**
 * Member i of a celebrity sighting (0 = the celebrity, then the fans), as polttaritAt. Starts at the bar the
 * straight-line round started at. `lag`: minutes behind the shared clock (a client's crowd walking in from out of
 * sight, EventSystem.celeb); a lag at the start puts them on the road into the first bar.
 */
export function entourageAt(P: Places, h: Happening, now: number, i: number, out: number[], lag = 0): number[] {
  return barMember(P.barWalk, ENTOURAGE, barFirst(P.barWalk, hash01(seedT(h), 3)), Math.max(0, now - h.start) - lag, i, out);
}

/** Where this client draws a celebrity: STAR_FAR = not drawn, too far away to be; STAR_AWAY = near but not drawn
 * (yet); STAR_COMING = drawn, still walking in or catching up with the shared clock; STAR_HERE = drawn in place. */
export const STAR_FAR = -1,
  STAR_AWAY = 0,
  STAR_COMING = 1,
  STAR_HERE = 2;
const o6 = [0, 0, 0, 0, 0, 0];

/** Live position of a happening (moving ones follow their route). */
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
    case "torch":
      P.torch.path.at(torchS(P, h, now), out);
      return out;
    default:
      out[0] = h.x;
      out[1] = h.z;
      out[2] = out[3] = 0;
      return out;
  }
}

export class Rules {
  private plans = new Map<number, Happening[]>();
  clearPlans(): void {
    this.plans.clear();
  }
  private lastNow = -1;

  /** derby sled controls (set by EventSystem from the keyboard each frame): f = W/S, r = D/A */
  sledIn = { f: 0, r: 0 };
  /** wall clock in seconds (derby heats are synced on it, like the arena band's setlist) */
  clock: () => number = () => Date.now() / 1000;

  /**
   * Set by EventSystem: whether and where (out[0], out[1]) this client draws sighting h's celebrity (STAR_*). The
   * selfie is offered only at a drawn celebrity, and the sighting's toast waits until it is in place. Without a
   * renderer it is where the shared clock puts it.
   */
  starAt: (h: Happening, out: number[]) => number = () => STAR_FAR;

  constructor(readonly P: Places) {}

  /** livePos for this round's places (debug handle and tests: __levi.events.rules.at(h, t)). */
  at(h: Happening, now: number): number[] {
    return livePos(this.P, h, now, [0, 0, 0, 0]);
  }

  /**
   * (clock) Online: world day − trip day (set every frame by main.ts from WorldClock.dayShift; 0 offline). The plan
   * for trip day d is the shared world day d + shift, moved onto this character's clock, so everyone online gets
   * the same happenings, fields and winners.
   */
  shift = 0;
  setShift(n: number): void {
    if (n === this.shift) return;
    this.shift = n;
    this.plans.clear();
  }

  plan(day: number): Happening[] {
    let p = this.plans.get(day);
    if (!p) {
      // (fix3) the world day must exist, not the trip day: online, trip day 1's "yesterday" (0) is world day shift,
      // whose late happenings still run just after world midnight
      p = day + this.shift >= 1 ? dayPlan(day + this.shift, this.P) : [];
      if (this.shift) {
        // (clock) world day → this character's clock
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

  /** Happenings relevant around `now` (yesterday's late ones + today's). */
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
    this.toast(s, `🏆 Achievement: ${ACHIEVEMENTS[key] ?? key}`, "good");
  }

  private attend(s: S, h: Happening): void {
    const hs = this.state(s);
    if (!hs.kinds.includes(h.kind)) {
      hs.kinds.push(h.kind);
      if (hs.kinds.length === 1) this.achieve(s, "first");
      if (hs.kinds.length === 5) this.achieve(s, "five");
    }
  }

  /** True while lifts are stopped (whiteout). */
  liftHold(now: number): boolean {
    return !!this.active(now, "storm");
  }

  /** Call once per frame after the sim steps. dt = real seconds simulated this frame. */
  tick(s: S, dt: number, commands: Command[]): void {
    const now = s.time;
    const hs = this.state(s);
    const jump = this.lastNow >= 0 && Math.abs(now - this.lastNow) > 30; // sleep / blackout / dev skip
    this.lastNow = now;
    const st = s.stats;
    const out = outdoors(s);
    for (const h of this.around(now)) {
      // announcement
      if (h.announce >= 0 && now >= h.announce && now < h.start && this.once(hs, h.id + ":a"))
        this.toast(s, `📣 ${mmToClock(h.start)} ${h.title}${h.title.includes(h.place.replace(/^(at|on|in) /, "")) ? "" : " " + h.place} — ${h.blurb}`);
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
            this.toast(s, "You dive into the foam in ski boots. You are now 40 % foam, 60 % joy.", "good");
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
            // (busfix) once people are actually off the coach (it arrives a minute in)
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
    // forget handled keys from more than 2 days ago
    if (hs.done.length > 200) {
      const d = dayOfTime(now) + this.shift; // (clock) ids carry the (world) plan day
      hs.done = hs.done.filter((k) => Number(k.split(":")[0]) >= d - 1);
    }
  }

  /** A sighting's toast ("a crowd is forming") waits until this client shows the crowd in place, or cannot see it. */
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
        return; // (minhud) you see the bus
      default:
        return; // (minhud) no "Happening now" toasts: the light pillar in the world and the map (M) show what is on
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

  // ------------------------------------------------------------------ reindeer race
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
      if (bet) {
        if (bet.deer === w) {
          const win = bet.amount * REINDEER_ODDS[w];
          s.stats.money += win;
          s.stats.fun += 20;
          msg += ` Your bet pays €${win}!`;
          this.achieve(s, "deer");
        } else msg += ` Your €${bet.amount} on ${REINDEER[bet.deer]} is now reindeer feed.`;
        hs.bet = null;
      }
      if (bet || close) this.toast(s, msg, bet && bet.deer === w ? "good" : "info");
    }
  }

  // ------------------------------------------------------------------ sculptures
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

  // ------------------------------------------------------------------ slalom
  private tickSlalom(s: S, dt: number, commands: Command[]): void {
    const hs = this.state(s);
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
    // gates: pass within 5 m on the correct side of the turning pole
    while (run.next < sl.gates.length) {
      const g = sl.gates[run.next];
      const d = Math.hypot(p.x - g.x, p.z - g.z);
      if (d < 5.5) {
        run.next++;
        continue;
      }
      // skipped? (already nearer the next gate)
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
      reportScore("ski.slalom", time, run.missed ? `${run.missed} gate${run.missed > 1 ? "s" : ""} missed` : "clean run"); // (scores)
      const field = slalomField(h, sl.path.total);
      const place = field.filter((f) => f.t < time).length + 1;
      const prev = hs.best && hs.best.id === h.id ? hs.best : null;
      if (!prev || time < prev.t) hs.best = { id: h.id, t: time, paid: prev?.paid ?? false };
      const best = hs.best!;
      let msg = `⛷️ FINISH: ${time.toFixed(2)} s${run.missed ? ` (${run.missed} missed gate${run.missed > 1 ? "s" : ""})` : ""} — place ${place}/${field.length + 1}.`;
      s.stats.fun += 12;
      this.attend(s, h);
      if (place <= 3 && !best.paid) {
        const prize = [150, 80, 40][place - 1];
        best.paid = true;
        s.stats.money += prize;
        s.stats.fun += 20;
        msg += ` Podium! €${prize} prize money.`;
        this.achieve(s, "podium");
      } else if (place > 3) msg += ` Leader: ${field[0].name} ${field[0].t.toFixed(2)} s.`;
      return this.toast(s, msg, place <= 3 ? "good" : "info");
    }
    if (run.still > 12 || run.t > 240 || Math.hypot(p.x - fx, p.z - fz) > sl.path.total + 150) {
      hs.run = null;
      this.toast(s, "DNF. The course marshal shrugs and writes 'lost' on the clipboard.", "bad");
    }
    void commands;
  }

  /** (sweepfix) Hold E label while racing: give up the slalom run / the reindeer heat (null = nothing to give up). */
  giveUpLabel(s: S): string | null {
    const hs = this.state(s);
    if (hs.run) return "give up the run";
    if (hs.sled && !hs.sled.done) return "give up the heat";
    return null;
  }

  /** (sweepfix) Hold E while racing: DNF on purpose. */
  giveUp(s: S): boolean {
    const hs = this.state(s);
    if (hs.run) {
      hs.run = null;
      this.toast(s, "You ski out of the course and hand back the bib. The marshal writes 'DNF (sensible)' on the clipboard.", "info");
      return true;
    }
    if (hs.sled && !hs.sled.done) {
      hs.sled = null;
      this.toast(s, "You climb out of the sleigh. Your reindeer looks relieved and wanders off to eat lichen. DNF.", "info");
      return true;
    }
    return false;
  }

  /** Live slalom run for the HUD (null when not racing). */
  slalomStatus(s: S): { next: number; total: number; t: number; missed: number; started: boolean } | null {
    const run = this.state(s).run;
    if (!run) return null;
    return { next: run.next, total: this.P.slalom.gates.length, t: run.t, missed: run.missed, started: run.t > 0 };
  }

  private slalomResults(s: S, h: Happening): void {
    const hs = this.state(s);
    const field = slalomField(h, this.P.slalom.path.total);
    const mine = hs.best && hs.best.id === h.id ? hs.best.t : null;
    const rows = [...field.map((f) => ({ ...f, me: false })), ...(mine !== null ? [{ name: "YOU", t: mine, me: true }] : [])]
      .sort((a, b) => a.t - b.t)
      .slice(0, 4);
    if (mine !== null || near(s, h.x, h.z, 250))
      this.toast(s, `🏁 Slalom final standings: ${rows.map((r, i) => `${i + 1}. ${r.name} ${r.t.toFixed(2)}`).join(" · ")}`, "info");
  }

  // ------------------------------------------------------------------ big air
  /** Signed distance along the kicker direction (+ = past the lip) and lateral offset. */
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
          // riding up the kicker: keep the rider glued to the ramp (the sim only knows the terrain)
          p.y = gy + rampH(d);
          p.grounded = true;
          p.trick = null;
          p.airTime = 0;
        }
        if (a.prevD < 0 && a.prevD > -30 && d >= 0 && d < 12) {
          // LAUNCH: the lip throws you up; speed decides how big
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
      if (i === 1 && halfSpins) b += 0.5; // Hansi loves a spin
      if (i === 2) b -= 0.4; // Ludvig is never impressed
      if (i === 0 && st.intox > 40) b -= 0.5; // Kaarina saw you at the bar
      return clamp(Math.round((raw + b) * 2) / 2, 0, 10);
    });
    const total = judges.reduce((q, j) => q + j, 0);
    const field = bigairField(h);
    a.best = Math.max(a.best, total);
    const place = field.filter((f) => f.score > a.best).length + 1;
    const name = landed ? airName(flips, Math.sign(a.flip), halfSpins) : "Spectacular bail";
    if (landed) reportScore("ski.bigair", total, name); // (scores) a bail gets sympathy, not a place on the board
    a.last = { air, flips, halfSpins, name, landed, judges, total, place };
    a.phase = "result";
    st.fun += 6 + total * 0.6;
    this.attend(s, h);
    let msg = `🎿 ${name}, ${air.toFixed(1)} s air. Judges: ${JUDGES.map((j, i) => `${j.split(" ")[0]} ${judges[i].toFixed(1)}`).join(" · ")} = ${total.toFixed(1)}/30. Best so far: ${a.best.toFixed(1)}, place ${place}/${field.length + 1}.`;
    if (place <= 3 && !a.paid) {
      const prize = [200, 100, 50][place - 1];
      a.paid = true;
      st.money += prize;
      st.fun += 20;
      msg += ` Podium! €${prize}.`;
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
    const rows = [...bigairField(h).map((f) => ({ name: f.name, t: f.score })), ...(mine !== null ? [{ name: "YOU", t: mine }] : [])]
      .sort((a, b) => b.t - a.t)
      .slice(0, 4);
    if (mine !== null || near(s, h.x, h.z, 250))
      this.toast(s, `🏁 Big Air final: ${rows.map((r, i) => `${i + 1}. ${r.name} ${r.t.toFixed(1)}`).join(" · ")}`, "info");
  }

  private wy(x: number, z: number): number {
    return this.heightAt ? this.heightAt(x, z) : 0;
  }
  /** terrain height (set by EventSystem; rules stay three.js-free) */
  heightAt: ((x: number, z: number) => number) | null = null;

  // ------------------------------------------------------------------ reindeer sled derby
  derbyGrid(lane: number): [number, number] {
    const D = this.P.derby;
    const l = DERBY_LANES[lane] ?? 0;
    return [D.start[0] - D.dir[0] * 4 - D.dir[1] * l, D.start[1] - D.dir[1] * 4 + D.dir[0] * l];
  }
  /** Checkpoint k (0 .. laps*cps-1): the last one of every lap is the start/finish line. */
  derbyCp(k: number, out: number[] = [0, 0, 0, 0]): number[] {
    const L = this.P.derby.loop;
    return L.at((((k % DERBY_CPS) + 1) / DERBY_CPS) * L.total - (k % DERBY_CPS === DERBY_CPS - 1 ? 0.5 : 0), out);
  }
  private offCourse(x: number, z: number): number {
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

  /**
   * The derby sled and the player pinned to it, once per fixed sim step right after step(): the rendered player is
   * interpolated between consecutive steps, so the pin must land on every step, not once a frame.
   */
  stepSled(s: S, dt: number): void {
    const hs = this.state(s);
    const r = hs.sled;
    if (!r) return;
    const p = s.player;
    const D = this.P.derby;
    const h = this.active(s.time, "derby");
    if (!h || h.id !== r.id) {
      hs.sled = null;
      if (!r.done) this.toast(s, "The derby is over. The herders take the reindeer home. Yours looks relieved.", "info");
      return;
    }
    if ((p.mode !== "walk" && p.mode !== "ski") || s.interior || Math.hypot(p.x - r.x, p.z - r.z) > 12) {
      hs.sled = null;
      return this.toast(s, "You let go of the reins. Your reindeer trots off to eat someone's hat.", "bad");
    }
    const lap = D.loop.total;
    const t = this.clock() - r.heat * DERBY_HEAT - DERBY_LINEUP;
    if (r.done) {
      r.doneT += dt;
      if (r.doneT > 8) {
        hs.sled = null;
        return;
      }
    }
    if (t < 0 && !r.done) {
      [r.x, r.z] = this.derbyGrid(0);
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
          r.stop = 2.5;
          this.toast(s, "Your reindeer is out of puff and stops to eat lichen. Ease off the W!", "bad");
        }
      } else r.stam = Math.min(100, r.stam + 9 * dt);
      if (this.offCourse(r.x, r.z) > 8) target *= 0.45; // deep snow off the track
      const sp = Math.hypot(r.vx, r.vz);
      const ns = sp + (target - sp) * (1 - Math.exp(-(target > sp ? 0.8 : 1.6) * dt));
      r.yaw -= inp.r * 1.6 * dt * Math.min(1, 0.35 + sp / 6);
      const fx = -Math.sin(r.yaw),
        fz = -Math.cos(r.yaw);
      // ice: the sled slides, its velocity only slowly follows where the reindeer points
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
          const npcs = derbyHeat(r.heat, lap);
          r.place = npcs.filter((n) => n.T < time).length + 1;
          r.t = time;
          reportScore(
            "town.derby",
            time,
            r.missed ? `${r.missed} marker${r.missed > 1 ? "s" : ""} missed` : r.place === 1 ? "heat winner" : `place ${r.place}`,
          ); // (scores)
          s.stats.fun += 15 + (4 - r.place) * 5;
          this.attend(s, h);
          let msg = `🏁 FINISH! ${time.toFixed(2)} s${r.missed ? ` (+${r.missed * 3} s missed markers)` : ""}: place ${r.place}/4.`;
          if (r.place === 1) {
            s.stats.money += 80;
            msg += " You WIN the heat: €80 and a reindeer-hide medal. Your reindeer expects a share.";
            this.achieve(s, "derby");
          } else msg += ` Winner: ${npcs.sort((a, b) => a.T - b.T)[0].name} ${npcs[0].T.toFixed(2)} s.`;
          this.toast(s, msg, r.place === 1 ? "good" : "info");
        } else if (t > DERBY_HEAT - DERBY_LINEUP - 3) {
          hs.sled = null;
          return this.toast(s, "DNF. The heat is over; your reindeer has unionised and refuses to continue.", "bad");
        }
      }
    }
    p.x = r.x;
    p.z = r.z;
    p.y = this.wy(r.x, r.z) + 0.5; // standing in the sleigh
    p.yaw = r.yaw;
    p.vx = p.vy = p.vz = 0;
    p.speed = 0;
    p.grounded = true;
  }

  sledStatus(s: S): (SledRun & { wait: number; lap: number; laps: number; cps: number }) | null {
    const r = this.state(s).sled;
    if (!r) return null;
    const wait = r.heat * DERBY_HEAT + DERBY_LINEUP - this.clock();
    return { ...r, wait, lap: Math.min(DERBY_LAPS, Math.floor(r.next / DERBY_CPS) + 1), laps: DERBY_LAPS, cps: DERBY_CPS };
  }

  // ------------------------------------------------------------------ karaoke
  /** Inside the karaoke bar during karaoke night? */
  karaokeHere(s: S): Happening | null {
    const K = this.P.karaoke;
    if (!K || !s.interior || s.interior.id.split(":")[0] !== K.id) return null;
    return this.active(s.time, "karaoke");
  }

  /** Result of a song (applied from EventSystem.tick). */
  karaokeResult(s: S, h: Happening, res: { score: number; acc: number; combo: number; song: string; quit: boolean }): void {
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
    reportScore("town.karaoke", res.score, res.song); // (scores)
    const field = karaokeField(h);
    const place = field.filter((f) => f.score > k.best).length + 1;
    st.fun += 8 + res.score / 40;
    const crowd =
      res.acc > 0.85
        ? "The whole bar sings the chorus back at you. A ski instructor cries into his lonkero."
        : res.acc > 0.65
          ? "Solid! People are swaying. One guy lifts his lighter (it's a phone torch, it's 2026)."
          : res.acc > 0.4
            ? "Mixed reviews. The bartender turned the volume down 'by accident'."
            : "Brutal. A dog outside howls in sympathy. The crowd claps, mostly so it stops.";
    let msg = `🎤 "${res.song}": ${res.score} pts (${Math.round(res.acc * 100)} % on beat, best combo ${res.combo}). ${crowd} Leaderboard place ${place}/${field.length + 1}.`;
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

  // ------------------------------------------------------------------ P: join in
  /** What P would do here (null = nothing). */
  action(s: S): { label: string; h: Happening } | null {
    if (!outdoors(s) || (s.player.mode !== "walk" && s.player.mode !== "ski")) return null;
    const now = s.time;
    const hs = this.state(s);
    for (const h of this.around(now)) {
      const pos = livePos(this.P, h, now, o4);
      const pre = h.kind === "reindeer" || h.kind === "slalom" ? 45 : 0; // bets/registration open with the announcement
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
          if (t >= 0 && !a && near(s, K.table[0], K.table[1], 12)) return { label: "Register for Big Air (free snowmobile tow to the in-run)", h };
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
            if (i >= 0) return { label: `Vote for "${SCULPTURES[i % SCULPTURES.length]}"`, h };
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

  /** P pressed: do the action. Returns true if something happened. */
  act(s: S, commands: Command[], rnd: () => number = Math.random): boolean {
    const a = this.action(s);
    if (!a) return false;
    const { h } = a;
    const hs = this.state(s);
    const st = s.stats;
    switch (h.kind) {
      case "reindeer": {
        const b = hs.bet && hs.bet.id === h.id ? hs.bet : null;
        if (b) {
          b.deer = (b.deer + 1) % REINDEER.length;
          this.toast(s, `Bet moved to ${REINDEER[b.deer]} (${REINDEER_ODDS[b.deer]}:1). The bookie (a herder named Aslak) sighs.`);
        } else {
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
      case "bigair": {
        if (!st.hasSkis) {
          this.toast(
            s,
            "Judge Kaarina looks at your boots: 'Skis. This is a SKI jump. The sauna marathon is that way.' (Rent skis first: phone → SkiBuddy, or a hut at the lift.)",
            "bad",
          ); // (skis)
          return true;
        }
        let a = hs.air && hs.air.id === h.id ? hs.air : null;
        if (!a) a = hs.air = { id: h.id, phase: "ready", tries: 0, t: 0, airT: 0, flip: 0, spin: 0, prevD: -99, best: 0, paid: false, last: null };
        a.phase = "ready";
        a.t = 0;
        a.prevD = -99;
        const K = this.P.kicker;
        commands.push({ type: "teleport", x: K.start[0], z: K.start[1], yaw: Math.atan2(-K.dir[0], -K.dir[1]) }); // facing the kicker
        if (s.player.mode !== "ski") commands.push({ type: "toggleSkis" });
        if (st.intox > 40) this.toast(s, "Judge Hansi sniffs. 'Liquid courage, ja? Very traditional. Go.'", "drunk");
        this.toast(
          s,
          `🎿 Jump ${a.tries + 1}/${AIR_TRIES}: you're on the in-run. Push off (W) and ride straight at the kicker under the green pillar. In the air: let go of W, then hold S = backflip, W = frontflip, A/D = spin. Land on your skis! Judges score air time + rotation.`,
          "good",
        );
        return true;
      }
      case "derby": {
        const D = this.P.derby;
        const now = this.clock();
        let heat = Math.floor(now / DERBY_HEAT);
        if (now - heat * DERBY_HEAT > DERBY_LINEUP - 4) heat++;
        const [gx, gz] = this.derbyGrid(0);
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
        };
        if (s.player.mode === "ski") commands.push({ type: "toggleSkis" });
        const wait = Math.max(0, Math.round(heat * DERBY_HEAT + DERBY_LINEUP - now));
        this.toast(
          s,
          `🛷 A herder hands you the reins. Heat starts in ${wait} s. W = "Hyvä poro!" (faster, but it tires), S = brake, A/D = steer. ${DERBY_LAPS} laps through the green pillars; it's ice, so steer early!`,
          "good",
        );
        return true;
      }
      case "slalom": {
        if (!st.hasSkis) {
          this.toast(s, "Race office: 'Skis? No? This is a SKI race.' (Rent skis first: phone → SkiBuddy, or a hut at the lift.)", "bad"); // (skis)
          return true;
        }
        if (st.intox > 40) this.toast(s, "Race official squints at you: 'Fine. But if you sing in the start gate, you're out.'", "drunk");
        const [x, z] = this.P.slalom.start;
        const sp = this.P.slalom.path;
        const o = sp.at(3);
        commands.push({ type: "teleport", x: o[0], z: o[1], yaw: Math.atan2(-o[2], -o[3]) }); // facing down the course
        if (s.player.mode !== "ski") commands.push({ type: "toggleSkis" });
        hs.run = { id: h.id, t: 0, next: 0, missed: 0, still: 0 };
        this.toast(
          s,
          `A snowmobile drops you at the start hut. Ski DOWNHILL through the ${this.P.slalom.gates.length} gates: follow the glowing green pillar and pass close to each flag. Missed gate = +2 s. The clock starts when you push off (W). Finish under the banner at the bottom!`,
          "good",
        );
        void x;
        void z;
        return true;
      }
      case "sculpture": {
        const i = this.nearestSculpture(s, 8);
        hs.vote = { id: h.id, pick: i };
        this.toast(s, `You voted for "${SCULPTURES[i % SCULPTURES.length]}". Results at 17:00.`, "good");
        st.fun += 3;
        this.attend(s, h);
        return true;
      }
      case "santa": {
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
      case "sauna": {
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
      case "polttarit": {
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
      case "celeb": {
        hs.done.push(h.id + ":selfie");
        st.fun += 25;
        this.attend(s, h);
        const c = celebOf(seedDay(h));
        this.toast(s, `📸 Selfie with ${c.name}! They signed your ski helmet. Your blurry thumb is in the photo, but it counts.`, "good");
        this.achieve(s, "selfie");
        return true;
      }
    }
    return false;
  }
}

export { Path };
