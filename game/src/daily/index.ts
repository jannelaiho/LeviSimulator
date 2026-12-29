import { pageMemory } from "../profiles/keptJson";
import { inAirport } from "../airport/model";
import { phoneRoute } from "../ui/hints";
import type { Command, SimState, Toast } from "../sim/types";
import type { World } from "../types";
import type { Net } from "../net";
import { HeardLimit } from "../net/heard";
import type { PhoneScoresApp } from "../scores/app";
import { onScore, reportScore } from "../scores/report";
import { QUESTS } from "../quests/defs";
import { weather } from "../render/weather";
import { audio } from "../audio";
import { FOREST_LIFE } from "../npc/forestLife";
import { AchEngine, type Env } from "../achievements/engine";
import { dayOf, fmtLeft, msToReset } from "./clock";
import { DailyGen } from "./gen";
import { DailyBook, cleanData, type DailyData, type DailyEvent, type DailyOwed, type DayRec } from "./book";
import { joinDay, without } from "./join";
import { DAILY_KEYS, TPL_BY_ID, type Flags } from "./templates";
import { DailyUi } from "./ui";
import { streakResult, type Credit, type StreakStore, type StreakView } from "./streak";
import { applyCrimeCommand } from "../sim/crime";
import { newYearGreetingFirst } from "../season/newYearNow";
import { onFeedStat } from "../player/frostafeed";
import { metresRidden, THROWN } from "../player/rideLines";
import { cashDue, cashFor, cashLine, cleanCash, DAILY_CASH_MAX, DAILY_CASH_STEP, type CashRec } from "./cash";

const KEY = "levisim.daily.v1";
const POLL = 0.25;
const QID = "daily";
const CASH_KEY = "levisim.dailycash.v1";
const CASH_CALM = 3; // seconds of calm play (walking / skiing outdoors) before the allowance pays

export const BUILD_FLAGS: Flags = {
  tours: true,
  scores: true,
  xc: true,
  forest: FOREST_LIFE,
  ride: true,
  snowball: true,
  sled: false,
};

export interface DailyOptions {
  world: World;
  net: Net;
  commands: Command[];
  hud: { toast(t: Toast): void };
  getState: () => SimState;
  char: () => { id: string; name: string } | null;
  streaks: StreakStore;
  chosen: () => string;
  runs: () => boolean;
  ran: (char: string, day: number) => boolean;
  save: () => void;
  /** Whether that character's last save reached the disk. */
  kept: (char: string) => boolean;
  cardDue: () => boolean;
  /** On the way in: a message now would go by unseen behind the ride's film. */
  away: (s: SimState) => boolean;
  achv: { setToday(f: (() => string) | null, bind?: (root: HTMLElement) => void): void };
  tile?: PhoneScoresApp | null;
}

function mayEarn(): boolean {
  const q = location.search;
  const dev = !!(import.meta as { env?: { DEV?: boolean } }).env?.DEV;
  if (!dev && !/[?&]debug\b/.test(q)) return true;
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  return local && /[?&](dailytest|achvtest)\b/.test(q);
}

function readCash(): CashRec {
  try {
    return cleanCash(JSON.parse(localStorage.getItem(CASH_KEY) ?? "null"));
  } catch {
    return cleanCash(null);
  }
}

function readData(): DailyData | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return raw && typeof raw === "object" ? cleanData(raw) : null;
  } catch {
    return null;
  }
}

interface Kept extends Credit {
  milestone: DailyOwed | null;
}

