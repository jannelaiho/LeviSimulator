/**
 * Sim side of happenings: announcements, start/end toasts, attendance rewards, joining in (P), slalom
 * timing, bets, votes, dares, achievements. Mutates SimState stats and pushes toasts into s.events.
 * Saved state lives in an optional `happenings` field on SimState (old saves simply lack it).
 */
import type { Command, SimState } from "../sim";
import { clamp } from "../sim/state";
import { hash01 } from "../npc/rng";
import type { Pt } from "../types";
import { Path, type Places } from "./places";
import {
  celebOf,
  dayPlan,
  mmToClock,
  raceOrder,
  REINDEER,
  REINDEER_ODDS,
  sculptureWinner,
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
};

const DARES = [
  { text: "DARE: down a shot of Salmiakki-kossu in one go!", done: "You did it. Your face did a thing. The group chants your name (wrong name, but still).", fun: 15, intox: 12 },
  { text: "DARE: sing the chorus of a Finnish schlager to a stranger!", done: "'Ei oo, ei oo, ei oo…' A stranger joins in. Then three more. Goosebumps.", fun: 14, intox: 0 },
  { text: "DARE: belly-flop into the snowbank!", done: "FWUMP. Perfect form. The groom gives you a 9.5. You find snow in places snow should not be.", fun: 20, intox: 0 },
  { text: "DARE: wear the groom's reindeer antlers into the next bar!", done: "The bouncer looks at the antlers. Then at you. 'Respect.' You're in.", fun: 16, intox: 4 },
] as const;

const near = (s: SimState, x: number, z: number, r: number) => Math.hypot(s.player.x - x, s.player.z - z) <= r;
const outdoors = (s: SimState) => !s.interior && s.player.mode !== "inside" && !s.blackout;
const dayOfTime = (t: number) => Math.floor(t / 1440) + 1;

const o4 = [0, 0, 0, 0];

/** Where moving happenings are at game time `now` (shared by sim + render, deterministic). */
export function routePos(route: Pt[], h: Happening, now: number, slot: number, out: number[] = [0, 0, 0, 0]): number[] {
  const n = route.length;
  const k = Math.max(0, now - h.start) / slot;
  const i = Math.floor(k), f = k - i;
  const off = Math.floor(hash01(h.start, 3) * n);
  const a = route[(i + off) % n], b = route[(i + 1 + off) % n];
  const w = clamp((f - 0.7) / 0.3, 0, 1); // stand 70 % of the slot, walk the rest
  out[0] = a[0] + (b[0] - a[0]) * w;
  out[1] = a[1] + (b[1] - a[1]) * w;
  const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
  out[2] = w > 0 && w < 1 ? dx / l : 0;
  out[3] = w > 0 && w < 1 ? dz / l : 0;
  return out;
}

/** Torch descent: lead skier distance along the path. */
export const torchS = (P: Places, h: Happening, now: number) => clamp((now - h.start) / ((h.end - h.start) * 0.75), 0, 1) * P.torch.path.total;

/** Reindeer race phases: bets until +20 min, race +20..+42, results after. */
export const RACE_BETS = 20, RACE_END = 42;

