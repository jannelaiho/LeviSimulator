/**
 * (achv) Achievements: the glue between the game and the engine (./engine.ts).
 *   - listens to what already exists: SimState (read 4× a second), commands on the queue (like src/cards does),
 *     reportScore() results, the toast stream (hud.toast is wrapped, nothing else changes), the card store, the weather
 *   - one short toast "★ Name" per batch, at most one every 15 s; achievements the game already announced with its
 *     own "★" toast (party, happenings, quests) are earned silently
 *   - rewards are never handed over in play: they wait in the Achievements phone app (./app.ts) until claimed
 *   - first run of a character (the feature is new, or a fresh browser): existing progress is counted and anything
 *     already met is granted quietly, with one line pointing at the app instead of a wall of toasts
 *   - achievement points go to the "achv.points" leaderboard through reportScore() (src/scores uploads it; never from
 *     a ?debug session). A rare one (gold tier / hidden) is told to the room once, on the quest relay (qid "achv")
 *   - ?debug / dev sessions earn nothing (debug commands and console edits can't grant); tests opt in with
 *     &achvtest on localhost / 127.0.0.1
 *
 * main.ts wiring (all marked "(achv)"): construct after Cards; phone.achvApp = achv.phoneApp();
 * achv.update(dt, state, playing) once a frame. Debug: window.__leviAchv (with ?debug).
 */
import type { Command, SimState } from "../sim/types";
import type { World } from "../types";
import type { Net } from "../net";
import type { Toast } from "../sim/types";
import type { PhoneScoresApp } from "../scores/app";
import { onScore, reportScore } from "../scores/report";
import { progOf, REWARDS } from "../sim/progress";
import { QUESTS } from "../quests/defs";
import { weather } from "../render/weather";
import { audio } from "../audio";
import { ACHIEVEMENTS_ENABLED } from "./flag";
import { ACH_BY_ID, ACHIEVEMENTS, TIER_NAMES, type Targets } from "./catalogue";
import { AchEngine, type CharAch, type Env, type Grant, type Owed } from "./engine";
import { AchStore } from "./store";
import { AchApp, rewardText } from "./app";
import { onFeedStat } from "../player/frostafeed"; // (frosta) Frostagram posts / likes

export { ACHIEVEMENTS_ENABLED };

/** the slice of src/cards (Cards) used here */
export interface CardsLike {
  readonly store: { of(id: string): { packs: number; earned: number; c: Record<string, unknown>; got: number[]; ven: string[] } };
  grantPacks(n: number): number;
}

export interface AchOptions {
  world: World;
  net: Net;
  commands: Command[];
  hud: { toast(t: Toast): void };
  getState: () => SimState;
  char: () => { id: string; name: string } | null;
  charIds?: () => string[];
  cards?: CardsLike | null;
  /** the leaderboards' personal bests of a character (first run: records already set count) */
  pbs?: (charId: string) => Record<string, { v: number }>;
  /** save the game (after a claim moved money / a pass / an outfit into the state) */
  save: () => void;
}

const POLL = 0.25;
const TOAST_GAP = 15_000;
const ROOM_GAP = 60_000;
const QID = "achv";