export class Daily {
  readonly live = mayEarn();
  readonly data: DailyData;
  readonly book: DailyBook;
  readonly streaks: StreakStore;
  readonly gen = new DailyGen(BUILD_FLAGS);
  private engine: AchEngine;
  private env: Env;
  private ui: DailyUi;
  private t = 0;
  private saveT = 0;
  private payT = 0;
  private dirty = false;
  private st: SimState | null = null;
  offset = 0;
  private roomSeen = new Set<string>();
  private readonly roomLines = new HeardLimit(2, 60);
  readonly cash: CashRec;
  private calmT = 0;
  /** Paid in the running game only: still owed on disk until that character's save is written. */
  private unsaved: { id: string; owed: DailyOwed[] } | null = null;
  /** What is owed on disk, as this tab last read or wrote it. */
  private onDisk: DailyOwed[];
  /** Rewards another tab owes its own character: kept on disk, never paid here. */
  private others: DailyOwed[] = [];
  private cashDirty = false;
  private refused = false;
  readonly log: string[] = [];

  constructor(private o: DailyOptions) {
    this.data = readData() ?? cleanData(null);
    this.takeIn();
    this.onDisk = [...this.data.owed];
    this.streaks = o.streaks;
    this.cash = readCash();
    this.book = new DailyBook(this.data, this.gen);
    this.engine = new AchEngine(this.data.ach, { lifts: 0, venues: 0 }, { keys: DAILY_KEYS, stamp: "daily" });
    this.env = this.makeEnv();
    addEventListener("pagehide", () => this.flush(true));
    pageMemory.writers.add(() => this.flush(true));
    document.addEventListener("visibilitychange", () => document.hidden && this.flush(true));
    onScore((r) => this.live && this.engine.report(r.board, r.value));
    onFeedStat((e) => this.live && this.playingNow() && this.engine.feedStat(e));
    const push = o.commands.push.bind(o.commands);
    o.commands.push = (...cs: Command[]) => {
      if (this.live && this.playingNow()) for (const c of cs) this.engine.command(c, o.getState());
      return push(...cs);
    };
    const toast = o.hud.toast.bind(o.hud);
    o.hud.toast = (t: Toast) => {
      if (this.live && t && typeof t.text === "string") this.onToast(t.text);
      toast(t);
    };
    o.net.listenQuest(QID, (id, nick, op, data) => {
      if (op !== "mark" || id === o.net.selfId) return;
      const streak = Math.max(1, Math.min(9999, Math.floor(Number(data[0]) || 1)));
      const day = Number(data[1]);
      if (!(Math.abs(day - dayOf(this.now())) <= 1) || this.roomSeen.has(`${nick}:${day}`) || !this.roomLines.ok(id)) return;
      this.roomSeen.add(`${nick}:${day}`);
      o.net.chat.line("sys", `${nick.slice(0, 16)} cleared today's three challenges${streak > 1 ? ` (streak: ${streak} days)` : ""}.`);
    });
    this.ui = new DailyUi({
      book: this.book,
      today: () => this.current(),
      streak: () => this.streak(),
      runs: o.runs,
      left: () => msToReset(this.now()),
      online: () => o.net.client.isOnline,
      live: this.live,
      cash: () => this.cashText(),
    });
    o.achv.setToday(
      () => this.ui.html(),
      (root) => this.ui.bind(root),
    );
    if (o.tile) {
      const tile = o.tile;
      Object.defineProperty(tile, "sub", { configurable: true, get: () => this.tileSub() });
    }
    if (/[?&](debug|dailytest)\b/.test(location.search)) Object.assign(window, { __leviDaily: this });
  }

  now(): number {
    const { remotes } = this.o.net;
    // the server's clock runs on for a while after a drop, so a changed device clock opens no new day before the reconnect
    return (remotes.clockKnown() ? remotes.serverNow() : remotes.serverDate()) + this.offset;
  }

  private current(): DayRec | null {
    const c = this.data.cur;
    return c && c.day >= dayOf(this.now()) ? c : null;
  }

  /** Until the server answers, a new day may be only the device's own clock running ahead. */
  private askingServer(): boolean {
    const { client, remotes } = this.o.net;
    return client.status === "connecting" && !remotes.clockKnown();
  }

  streak(): StreakView {
    return this.streaks.view(this.o.chosen(), dayOf(this.now()));
  }

  streakResult(): string {
    return streakResult(this.streak());
  }

