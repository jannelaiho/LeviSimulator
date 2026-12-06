/**
 * (daily) Daily challenges: three small goals a day (easy, medium, spicy) plus an optional multiplayer bonus, the
 * same for everybody on the same Helsinki date (./clock.ts, ./gen.ts). Each pays a bufo card pack and a little money,
 * all three add a pack with the next card rare or better, and a streak of days with all three pays at 3 / 7 / 14 / 30.
 *
 * How it counts: its own achievement engine (src/achievements/engine.ts) with the daily metric keys and its own
 * snapshot in the state (s.daily), so progress is a delta from when the day started for this browser, survives a
 * reload (the snapshot is saved with the counters it describes) and never counts twice. A state seen for the first
 * time (a new trip, a character from before this feature) is read quietly: nothing it already did counts.
 * Book, streak and owed rewards: ./book.ts (per device, see there), kept in localStorage "levisim.daily.v1".
 *
 * Shown: a "Today" section at the top of the Achievements phone app (./ui.ts) and its tile's subtitle; one toast
 * per completed challenge (the all-three reward and streak ride on the same line); one "today's three are up" line
 * on the first play of a new day; online, one chat line in the room when somebody clears all three (quest relay,
 * qid "daily", like achievements). The streak goes to the "daily.streak" leaderboard.
 *
 * Clock: online the server's clock (net.remotes.serverNow) decides the day, offline the device's; ./book.ts never
 * lets the day go backwards. ?debug sessions earn nothing (like achievements); tests opt in with &dailytest (or
 * &achvtest) on localhost and get window.__leviDaily (shift the clock, add to a metric).
 *
 * main.ts wiring (marked "(daily)"): after Achievements loads, new Daily({...}); daily.update(dt, state, playing).
 */
import type { Command, SimState, Toast } from "../sim/types";
import type { World } from "../types";
import type { Net } from "../net";
import type { PhoneScoresApp } from "../scores/app";
import { onScore, reportScore } from "../scores/report";
import { QUESTS } from "../quests/defs";
import { weather } from "../render/weather";
import { audio } from "../audio";
import { TOURS_ENABLED } from "../flags";
import { CARDS_ENABLED } from "../flags";
import { SCORES_ENABLED } from "../flags";
import { XC_ENABLED } from "../flags";
import { FOREST_LIFE } from "../npc/forestLife";
import { RIDE_ENABLED } from "../flags";
import { SNOWBALL_ENABLED } from "../flags";
import { PITY } from "../cards/odds";
import { AchEngine, type Env } from "../achievements/engine";
import { DAILY_ENABLED } from "../flags";
import { dayOf, fmtLeft, msToReset } from "./clock";
import { DailyGen } from "./gen";
import { DailyBook, cleanData, PITY_TEXT, type DailyData, type DailyEvent, type DailyOwed } from "./book";
import { DAILY_KEYS, TPL_BY_ID, type Flags } from "./templates";
import { DailyUi } from "./ui";
import { onFeedStat } from "../player/frostafeed"; // (frosta) Frostagram posts / likes
import { cashDue, cashFor, cashLine, cleanCash, DAILY_CASH_MAX, DAILY_CASH_STEP, type CashRec } from "./cash"; // (dailycash)

const KEY = "levisim.daily.v1";
const POLL = 0.25;
const QID = "daily";
const CASH_KEY = "levisim.dailycash.v1"; // (dailycash) the device's allowance record (./cash.ts)
const CASH_CALM = 3; // (dailycash) seconds of calm play (walking / skiing outdoors) before the allowance pays

/** the features this build has (templates of switched-off features are never drawn) */
export const BUILD_FLAGS: Flags = {
  tours: TOURS_ENABLED,
  cards: CARDS_ENABLED,
  scores: SCORES_ENABLED,
  xc: XC_ENABLED,
  forest: FOREST_LIFE,
  ride: RIDE_ENABLED,
  snowball: SNOWBALL_ENABLED,
  sled: false,
}; // sled: no detectable sled-hill result yet

/** the slice of src/cards used here */
export interface DailyCards {
  readonly store: {
    of(id: string): { packs: number; earned: number; pity: { r: number; e: number; l: number; f: number } };
    touch(): void;
    flush(force?: boolean): void;
  };
  grantPacks(n: number): number;
}