/** Live position of a happening (moving ones follow their route). */
export function livePos(P: Places, h: Happening, now: number, out: number[] = [0, 0, 0, 0]): number[] {
  switch (h.kind) {
    case "polttarit":
      return routePos(P.barRoute, h, now, 32, out);
    case "celeb":
      return routePos(P.barRoute, h, now, 14, out);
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
  private lastNow = -1;

  constructor(readonly P: Places) {}

  plan(day: number): Happening[] {
    let p = this.plans.get(day);
    if (!p) {
      p = day >= 1 ? dayPlan(day, this.P) : [];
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
      if (live && this.once(hs, h.id + ":s") && !jump) this.startToast(s, h);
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
          if (live && prog > 0.25 && close(40) && this.once(hs, h.id + ":hi")) {
            st.fun += 4;
            this.toast(s, "A tourist with three suitcases asks you where Santa lives. You point vaguely north. Everyone is happy.");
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
    // forget handled keys from more than 2 days ago
    if (hs.done.length > 200) {
      const d = dayOfTime(now);
      hs.done = hs.done.filter((k) => Number(k.split(":")[0]) >= d - 1);
    }
  }

  private startToast(s: S, h: Happening): void {
    switch (h.kind) {
      case "aurora":
        return this.toast(s, "🌌 REVONTULET! The northern lights are out — look north! Everyone in the street just stopped.", "good");
      case "celeb": {
        const c = celebOf(dayOfTime(h.start));
        return this.toast(s, `🤳 OMG is that ${c.name}, ${c.what}? Spotted near the bars, a crowd is forming. (P for a selfie)`, "good");
      }
      case "storm":
        return this.toast(s, "🌨️ WHITEOUT. Lifts are on hold until it blows over. Visibility: your own nose, on a good day.", "bad");
      case "bus":
        return this.toast(s, "🚌 The tour bus from Kittilä airport is rolling in. Suitcase wheels vs. snow: round one.");
      default:
        return this.toast(s, `${h.icon} Happening now: ${h.title} ${h.place}.`, "info");
    }
  }

  private endToast(s: S, h: Happening): void {
    switch (h.kind) {
      case "storm":
        return this.toast(s, "The storm has blown over. Lifts are running again. The world is very, very white.", "good");
      case "slalom":
        return this.slalomResults(s, h);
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
      let msg = `🦌 Reindeer race result: ${REINDEER[w]} wins! ${lines[Math.floor(hash01(h.start, 9) * 3)]}`;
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
        this.toast(s, `☃️ Snow sculpture winner: "${SCULPTURES[w % SCULPTURES.length]}"!${v === w ? " You voted for it! +fun, and the sculptor hugs you. Cold hug." : v >= 0 ? " Your pick lost. The judges were bribed with pulla." : ""}`, v === w ? "good" : "info");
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
    const rows = [...field.map((f) => ({ ...f, me: false })), ...(mine !== null ? [{ name: "YOU", t: mine, me: true }] : [])].sort((a, b) => a.t - b.t).slice(0, 4);
    if (mine !== null || near(s, h.x, h.z, 250)) this.toast(s, `🏁 Slalom final standings: ${rows.map((r, i) => `${i + 1}. ${r.name} ${r.t.toFixed(2)}`).join(" · ")}`, "info");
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
          if (t >= 0 && !hs.run && near(s, this.P.slalom.office[0], this.P.slalom.office[1], 12)) return { label: "Register for the slalom (free snowmobile ride to the start)", h };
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
          if (near(s, pos[0], pos[1], 7) && (!hs.dares || hs.dares.id !== h.id || (hs.dares.cd <= 0 && hs.dares.n < 4))) return { label: "Take the polttarit dare", h };
          break;
        case "celeb":
          if (near(s, pos[0], pos[1], 6) && !hs.done.includes(h.id + ":selfie")) return { label: `Selfie with ${celebOf(dayOfTime(h.start)).name}`, h };
          break;
      }
    }
    return null;
  }

  nearestSculpture(s: SimState, r: number): number {
    let best = -1, bd = r;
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
      case "slalom": {
        if (!st.hasSkis) {
          this.toast(s, "Race office: 'Skis? No? This is a SKI race.' (Rent skis first.)", "bad");
          return true;
        }
        if (st.intox > 40) this.toast(s, "Race official squints at you: 'Fine. But if you sing in the start gate, you're out.'", "drunk");
        const [x, z] = this.P.slalom.start;
        const sp = this.P.slalom.path;
        const o = sp.at(3);
        commands.push({ type: "teleport", x: o[0], z: o[1], yaw: Math.atan2(-o[2], -o[3]) }); // facing down the course
        if (s.player.mode !== "ski") commands.push({ type: "toggleSkis" });
        hs.run = { id: h.id, t: 0, next: 0, missed: 0, still: 0 };
        this.toast(s, `A snowmobile drops you at the start hut. Ski DOWNHILL through the ${this.P.slalom.gates.length} gates: follow the glowing green pillar and pass close to each flag. Missed gate = +2 s. The clock starts when you push off (W). Finish under the banner at the bottom!`, "good");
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
          this.toast(s, "\"Ho ho hoo! Have you been nice?\" You get woollen socks and a €5 gift card for… a sock shop.", "good");
        }
        return true;
      }
      case "sauna": {
        hs.done.push(h.id + ":sauna");
        this.attend(s, h);
        const mins = Math.round(8 + rnd() * 10 + st.intox * 0.08);
        const rivals = [14, 11, 9].map((m, i) => m + Math.floor(hash01(h.start, i) * 5));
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
        const c = celebOf(dayOfTime(h.start));
        this.toast(s, `📸 Selfie with ${c.name}! They signed your ski helmet. Your blurry thumb is in the photo, but it counts.`, "good");
        this.achieve(s, "selfie");
        return true;
      }
    }
    return false;
  }
}

export { Path };