  ranToday(): void {
    if (!this.live) return;
    const kept = this.credit();
    if (!kept) return;
    this.done([], kept);
    if (this.st && this.playingNow()) this.pay(this.st);
  }

  private credit(): Kept | null {
    const id = this.o.char()?.id;
    if (!id) return null;
    const today = dayOf(this.now());
    const cur = this.data.cur;
    let kept: Kept | null = null;
    for (const c of this.streaks.credit(id, today, !!cur?.all && cur.day === today, this.o.ran)) {
      this.log.push(`streak:${c.n}`);
      reportScore("daily.streak", c.n);
      kept = { ...c, milestone: this.book.milestone(c.n) };
    }
    return kept;
  }

  private tileSub(): string {
    const c = this.data.cur;
    if (!c || c.day !== dayOf(this.now())) return "today's three";
    const n = c.done.filter(Boolean).length;
    return n >= c.picks.length ? "today ✓" : `today ${n}/${c.picks.length}`;
  }

  private playingNow(): boolean {
    return !!this.o.char() && this.st === this.o.getState();
  }

  private makeEnv(): Env {
    const f = this.o.world.features;
    const pistes = new Map<string, boolean>();
    for (const p of f.pistes) if (p.type === "downhill") pistes.set(p.id, p.difficulty === "advanced" || p.difficulty === "expert");
    const summit = f.spawns.find((s) => s.id === "summit");
    return {
      t: { lifts: 0, venues: 0 },
      pistes,
      venues: new Set(f.venues.map((v) => v.id)),
      summit: summit ? { x: summit.x, z: summit.z } : null,
      coop: new Set(QUESTS.filter((q) => q.coop).map((q) => q.id)),
      aurora: 0,
      remotes: 0,
    };
  }

  private onToast(text: string): void {
    if (!this.playingNow()) return;
    const metres = metresRidden(text);
    if (metres !== null) this.engine.max("deer_m", metres);
    if (THROWN.includes(text)) this.engine.add("deer_thrown", 1);
  }

  update(dt: number, state: SimState, playing: boolean): void {
    const ch = playing ? this.o.char() : null;
    if (!ch) {
      if (this.st) {
        this.left();
        this.flush(true);
      }
      this.st = null;
      return;
    }
    if ((this.t += dt) < POLL) return this.tick(dt);
    const step = this.t;
    this.t = 0;
    const day = dayOf(this.now());
    // with a later day begun, the device's clock may be the one that is behind
    if ((day !== this.data.cur?.day || this.data.later.length) && this.askingServer()) return this.tick(dt);
    // another tab may have begun this day already, or have left it by a clock ahead of this one
    const open = this.data.cur?.day ?? -1;
    if (day > open || (day < open && this.data.earlier.some((p) => p.cur!.day <= day))) this.join();
    if (this.book.roll(day)) {
      this.dirty = true;
      this.log.push(`day:${this.data.cur!.day}`);
      this.ui.refresh();
    }
    const cur = this.data.cur;
    const greeting = newYearGreetingFirst();
    if (cur && !cur.told && !greeting && !inAirport(state)) {
      cur.told = true;
      this.dirty = true;
      if (!this.o.cardDue()) this.o.hud.toast({ text: `Today's three challenges are up. ${phoneRoute("Achievements")}.`, kind: "info", after: true });
    }
    const fresh = state !== this.st;
    this.st = state;
    this.allowance(state, step, fresh, greeting);
    const quiet = !this.live || (fresh && !(state as { daily?: unknown }).daily);
    const env = this.env;
    env.aurora = weather.aurora;
    env.remotes = this.o.net.client.isOnline ? this.o.net.remotes.map.size : 0;
    this.engine.observe(state, step, env, !quiet);
    if (this.live && this.book.due()) this.join();
    const evs = this.live ? this.book.check() : [];
    const kept = this.live ? this.credit() : null;
    if (evs.length || kept) this.done(evs, kept);
    if (this.data.owed.length && (evs.length || kept || (this.payT += step) > 5)) {
      this.payT = 0;
      this.join();
      this.pay(state);
    }
    this.tick(dt);
  }