export interface DailyOptions {
  world: World;
  net: Net;
  commands: Command[];
  hud: { toast(t: Toast): void };
  getState: () => SimState;
  char: () => { id: string; name: string } | null;
  cards?: DailyCards | null;
  save: () => void;
  /** the Achievements app (src/achievements): the Today section sits at its top */
  achv: { setToday(f: (() => string) | null, bind?: (root: HTMLElement) => void): void };
  /** its phone tile (the subtitle shows today's count) */
  tile?: PhoneScoresApp | null;
}

function mayEarn(): boolean {
  const q = location.search;
  const dev = !!(import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;
  if (!dev && !/[?&]debug\b/.test(q)) return true;
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  return local && /[?&](dailytest|achvtest)\b/.test(q);
}

/** the reindeer-ride lines of src/player/reindeerRide.ts (THROWN / the polite dismount); a test checks they still exist */
export const RIDE_THROWN = ["you leave it, upwards", "watches you land and looks smug", "part ways, mid-air"];
export const RIDE_OFF = /You slide off after (\d+) m\./;

export class Daily {
  readonly live = mayEarn();
  readonly data: DailyData;
  readonly book: DailyBook;
  readonly gen = new DailyGen(BUILD_FLAGS);
  private engine: AchEngine;
  private env: Env;
  private ui: DailyUi;
  private t = 0;
  private saveT = 0;
  private payT = 0;
  private dirty = false;
  private st: SimState | null = null;
  /** test hook: ms added to the clock */
  offset = 0;
  private roomSeen = new Set<string>();
  /** (dailycash) the device's allowance record; calm play time; save the game at the next poll (the pay has applied) */
  readonly cash: CashRec;
  private calmT = 0;
  private cashSave = false;
  /** tests / debug: what happened */
  readonly log: string[] = [];

  constructor(private o: DailyOptions) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    } catch {
      raw = null;
    }
    this.data = cleanData(raw);
    let cashRaw: unknown = null; // (dailycash)
    try {
      cashRaw = JSON.parse(localStorage.getItem(CASH_KEY) ?? "null");
    } catch {
      cashRaw = null;
    }
    this.cash = cleanCash(cashRaw);
    this.book = new DailyBook(this.data, this.gen, !!o.cards);
    this.engine = new AchEngine(this.data.ach, { lifts: 0, venues: 0 }, { keys: DAILY_KEYS, stamp: "daily" });
    this.env = this.makeEnv();
    addEventListener("pagehide", () => this.flush(true));
    document.addEventListener("visibilitychange", () => document.hidden && this.flush(true)); // with the game's own save
    // events: score reports, commands on the sim queue, toasts (chained after whoever wrapped them before)
    onScore((r) => this.live && this.engine.report(r.board, r.value));
    onFeedStat((e) => this.live && this.playingNow() && this.engine.feedStat(e)); // (frosta)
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
    // somebody in the room cleared all three
    const prev = o.net.onQuest;
    o.net.onQuest = (id, nick, op, qid, data) => {
      prev?.(id, nick, op, qid, data);
      if (qid !== QID || op !== "mark" || id === o.net.selfId) return;
      const streak = Math.max(1, Math.min(9999, Math.floor(Number(data[0]) || 1)));
      const k = `${nick}:${Number(data[1]) || 0}`;
      if (this.roomSeen.has(k)) return;
      this.roomSeen.add(k);
      o.net.chat.line("sys", `${nick.slice(0, 16)} cleared today's three challenges${streak > 1 ? ` (${streak} days in a row)` : ""}.`);
    };
    this.ui = new DailyUi({
      book: this.book,
      left: () => msToReset(this.now()),
      cards: !!o.cards,
      online: () => o.net.client.isOnline,
      live: this.live,
      cash: () => this.cashText(), // (dailycash)
    });
    o.achv.setToday(
      () => this.ui.html(),
      (root) => this.ui.bind(root),
    );
    if (o.tile) {
      const tile = o.tile;
      Object.defineProperty(tile, "sub", { configurable: true, get: () => this.tileSub() });
    }
    if (/[?&](debug|dailytest)\b/.test(location.search)) (window as unknown as Record<string, unknown>).__leviDaily = this;
  }

  // ------------------------------------------------------------------ clock

  /** ms now: the server's clock online (once it has a real sample), the device's offline; + the test offset */
  now(): number {
    const n = this.o.net;
    const srv = n.client.isOnline ? n.remotes.serverNow() : 0;
    return (srv > 1.6e12 ? srv : Date.now()) + this.offset;
  }

  private tileSub(): string {
    const c = this.data.cur;
    if (!c || c.day !== dayOf(this.now())) return "today's three · trophies";
    const n = c.done.filter(Boolean).length;
    return n >= c.picks.length ? "today ✓ · trophies" : `today ${n}/${c.picks.length} · trophies`;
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
      cards: null,
    };
  }

  private onToast(text: string): void {
    if (!this.playingNow()) return;
    this.engine.toast(text);
    const m = RIDE_OFF.exec(text);
    if (m) this.engine.max("deer_m", Number(m[1]));
    if (RIDE_THROWN.some((k) => text.includes(k))) this.engine.add("deer_thrown", 1);
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number, state: SimState, playing: boolean): void {
    const ch = playing ? this.o.char() : null;
    if (!ch) {
      this.st = null;
      return;
    }
    if ((this.t += dt) < POLL) return this.tick(dt);
    const step = this.t;
    this.t = 0;
    // the day
    if (this.book.roll(dayOf(this.now()))) {
      this.dirty = true;
      this.log.push(`day:${this.data.cur!.day}`);
      this.ui.refresh();
    }
    const cur = this.data.cur;
    if (cur && !cur.told) {
      cur.told = true;
      this.dirty = true;
      this.o.hud.toast({ text: "Today's three challenges are up. Phone (O) → Achievements.", kind: "info", after: true });
    }
    // the state: a state seen for the first time is read quietly (nothing it already did counts today)
    const fresh = state !== this.st;
    this.st = state;
    this.allowance(state, step, fresh); // (dailycash)
    const quiet = !this.live || (fresh && !(state as unknown as { daily?: unknown }).daily);
    const env = this.env;
    env.aurora = weather.aurora;
    env.remotes = this.o.net.client.isOnline ? this.o.net.remotes.map.size : 0;
    this.engine.observe(state, step, env, !quiet);
    // bufo packs opened (a delta per character)
    if (this.o.cards) {
      const c = this.o.cards.store.of(ch.id);
      const opened = Math.max(0, c.earned - c.packs);
      const was = this.data.opened[ch.id];
      this.data.opened[ch.id] = opened;
      if (was !== undefined && opened > was && !quiet) this.engine.add("packs_opened", opened - was);
      if (was !== opened) this.dirty = true;
    }
    const evs = this.live ? this.book.check() : [];
    if (evs.length) this.done(evs);
    if (this.data.owed.length && (evs.length || (this.payT += step) > 5)) {
      this.payT = 0;
      this.pay(ch.id, state);
    }
    this.tick(dt);
  }

  private tick(dt: number): void {
    if ((this.saveT += dt) > 3) {
      this.saveT = 0;
      this.flush();
    }
  }

  flush(force = false): void {
    if (!force && !this.dirty && !this.st) return; // while playing the metrics move all the time: saved every few seconds
    this.dirty = false;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* private mode: the day lasts for the session */
    }
  }

  // ------------------------------------------------------------------ completion and rewards

  private done(evs: DailyEvent[]): void {
    this.dirty = true;
    const all = evs.find((e): e is Extract<DailyEvent, { e: "all" }> => e.e === "all");
    for (const e of evs) this.log.push(e.e === "all" ? `all:${e.streak}` : `${e.e}:${e.tpl.id}`);
    const named = evs.filter((e): e is Exclude<DailyEvent, { e: "all" }> => e.e !== "all");
    // one line: the challenge(s) and what they pay; all three and the streak ride on it
    const names = named.map((e) => e.tpl.name).join(" · ");
    let text = "";
    if (all) {
      const owed = [...named.map((e) => e.owed), all.owed, ...(all.milestone ? [all.milestone] : [])];
      text = `${names ? `${names}: done. ` : ""}All three daily challenges done! ${rewardLine(owed)}.${all.streak > 1 ? ` Streak: ${all.streak} days.` : ""}`;
      if (this.o.net.client.isOnline) this.o.net.sendQuest("mark", QID, [all.streak, this.data.cur?.day ?? 0]);
      if (SCORES_ENABLED) reportScore("daily.streak", all.streak);
    } else if (names) text = `Challenge done: ${names}. ${rewardLine(named.map((e) => e.owed))}.`;
    if (text) {
      this.o.hud.toast({ text, kind: "good" });
      audio.play("ding", null, { bus: "ui", gain: 0.35 });
    }
    this.ui.refresh();
    this.flush(true);
  }

  private pay(charId: string, state: SimState): void {
    const cards = this.o.cards;
    const got = this.book.pay({
      packs: (n) => (cards ? cards.grantPacks(n) : 0),
      money: (n) => void (state.stats.money += n),
      pity: (k) => {
        if (!cards) return;
        const p = cards.store.of(charId).pity;
        p[k] = Math.max(p[k], PITY[k].hard - 1);
        cards.store.touch();
        cards.store.flush(true);
      },
    });
    if (got.packs || got.money) {
      this.log.push(`paid:${got.packs}p:${got.money}e`);
      this.o.save();
      this.dirty = true;
      this.ui.refresh();
    }
  }

  // ------------------------------------------------------------------ (dailycash) the daily allowance

  /** pay today's allowance at the first calm moment (outdoors, walking or skiing, a few seconds in) */
  private allowance(state: SimState, step: number, fresh: boolean): void {
    if (this.cashSave) {
      this.cashSave = false;
      this.o.save(); // the gain command has applied by now: the money and s.dailyCash are saved together
    }
    if (fresh) this.calmT = 0;
    if (!this.live) return;
    const p = state.player;
    const calm = (p.mode === "walk" || p.mode === "ski") && !state.interior && !state.blackout;
    this.calmT = calm ? this.calmT + step : 0;
    if (this.calmT < CASH_CALM) return;
    const day = this.data.cur?.day ?? dayOf(this.now());
    const sx = state as unknown as { dailyCash?: unknown };
    const mine = sx.dailyCash ? cleanCash(sx.dailyCash) : null;
    if (!cashDue(day, this.cash, mine)) return;
    const streak = this.book.streakNow(day);
    const amt = cashFor(streak);
    const rec: CashRec = { top: day, amt, n: streak + 1 };
    Object.assign(this.cash, rec);
    sx.dailyCash = { ...rec };
    try {
      localStorage.setItem(CASH_KEY, JSON.stringify(this.cash));
    } catch {
      /* private mode: the character's record still holds */
    }
    // the prize-money channel: money pop + one toast
    this.o.commands.push({ type: "crime", cmd: { a: "gain", amount: amt, text: `${cashLine(amt, rec.n)}.`, kind: "good" } });
    this.cashSave = true;
    this.log.push(`cash:${day}:${amt}`);
    this.ui.refresh();
  }

  /** the phone's line: today's allowance once paid */
  private cashText(): string {
    const c = this.cash;
    if (c.top !== (this.data.cur?.day ?? -2)) return "";
    return `${cashLine(c.amt, c.n)}, paid.${c.amt < DAILY_CASH_MAX ? ` Clear all three for €${DAILY_CASH_STEP} more tomorrow.` : ""}`;
  }

  // ------------------------------------------------------------------ tests

  /** test hook: count n of a metric now (as if it happened) */
  bump(k: string, n = 1): void {
    if (DAILY_KEYS.has(k)) this.engine.add(k, n);
  }
  /** test hook: today's list with progress */
  status(): {
    day: number;
    left: string;
    streak: number;
    best: number;
    owed: number;
    list: { id: string; name: string; n: number; v: number; done: boolean }[];
  } {
    const c = this.data.cur;
    const list = c
      ? [...c.picks.map((p, i) => ({ p, done: c.done[i] })), ...(c.bonus ? [{ p: c.bonus, done: c.bonusDone }] : [])].map(({ p, done }) => ({
          id: p.id,
          name: TPL_BY_ID.get(p.id)?.name ?? p.id,
          n: p.n,
          v: this.book.progress(p),
          done,
        }))
      : [];
    return { day: c?.day ?? 0, left: fmtLeft(msToReset(this.now())), streak: this.book.streakNow(), best: this.data.best, owed: this.book.waiting(), list };
  }
}

/** "+1 pack · €15", "+2 packs · next card rare or better · €50" */
export function rewardLine(list: DailyOwed[]): string {
  let packs = 0,
    money = 0;
  const pity: string[] = [];
  for (const o of list) {
    packs += o.packs;
    money += o.money;
    if (o.pity) pity.push(PITY_TEXT[o.pity]);
  }
  return [packs ? `+${packs} pack${packs > 1 ? "s" : ""}` : "", ...pity, money ? `€${money}` : ""].filter(Boolean).join(" · ");
}
