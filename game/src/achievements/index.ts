import { phoneRoute } from "../ui/hints";
import type { Command, SimState } from "../sim/types";
import type { World } from "../types";
import type { Net } from "../net";
import { HeardLimit } from "../net/heard";
import type { Toast } from "../sim/types";
import type { PhoneScoresApp } from "../scores/app";
import { onScore, reportScore } from "../scores/report";
import { grantLiftPass } from "../sim/liftPass";
import { progOf, REWARDS } from "../sim/progress";
import { QUESTS } from "../quests/defs";
import { weather } from "../render/weather";
import { audio } from "../audio";
import { ACH_BY_ID, ACHIEVEMENTS, TIER_NAMES, type Targets } from "./catalogue";
import { AchEngine, cleanChar, type CharAch, type Env, type Grant, type Owed } from "./engine";
import { AchStore } from "./store";
import { AchApp, rewardText } from "./app";
import { onFeedStat } from "../player/frostafeed";
import { season, seasonDateMoved, toRealNewYear } from "../season";
import { tinMark } from "../newyeartin/castMark";
import { VILLAGE_SQUARE } from "../sim/hopSpots";
import { forgetNewYear, type NewYearNow, noNewYear, tellNewYear } from "./newYear";

export interface AchOptions {
  world: World;
  net: Net;
  commands: Command[];
  hud: { toast(t: Toast): void };
  getState: () => SimState;
  char: () => { id: string; name: string } | null;
  charIds?: () => string[];
  pbs?: (charId: string) => Record<string, { v: number }>;
  save: () => boolean;
}

type AchEnv = Env & { newYear: NewYearNow };

const POLL = 0.25;
const TOAST_GAP = 15_000;
const ROOM_GAP = 60_000;
const QID = "achv";
const TIN_LOOK_S = 5;

function tinRead(): boolean {
  try {
    return localStorage.getItem(tinMark()) !== null;
  } catch {
    return false;
  }
}

function localTest(): boolean {
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  return local && /[?&]achvtest\b/.test(location.search);
}

function mayEarn(): boolean {
  const dev = !!(import.meta as { env?: { DEV?: boolean } }).env?.DEV;
  if (!dev && !/[?&]debug\b/.test(location.search)) return true;
  return localTest();
}

export class Achievements {
  readonly store = new AchStore();
  readonly live = mayEarn();
  private readonly anyDate = localTest();
  private engines = new Map<string, AchEngine>();
  private env: AchEnv;
  private t = 0;
  private tinT = TIN_LOOK_S;
  private saveT = 0;
  private pending: Grant[] = [];
  private toastAt = 0;
  private lastToast = -1e9;
  private lastRoom = -1e9;
  private app: AchApp;
  private playingId = "";
  readonly log: string[] = [];
  private readonly roomSeen = new Set<string>();
  private readonly roomLines = new HeardLimit(5, 60);

  constructor(private o: AchOptions) {
    const ids = o.charIds?.();
    if (ids && ids.length) this.store.keepOnly(ids);
    this.env = this.makeEnv();
    onScore((r) => this.live && this.engine()?.report(r.board, r.value));
    onFeedStat((e) => this.live && this.engine()?.feedStat(e));
    const push = o.commands.push.bind(o.commands);
    o.commands.push = (...cs: Command[]) => {
      if (this.live) {
        const e = this.engine();
        if (e) for (const c of cs) e.command(c, o.getState());
      }
      return push(...cs);
    };
    o.net.listenQuest(QID, (id, nick, op, data) => {
      if (op !== "mark" || id === o.net.selfId) return;
      const d = ACH_BY_ID.get(String(data[0]));
      const tier = Number(data[1]);
      if (!d || !Number.isInteger(tier) || tier < 0 || tier >= d.n.length || !(d.hidden || tier === 2)) return;
      const what = `${nick}:${d.id}:${tier}`;
      if (this.roomSeen.has(what) || !this.roomLines.ok(id)) return;
      this.roomSeen.add(what);
      o.net.chat.line("sys", `${nick.slice(0, 16)} earned ★ ${d.name}${d.n.length > 1 ? ` (${TIER_NAMES[tier]})` : ""}.`);
    });
    this.app = new AchApp({
      data: () => this.mine(),
      targets: () => this.env.t,
      claim: (list) => this.claim(list),
      lookName: (id) => REWARDS.find((r) => r.id === id)?.name ?? id,
      live: this.live,
    });
    if (location.search.includes("debug")) Object.assign(window, { __leviAchv: this });
  }

  phoneApp(): PhoneScoresApp {
    return this.app.phoneApp();
  }

  setToday(f: (() => string) | null, bind?: (root: HTMLElement) => void): void {
    this.app.setToday(f, bind);
  }

  private mine(): CharAch | null {
    const c = this.o.char();
    return c ? this.store.of(c.id) : null;
  }

  adopt(char: string, v: unknown): void {
    this.store.put(char, cleanChar(v));
    this.engines.delete(char);
    if (this.playingId === char) this.playingId = "";
  }

  engine(): AchEngine | null {
    const c = this.o.char();
    if (!c) return null;
    const kept = this.store.of(c.id);
    let e = this.engines.get(c.id);
    // an import may have read the store again, and the engine writes into what it was given
    if (e?.c !== kept) this.engines.set(c.id, (e = new AchEngine(kept, this.env.t)));
    return e;
  }