  private tick(dt: number): void {
    if (this.unsaved && this.o.kept(this.unsaved.id)) this.flush(true);
    if ((this.saveT += dt) > 3) {
      this.saveT = 0;
      this.flush();
    }
  }

  flush(force = false): void {
    if (!force && !this.dirty && !this.st) return; // while playing the metrics move all the time: saved every few seconds
    this.join();
    this.settle();
    const now = this.streaks.saved ? null : this.streaks.peek(this.o.chosen());
    const owed = [...this.data.owed, ...(this.unsaved?.owed ?? []), ...this.others];
    const data = { ...this.data, owed, ...(now && { streak: now.n, best: now.best, lastAll: now.last }) };
    this.dirty = !this.write(KEY, data, { ...data, earlier: [] });
    if (!this.dirty) this.onDisk = owed;
  }

  /** The challenges belong to the browser: takes in what its other tabs did since this one last looked. */
  private join(): void {
    const disk = readData();
    if (disk) this.joinOwed(disk);
    if (this.takeIn(disk)) this.ui.refresh();
  }

  /** Until the server answers, the page stays in the day it is in. */
  private takeIn(theirs: DailyData | null = null): boolean {
    const { cur } = this.data;
    return joinDay(this.data, theirs ?? cleanData(null), cur && this.askingServer() ? cur.day : dayOf(this.now()));
  }

  private joinOwed(disk: DailyData): void {
    const paid = without(this.onDisk, disk.owed);
    const here = without(paid, this.others);
    if (this.unsaved) this.unsaved.owed = without(this.unsaved.owed, without(here, this.data.owed));
    this.data.owed = without(this.data.owed, here);
    this.others = [...without(this.others, paid), ...without(disk.owed, this.onDisk)];
    this.onDisk = disk.owed;
  }

  private joinCash(): void {
    const disk = readCash();
    if (disk.top > this.cash.top) Object.assign(this.cash, disk);
  }

  /** `smaller` is written instead when `v` does not fit in a storage that is nearly full. */
  private write(key: string, v: unknown, smaller?: unknown): boolean {
    if (pageMemory.old()) return false;
    try {
      localStorage.setItem(key, JSON.stringify(v));
      this.refused = false;
      return true;
    } catch (e) {
      if (smaller) return this.write(key, smaller);
      if (!this.refused) console.warn("[daily] could not save", key, e);
      this.refused = true;
      return false;
    }
  }

  private hold(owed: DailyOwed[]): void {
    this.unsaved = { id: this.o.char()!.id, owed: [...(this.unsaved?.owed ?? []), ...owed] };
  }

  private settle(): void {
    if (this.unsaved && this.o.kept(this.unsaved.id)) {
      this.unsaved = null;
      this.cashDirty = true;
    }
    if (!this.cashDirty) return;
    this.joinCash();
    this.cashDirty = !this.write(CASH_KEY, this.cash);
  }

  /** Back at the title an unsaved trip is gone, and what it was paid with it, so that is owed again. */
  private left(): void {
    this.settle();
    if (!this.unsaved) return;
    this.data.owed.push(...this.unsaved.owed);
    this.unsaved = null;
    Object.assign(this.cash, readCash());
  }