/** May this session earn achievements? Not with ?debug or a dev build (console / debug commands); tests: &achvtest on localhost. */
function mayEarn(): boolean {
  const q = location.search;
  const dev = !!(import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;
  if (!dev && !/[?&]debug\b/.test(q)) return true;
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  return local && /[?&]achvtest\b/.test(q);
}

export class Achievements {
  readonly store = new AchStore();
  readonly live = mayEarn();
  private engines = new Map<string, AchEngine>();
  private env: Env;
  private t = 0;
  private saveT = 0;
  private pending: Grant[] = [];
  private toastAt = 0;
  private lastToast = -1e9;
  private lastRoom = -1e9;
  private app: AchApp;
  private playingId = "";
  /** tests / debug: every tier earned (id:tier, q = quiet) */
  readonly log: string[] = [];

  constructor(private o: AchOptions) {
    const ids = o.charIds?.();
    if (ids && ids.length) this.store.keepOnly(ids);
    this.env = this.makeEnv();
    // events: score reports, commands on the sim queue, toasts
    onScore((r) => this.live && this.engine()?.report(r.board, r.value));
    onFeedStat((e) => this.live && this.engine()?.feedStat(e)); // (frosta)
    const push = o.commands.push.bind(o.commands);
    o.commands.push = (...cs: Command[]) => {
      if (this.live) {
        const e = this.engine();
        if (e) for (const c of cs) e.command(c, o.getState());
      }
      return push(...cs);
    };
    const toast = o.hud.toast.bind(o.hud);
    o.hud.toast = (t: Toast) => {
      if (this.live && t && typeof t.text === "string") this.engine()?.toast(t.text);
      toast(t);
    };
    // a rare one earned by somebody else in the room
    const prev = o.net.onQuest;
    o.net.onQuest = (id, nick, op, qid, data) => {
      prev?.(id, nick, op, qid, data);
      if (qid !== QID || op !== "mark" || id === o.net.selfId) return;
      const d = ACH_BY_ID.get(String(data[0]));
      const tier = Number(data[1]);
      if (!d || !Number.isInteger(tier) || tier < 0 || tier >= d.n.length || !(d.hidden || tier === 2)) return;
      o.net.chat.line("sys", `${nick.slice(0, 16)} earned ★ ${d.name}${d.n.length > 1 ? ` (${TIER_NAMES[tier]})` : ""}.`);
    };
    this.app = new AchApp({
      data: () => this.mine(),
      targets: () => this.env.t,
      claim: (list) => this.claim(list),
      lookName: (id) => REWARDS.find((r) => r.id === id)?.name ?? id,
      live: this.live,
    });
    if (location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviAchv = this;
  }

  phoneApp(): PhoneScoresApp {
    return this.app.phoneApp();
  }

  /** (daily) the daily challenges' Today section at the top of the app (src/daily) */
  setToday(f: (() => string) | null, bind?: (root: HTMLElement) => void): void {
    this.app.setToday(f, bind);
  }

  private mine(): CharAch | null {
    const c = this.o.char();
    return c ? this.store.of(c.id) : null;
  }

  /** the engine of the character being played */
  engine(): AchEngine | null {
    const c = this.o.char();
    if (!c) return null;
    let e = this.engines.get(c.id);
    if (!e) this.engines.set(c.id, (e = new AchEngine(this.store.of(c.id), this.env.t)));
    return e;
  }

  private makeEnv(): Env {
    const f = this.o.world.features;
    const pistes = new Map<string, boolean>();
    for (const p of f.pistes) if (p.type === "downhill") pistes.set(p.id, p.difficulty === "advanced" || p.difficulty === "expert");
    const t: Targets = {
      lifts: f.lifts.filter((l) => this.o.world.liftPath(l).length >= 2).length,
      venues: f.venues.length,
    };
    const summit = f.spawns.find((s) => s.id === "summit");
    return {
      t,
      pistes,
      venues: new Set(f.venues.map((v) => v.id)),
      summit: summit ? { x: summit.x, z: summit.z } : null,
      coop: new Set(QUESTS.filter((q) => q.coop).map((q) => q.id)),
      aurora: 0,
      remotes: 0,
      cards: null,
    };
  }

  private cardsOf(id: string): Env["cards"] {
    const k = this.o.cards;
    if (!k) return null;
    const c = k.store.of(id);
    return { opened: Math.max(0, c.earned - c.packs), distinct: Object.keys(c.c).length, pickups: c.got.length, ven: c.ven };
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number, state: SimState, playing: boolean): void {
    const ch = playing ? this.o.char() : null;
    if (!ch) return;
    if (ch.id !== this.playingId) {
      this.playingId = ch.id;
      this.pending = [];
    }
    if ((this.t += dt) < POLL) return this.tick(dt);
    const step = this.t;
    this.t = 0;
    const e = this.engine()!;
    const c = e.c;
    const env = this.env;
    env.aurora = weather.aurora;
    env.remotes = this.o.net.client.isOnline ? this.o.net.remotes.map.size : 0;
    env.cards = this.cardsOf(ch.id);
    // outfits already handed over stay unlocked on every trip
    const un = progOf(state).unlocked;
    for (const l of c.looks) if (!un.includes(l)) un.push(l);
    if (!this.live) {
      e.observe(state, step, env, false);
      return this.tick(dt);
    }
    if (!c.init) {
      // first run: count what is there, grant quietly, rewards wait in the app
      e.seed(state, env);
      for (const [b, pb] of Object.entries(this.o.pbs?.(ch.id) ?? {})) e.report(b, pb.v);
      e.observe(state, step, env);
      const got = e.evaluate(true);
      c.init = true;
      this.granted(got, ch.id);
      if (got.length) this.o.hud.toast({ text: `★ ${got.length} achievement${got.length > 1 ? "s" : ""} on record. Phone (O) → Achievements.`, kind: "good" });
      this.store.touch();
      this.store.flush();
      return this.tick(dt);
    }
    e.observe(state, step, env);
    const got = e.evaluate(false);
    if (got.length) this.granted(got, ch.id);
    this.tick(dt);
  }

  private granted(got: Grant[], charId: string): void {
    if (!got.length) return;
    const c = this.store.of(charId);
    for (const g of got) {
      this.log.push(`${g.def.id}:${g.tier}${g.quiet ? "q" : ""}`);
      if (!g.quiet) {
        this.pending.push(g);
        this.toastAt ||= Math.max(performance.now() + 1500, this.lastToast + TOAST_GAP);
      }
    }
    // a rare one: one line for the room (gold tier or hidden), not more than once a minute
    const rare = got.find((g) => !g.quiet && (g.def.hidden || g.tier === 2));
    const now = performance.now();
    if (rare && this.o.net.client.isOnline && now - this.lastRoom > ROOM_GAP) {
      this.lastRoom = now;
      this.o.net.sendQuest("mark", QID, [rare.def.id, rare.tier]);
    }
    if (c.pts > c.sent) {
      c.sent = c.pts;
      reportScore("achv.points", c.pts);
    }
    this.store.touch();
    this.store.flush();
    this.app.refresh();
  }

  private tick(dt: number): void {
    if (this.toastAt && performance.now() >= this.toastAt) {
      this.toastAt = 0;
      const names = this.pending.map((g) => `${g.def.name}${g.def.n.length > 1 ? ` (${TIER_NAMES[g.tier]})` : ""}`);
      this.pending = [];
      if (names.length) {
        this.lastToast = performance.now();
        this.o.hud.toast({ text: `★ ${names.slice(0, 2).join(" · ")}${names.length > 2 ? ` +${names.length - 2}` : ""}`, kind: "good" });
        audio.play("ding", null, { bus: "ui", gain: 0.35 });
      }
    }
    if ((this.saveT += dt) > 3) {
      this.saveT = 0;
      this.store.flush();
    }
  }

  // ------------------------------------------------------------------ rewards

  /** Hand over owed rewards (one, or "Claim all"); one save, one sound, one line for the app. */
  private claim(list: Owed[]): string {
    const e = this.engine();
    const st = this.o.getState();
    if (!e) return "";
    const sum = { packs: 0, money: 0, pass: false, look: "" };
    const looks: string[] = [];
    let bagFull = false;
    let passWaits = false;
    for (const ow of list) {
      const got = e.claim(ow, {
        packs: (n) => {
          const k = this.o.cards?.grantPacks(n) ?? 0;
          if (k < n) bagFull = true;
          return k;
        },
        money: (n) => void (st.stats.money += n),
        pass: () => (st.stats.hasLiftPass ? false : (st.stats.hasLiftPass = true)),
        look: (id) => {
          const un = progOf(st).unlocked;
          if (!un.includes(id)) un.push(id);
        },
      });
      sum.packs += got.packs;
      sum.money += got.money;
      sum.pass ||= got.pass;
      if (got.look) looks.push(got.look);
      if (ow.pass && e.c.owed.includes(ow)) passWaits = true;
    }
    this.store.touch();
    this.store.flush(true);
    this.o.save();
    const name = (id: string) => REWARDS.find((r) => r.id === id)?.name ?? id;
    const parts = [rewardText(sum, name), ...looks.map(name)].filter(Boolean).join(" · ");
    if (parts) audio.play("cash", null, { bus: "ui", gain: 0.5 });
    const d = list.length === 1 ? ACH_BY_ID.get(list[0].id) : null;
    const head = parts ? `${d ? d.name : `Claimed ${list.length}`}: ${parts}.` : "";
    return [head, looks.length ? "Wear it from Profile." : "", bagFull ? "Pack bag full: open some in Bufo Album; the rest waits here." : "", passWaits ? "You already hold a lift pass: this one waits here." : ""].filter(Boolean).join(" ");
  }

  /** debug / tests: the catalogue size and what this character has */
  summary(): { tiers: number; earned: number; pts: number; owed: number } {
    const c = this.mine();
    let tiers = 0;
    for (const d of ACHIEVEMENTS) tiers += d.n.length;
    return { tiers, earned: c ? this.engine()!.earnedCount() : 0, pts: c?.pts ?? 0, owed: c?.owed.length ?? 0 };
  }
}