  private makeEnv(): AchEnv {
    const f = this.o.world.features;
    const pistes = new Map<string, boolean>();
    for (const p of f.pistes) if (p.type === "downhill") pistes.set(p.id, p.difficulty === "advanced" || p.difficulty === "expert");
    const t: Targets = {
      lifts: f.lifts.filter((l) => this.o.world.liftPath(l).length >= 2).length,
      venues: f.venues.length,
    };
    const summit = f.spawns.find((s) => s.id === "summit");
    const square = (this.o.world as { stats?: { square?: readonly number[] } }).stats?.square ?? VILLAGE_SQUARE;
    return {
      t,
      pistes,
      venues: new Set(f.venues.map((v) => v.id)),
      summit: summit ? { x: summit.x, z: summit.z } : null,
      coop: new Set(QUESTS.filter((q) => q.coop).map((q) => q.id)),
      aurora: 0,
      remotes: 0,
      square: { x: square[0], z: square[1] },
      newYear: noNewYear(),
    };
  }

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
    const ny = env.newYear;
    if (this.anyDate || !seasonDateMoved()) tellNewYear(ny, season(), toRealNewYear());
    else forgetNewYear(ny);
    if (!ny.tinRead && (this.tinT += step) >= TIN_LOOK_S) {
      this.tinT = 0;
      ny.tinRead = tinRead();
    }
    const un = progOf(state).unlocked;
    for (const l of c.looks) if (!un.includes(l)) un.push(l);
    if (!this.live) {
      e.observe(state, step, env, false);
      return this.tick(dt);
    }
    if (!c.init) {
      e.seed(state, env);
      for (const [b, pb] of Object.entries(this.o.pbs?.(ch.id) ?? {})) e.report(b, pb.v);
      e.observe(state, step, env);
      const got = e.evaluate(true);
      c.init = true;
      this.granted(got, ch.id);
      if (got.length)
        this.o.hud.toast({ text: `★ ${got.length} achievement${got.length > 1 ? "s" : ""} on record. ${phoneRoute("Achievements")}.`, kind: "good" });
      this.store.touch(ch.id);
      this.store.flush();
      return this.tick(dt);
    }
    e.observe(state, step, env);
    const got = e.evaluate(false);
    if (e.unsaved) {
      e.unsaved = false;
      this.store.touch(ch.id);
    }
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
    this.store.touch(charId);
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
        this.o.hud.toast({ text: `★ ${names.slice(0, 2).join(" · ")}${names.length > 2 ? ` +${names.length - 2}` : ""}`, kind: "good", after: true });
        audio.play("ding", null, { bus: "ui", gain: 0.35 });
      }
    }
    if ((this.saveT += dt) > 3) {
      this.saveT = 0;
      this.store.flush();
    }
  }

  private claim(list: Owed[]): string {
    const char = this.o.char();
    const e = this.engine();
    const st = this.o.getState();
    if (!char || !e) return "";
    const prog = progOf(st);
    const was = {
      money: st.stats.money,
      pass: st.stats.hasLiftPass,
      unlocked: [...prog.unlocked],
      owed: structuredClone(e.c.owed),
      looks: [...e.c.looks],
    };
    const sum = { money: 0, pass: false, look: "" };
    const looks: string[] = [];
    let passWaits = false;
    for (const ow of list) {
      const got = e.claim(ow, {
        money: (n) => void (st.stats.money += n),
        pass: () => (st.stats.hasLiftPass ? false : (grantLiftPass(st), true)),
        look: (id) => {
          const un = progOf(st).unlocked;
          if (!un.includes(id)) un.push(id);
        },
      });
      sum.money += got.money;
      sum.pass ||= got.pass;
      if (got.look) looks.push(got.look);
      if (ow.pass && e.c.owed.includes(ow)) passWaits = true;
    }
    if (!this.o.save() && this.store.stored) {
      st.stats.money = was.money;
      st.stats.hasLiftPass = was.pass;
      prog.unlocked = was.unlocked;
      e.c.owed = was.owed;
      e.c.looks = was.looks;
      return "This browser has no room to save it, so your reward waits here.";
    }
    this.store.touch(char.id);
    this.store.flush();
    const name = (id: string) => REWARDS.find((r) => r.id === id)?.name ?? id;
    const parts = [rewardText(sum, name), ...looks.map(name)].filter(Boolean).join(" · ");
    if (parts) audio.play("cash", null, { bus: "ui", gain: 0.5 });
    const d = list.length === 1 ? ACH_BY_ID.get(list[0].id) : null;
    const head = parts ? `${d ? d.name : `Claimed ${list.length}`}: ${parts}.` : "";
    return [head, looks.length ? "Wear it from Profile." : "", passWaits ? "You already hold a lift pass: this one waits here." : ""].filter(Boolean).join(" ");
  }

  summary(): { tiers: number; earned: number; pts: number; owed: number } {
    const c = this.mine();
    let tiers = 0;
    for (const d of ACHIEVEMENTS) tiers += d.n.length;
    return { tiers, earned: c ? this.engine()!.earnedCount() : 0, pts: c?.pts ?? 0, owed: c?.owed.length ?? 0 };
  }
}