  private done(evs: DailyEvent[], kept: Kept | null): void {
    this.dirty = true;
    const all = evs.find((e): e is Extract<DailyEvent, { e: "all" }> => e.e === "all");
    for (const e of evs) this.log.push(e.e === "all" ? "all" : `${e.e}:${e.tpl.id}`);
    const named = evs.filter((e): e is Exclude<DailyEvent, { e: "all" }> => e.e !== "all");
    const names = named.map((e) => e.tpl.name).join(" · ");
    const owed = [...evs.map((e) => e.owed), ...(kept?.milestone ? [kept.milestone] : [])];
    let text = "";
    if (all) {
      const streak = this.streak().n;
      text = `${names ? `${names}: done. ` : ""}All three daily challenges done! ${rewardLine(owed)}.${streak > 1 ? ` Streak: ${streak} days${kept?.forgave ? ", yesterday forgiven" : ""}.` : ""}`;
      if (this.o.net.client.isOnline) this.o.net.sendQuest("mark", QID, [Math.max(1, streak), this.data.cur?.day ?? 0]);
    } else if (names) text = `Challenge done: ${names}. ${rewardLine(owed)}.`;
    else if (kept?.milestone) text = `${kept.n}-day streak: ${rewardLine(owed)}.`;
    if (text) {
      this.o.hud.toast({ text, kind: "good" });
      audio.play("ding", null, { bus: "ui", gain: 0.35 });
    }
    this.ui.refresh();
    this.flush(true);
  }

  private pay(state: SimState): void {
    const owed = this.data.owed;
    const got = this.book.pay({ money: (n) => void (state.stats.money += n) });
    if (got.money) {
      this.log.push(`paid:${got.money}e`);
      this.hold(owed);
      this.o.save();
      this.flush(true);
      this.ui.refresh();
    }
  }

  private allowance(state: SimState, step: number, fresh: boolean, waits: boolean): void {
    if (fresh) this.calmT = 0;
    if (!this.live) return;
    const p = state.player;
    const calm = (p.mode === "walk" || p.mode === "ski") && !state.interior && !state.blackout && !this.o.away(state);
    this.calmT = calm ? this.calmT + step : 0;
    if (waits || this.calmT < CASH_CALM) return;
    const day = this.data.cur?.day ?? dayOf(this.now());
    const sx = state as { dailyCash?: unknown };
    const mine = sx.dailyCash ? cleanCash(sx.dailyCash) : null;
    if (!cashDue(day, this.cash, mine)) return;
    this.joinCash();
    if (!cashDue(day, this.cash, mine)) return;
    const streak = this.streaks.view(this.o.chosen(), day).n;
    const amt = cashFor(streak);
    const rec: CashRec = { top: day, amt, n: streak + 1 };
    Object.assign(this.cash, rec);
    sx.dailyCash = { ...rec };
    applyCrimeCommand(state, { a: "gain", amount: amt, text: `${cashLine(amt, rec.n)}.`, kind: "good" }, null);
    this.hold([]);
    this.o.save();
    this.flush(true);
    this.log.push(`cash:${day}:${amt}`);
    this.ui.refresh();
  }

  private cashText(): string {
    const c = this.cash;
    if (c.top !== (this.data.cur?.day ?? -2)) return "";
    return `${cashLine(c.amt, c.n)}, paid.${c.amt < DAILY_CASH_MAX ? ` Keep your streak for €${DAILY_CASH_STEP} more tomorrow.` : ""}`;
  }

  bump(k: string, n = 1): void {
    if (DAILY_KEYS.has(k)) this.engine.add(k, n);
  }
  status(): {
    day: number;
    all: boolean;
    left: string;
    streak: StreakView;
    list: { id: string; name: string; n: number; v: number; done: boolean }[];
  } {
    const c = this.current();
    const list = c
      ? [...c.picks.map((p, i) => ({ p, done: c.done[i] })), ...(c.bonus ? [{ p: c.bonus, done: c.bonusDone }] : [])].map(({ p, done }) => ({
          id: p.id,
          name: TPL_BY_ID.get(p.id)?.name ?? p.id,
          n: p.n,
          v: this.book.progress(p),
          done,
        }))
      : [];
    return { day: c?.day ?? 0, all: !!c?.all, left: fmtLeft(msToReset(this.now())), streak: this.streak(), list };
  }
}

export function rewardLine(list: DailyOwed[]): string {
  let money = 0;
  for (const o of list) money += o.money;
  return money ? `€${money}` : "";
}
