import type { Command, SimState } from "../sim/types";
import { levelOf, SKILLS } from "../sim/progress";
import type { DeedState } from "../sim/deeds";
import { stampCount } from "../coffeecard/rules";
import { boardOf } from "../scores/boards";
import { ACHIEVEMENTS, need, type AchDef, type Reward, type Targets } from "./catalogue";
import { keptTin } from "../newyeartin/kept";
import { cleanBook, type YearBook } from "../yearcard/book";
import { gameMidnight, type NewYearNow, SQUARE_M } from "./newYear";

export interface Owed {
  id: string;
  tier: number;
  money: number;
  pass: boolean;
  look: string;
}

export interface CharAch {
  v: 1;
  m: Record<string, number>;
  s: Record<string, string[]>;
  got: Record<string, number>;
  at: Record<string, number>;
  owed: Owed[];
  looks: string[];
  init: boolean;
  pts: number;
  sent: number;
  year?: YearBook;
}

export function freshChar(): CharAch {
  return { v: 1, m: {}, s: {}, got: {}, at: {}, owed: [], looks: [], init: false, pts: 0, sent: 0 };
}

export function cleanChar(x: unknown): CharAch {
  const c = (x && typeof x === "object" ? x : {}) as Partial<CharAch>;
  const f = freshChar();
  const year = c.year && typeof c.year === "object" ? { year: cleanBook(c.year) } : null;
  const obj = <T>(v: unknown, d: T): T => (v && typeof v === "object" && !Array.isArray(v) ? (v as T) : d);
  return {
    v: 1,
    m: obj(c.m, f.m),
    s: obj(c.s, f.s),
    got: obj(c.got, f.got),
    at: obj(c.at, f.at),
    owed: Array.isArray(c.owed) ? c.owed.filter((o) => o && typeof o.id === "string" && (o.money > 0 || o.pass || !!o.look)) : [],
    looks: Array.isArray(c.looks) ? c.looks.filter((l) => typeof l === "string") : [],
    init: !!c.init,
    pts: Number.isFinite(c.pts) ? c.pts! : 0,
    sent: Number.isFinite(c.sent) ? c.sent! : 0,
    ...year,
  };
}

export interface Env {
  t: Targets;
  pistes: Map<string, boolean>;
  venues: Set<string>;
  summit: { x: number; z: number } | null;
  coop: Set<string>;
  aurora: number;
  remotes: number;
  square?: { x: number; z: number } | null;
  newYear?: NewYearNow;
}

export interface Grant {
  def: AchDef;
  tier: number;
  quiet: boolean;
}

interface Stamp {
  v: 1;
  seen: Record<string, number>;
  night?: { g: number; bars: string[] };
}
type SS = SimState & { achv?: Stamp; daily?: Stamp };

const nightStamp = (s: SimState): number => Math.floor((s.time - 360) / 1440);

/** The places the player has had a drink in since 06:00. */
export function drunkAt(s: SimState): readonly string[] {
  const night = (s as SS).achv?.night;
  return night && night.g === nightStamp(s) ? night.bars : [];
}
type ExtendedState = DeedState & {
  cabins?: { owned?: string[] };
  style?: { best: number };
  prog?: { xp?: Record<string, number> };
  wanted?: { arrests: number; level: number; phase?: string };
  happenings?: { ach?: string[]; kinds?: string[] };
  quests?: { total: number; done?: Record<string, number> };
};

const BY_METRIC = new Map<string, AchDef[]>();
for (const d of ACHIEVEMENTS) {
  const l = BY_METRIC.get(d.m);
  if (l) l.push(d);
  else BY_METRIC.set(d.m, [d]);
}
export const METRICS = new Set(BY_METRIC.keys());

export class AchEngine {
  private dirty = new Set<string>();
  unsaved = false;
  private st: SimState | null = null;
  private on = true;
  private seen: Record<string, number> = {};
  private counting = true;
  private prev = { mode: "", blackout: false, liftDrop: false, patrol: 0, plungeSeq: 0, air: 0, rockets: 0 };
  private keys: ReadonlySet<string> = METRICS;
  private stampKey: "achv" | "daily" = "achv";

  constructor(
    readonly c: CharAch,
    public targets: Targets,
    opt?: { keys?: ReadonlySet<string>; stamp?: "achv" | "daily" },
  ) {
    if (opt?.keys) this.keys = opt.keys;
    if (opt?.stamp) this.stampKey = opt.stamp;
    for (const k of METRICS) if (this.val(k) > 0) this.dirty.add(k);
  }

  val(k: string): number {
    const set = this.c.s[k];
    return set ? set.length : (this.c.m[k] ?? 0);
  }
  add(k: string, n: number): void {
    if (!this.on || !(n > 0) || !this.keys.has(k)) return;
    this.c.m[k] = (this.c.m[k] ?? 0) + n;
    this.changed(k);
  }
  max(k: string, v: number): void {
    if (!this.on || !Number.isFinite(v) || !this.keys.has(k) || v <= (this.c.m[k] ?? 0)) return;
    this.c.m[k] = v;
    this.changed(k);
  }
  flag(k: string): void {
    this.max(k, 1);
  }
  put(k: string, item: string): void {
    if (!this.on || !item || !this.keys.has(k)) return;
    const set = (this.c.s[k] ??= []);
    if (set.includes(item)) return;
    set.push(item);
    this.changed(k);
  }
  private changed(k: string): void {
    this.dirty.add(k);
    this.unsaved = true;
  }

  observe(s: SimState, dt: number, env: Env, count = true): void {
    this.on = count;
    const x = s as SS;
    const fresh = s !== this.st;
    const sx = x;
    const st0 = sx[this.stampKey];
    const stamp: Stamp = st0 && st0.v === 1 && st0.seen ? st0 : (sx[this.stampKey] = { v: 1, seen: {} });
    const seen = stamp.seen;
    const p = s.player;
    const a: ExtendedState = s;
    this.seen = seen;
    this.counting = count;
    if (fresh) {
      this.st = s;
      this.prev = {
        mode: p.mode,
        blackout: !!s.blackout,
        liftDrop: !!p.liftDrop,
        patrol: s.cooldown.patrol,
        plungeSeq: a.ice?.plungeSeq ?? 0,
        air: 0,
        rockets: s.seasonRockets ?? 0,
      };
    }
    this.observeMotion(s, env, fresh);
    this.observeNight(s, stamp, env);
    this.observeProgress(a, s, env);
    this.observeActivities(a, env);
    this.observeDrive(a, s.player, dt);
    this.observeWorld(s, env, dt);
    this.observeNewYear(s, env);
    this.on = true;
  }

  private observeMotion(s: SimState, env: Env, fresh: boolean): void {
    const p = s.player;
    const st = s.stats;
    const a: ExtendedState = s;
    const seen = this.seen;
    const pv = this.prev;
    const old = "dist" in seen;
    const dist = this.delta("dist", s.record.distanceSkied);
    if (dist > 0 && !old) this.add(st.xcSkis ? "km_xc" : "km_down", dist);
    else if (dist > 0 && dist < 2000) {
      if (p.butt) this.add("butt_m", dist);
      else if (st.xcSkis) this.add("km_xc", dist);
      else if (st.hasSkis) {
        this.add("km_down", dist);
        if (p.pisteId && env.pistes.get(p.pisteId)) this.add("black_m", dist);
      }
    }
    if (p.mode === "ski" && st.hasSkis && !st.xcSkis && !p.butt && p.speed > 3 && p.pisteId && env.pistes.has(p.pisteId)) {
      this.put("pistes", p.pisteId);
      if (env.newYear?.firstDay) this.flag("ny_run");
    }
    if (p.mode === "lift" && p.liftId) this.put("lifts", p.liftId);
    if (!fresh) {
      if (p.mode === "crashed" && pv.mode !== "crashed") this.add("crashes", 1);
      if (s.blackout && !pv.blackout) this.add("blackout", 1);
      if (p.liftDrop && !pv.liftDrop) this.add("liftdrop", 1);
      if (p.mode === "lift" && pv.mode !== "lift") this.add("lift_rides", 1);
      if (s.cooldown.patrol > pv.patrol + 5) this.flag("patrol");
      const ps = a.ice?.plungeSeq ?? 0;
      if (ps !== pv.plungeSeq && a.ice?.plungeHeavy) this.flag("sunk");
    }
    pv.mode = p.mode;
    pv.blackout = !!s.blackout;
    pv.liftDrop = !!p.liftDrop;
    pv.patrol = s.cooldown.patrol;
    pv.plungeSeq = a.ice?.plungeSeq ?? 0;
  }

  private observeNight(s: SimState, stamp: Stamp, env: Env): void {
    const p = s.player;
    const dr = this.delta("drinks", s.record.drinks);
    this.add("drinks", dr);
    const g = nightStamp(s);
    if (!stamp.night || stamp.night.g !== g) stamp.night = { g, bars: [] };
    if (dr > 0) {
      const v = s.interior ? s.interior.id.split(":")[0] : p.mode === "inside" ? p.venueId : null;
      if (v && !stamp.night.bars.includes(v)) stamp.night.bars.push(v);
      this.max("crawl", stamp.night.bars.length);
    }

    const vid = s.interior ? s.interior.id.split(":")[0] : p.mode === "inside" ? p.venueId : null;
    if (vid && env.venues.has(vid)) this.put("venues", vid);
  }

  private observeProgress(a: ExtendedState, s: SimState, env: Env): void {
    const st = s.stats;
    this.max("money", st.money);
    if (st.money < 1) this.flag("broke");
    this.max("day", Math.floor(s.time / 1440) + 1);
    if (a.style) this.max("combo", a.style.best);
    this.max("stamps", stampCount(s));
    if (a.prog?.xp) {
      let lo = Infinity;
      for (const k of SKILLS) lo = Math.min(lo, levelOf(a.prog.xp[k.id] ?? 0));
      if (Number.isFinite(lo)) this.max("skill_min", lo);
    }
    if (a.coat?.at) this.flag("coat");

    for (const id of (a.party?.ach ?? []) as string[]) {
      if (id === "contest" || id === "surf") this.flag(`party:${id}`);
      else if (id.startsWith("d10:")) this.flag("party:d10");
      else if (id.startsWith("s5:")) this.flag("party:s5");
      else if (id.startsWith("reg12:")) this.flag("party:reg12");
    }
    const hs = a.happenings;
    if (hs) {
      for (const id of (hs.ach ?? []) as string[]) this.flag(`hap:${id}`);
      for (const k of (hs.kinds ?? []) as string[]) this.put("hap_kinds", k);
    }
    for (const [k, n] of Object.entries(a.deeds ?? {})) this.add(`deed:${k}`, this.delta(`deed:${k}`, n));
    for (const id of a.cabins?.owned ?? []) this.put("cabins", id);
    this.add("nets", this.delta("nets", a.fishnet?.lifted));
    if (a.fishnet?.finds?.includes("photo")) this.flag("ring_back");
    const q = a.quests;
    if (q) {
      this.add("quests", this.delta("quests", q.total));
      if (q.done?.["__all"] !== undefined) this.flag("quest:__all");
      for (const id of Object.keys(q.done ?? {})) if (env.coop.has(id)) this.flag("coop");
    }
  }

  private observeActivities(a: ExtendedState, env: Env): void {
    this.add("shotski", this.delta("shotski", a.shotski?.rounds));
    const mg = a.minigames;
    if (mg) {
      this.add("fish", this.delta("fish", mg.caught));
      this.add("molkky", this.delta("molkky", mg.molkky?.won));
      for (const [sp, kg] of Object.entries((mg.best ?? {}) as Record<string, number>)) this.fishCaught(sp, kg);
      if (mg.pilkki && mg.auger) this.flag("fish_gear");
    }
    const b = a.brawl;
    if (b) {
      this.add("knockdowns", this.delta("kd", b.knockdowns));
      if (b.eject) this.flag("eject");
      if (Object.keys(b.bans ?? {}).length || Object.keys(b.barOut ?? {}).length) this.flag("banned");
    }
    const w = a.wanted;
    if (w) {
      this.add("arrests", this.delta("arrests", w.arrests));
      this.max("wanted", w.level);
      if (w.phase === "lost") this.flag("escaped");
    }
    const ice = a.ice;
    if (ice) {
      this.add("plunges", this.delta("plunges", ice.plunges));
      if (ice.rescue) this.flag("rescued");
    }
    const cr = a.crime;
    if (cr) {
      this.add("wallets", this.delta("wallets", cr.wallets));
      if ((cr.busk?.coins ?? 0) >= 1) this.flag("busk");
    }
    if ((a.pee?.lamps ?? 0) > 0) this.flag("pee_lamp");
    this.add("pee_n", this.delta("pee", a.pee?.n));
    const xc = a.xc;
    if (xc) {
      if (xc.pb) this.flag("xc_done");
      if ((xc.beatPappa ?? 0) > 0) this.flag("xc_pappa");
    }
    const tours = a.tours;
    if (tours) {
      for (const [k, n] of Object.entries((tours.done ?? {}) as Record<string, number>)) {
        const d = this.delta(`tour:${k}`, n);
        if (d > 0 || n > 0) {
          this.add(`tour:${k}`, d);
          this.put("tour_kinds", k);
        }
      }
      for (const m of (tours.memories ?? []) as string[]) this.flag(`mem:${m}`);
    }
  }

  private observeDrive(a: ExtendedState, p: SimState["player"], dt: number): void {
    const pv = this.prev;
    const dv = a.drive;
    if (dv) {
      if (dv.licenceBanDay > 0) this.flag("licence");
      if (dv.tow) this.flag("v_tow");
      if (dv.taxi?.phase === "riding") this.flag("taxi");
      if (dv.ride) this.flag("ride");
      const v = p.mode === "drive" && dv.current >= 0 ? dv.vehicles?.find((q) => q.id === dv.current) : null;
      if (v) {
        this.flag("drove");
        this.put("v_kinds", v.kind);
        this.flag(`v:${v.kind}`);
        if (v.flip) this.flag("v_flip");
        pv.air = v.air ? pv.air + dt : 0;
        if (pv.air >= 1) this.flag("v_air");
      } else pv.air = 0;
    }
  }

  private observeWorld(s: SimState, env: Env, dt: number): void {
    const p = s.player;
    const outdoors = !s.interior && p.mode !== "inside";
    if (outdoors && !s.blackout) {
      if (env.aurora >= 0.35) this.add("aurora_s", dt);
      const h = (((s.time % 1440) + 1440) % 1440) / 60;
      if (env.summit && (h >= 22 || h < 4) && Math.hypot(p.x - env.summit.x, p.z - env.summit.z) < 120) this.flag("summit_night");
    }

    if (env.remotes > 0) this.flag("mp");
  }

  private observeNewYear(s: SimState, env: Env): void {
    const ny = env.newYear;
    const rockets = s.seasonRockets ?? 0;
    const lit = rockets < this.prev.rockets;
    this.prev.rockets = rockets;
    if (keptTin(s)) this.flag("ny_tin");
    if (!ny) return;
    if (lit && ny.eve) this.flag("ny_rocket");
    if (!ny.season || !env.square || s.interior || s.player.mode === "inside") return;
    if (Math.hypot(s.player.x - env.square.x, s.player.z - env.square.z) > SQUARE_M) return;
    if (ny.yearTurns) this.flag("ny_real");
    if (ny.yearTurns || gameMidnight(s.time)) this.flag("ny_square");
  }

  private delta(k: string, cur: unknown): number {
    const v = typeof cur === "number" && Number.isFinite(cur) ? cur : 0;
    const was = this.seen[k] ?? 0;
    this.seen[k] = v;
    return this.counting && v > was ? v - was : 0;
  }

  seed(s: SimState, env: Env): void {
    for (const v of Object.keys(s.party?.regular ?? {})) if (env.venues.has(v)) this.put("venues", v);
  }

  private fishCaught(sp: string, kg: number): void {
    if (!/^[a-z]{2,16}$/.test(sp)) return;
    this.put("species", sp);
    this.flag(`fish:${sp}`);
    if (Number.isFinite(kg)) this.max("fish_kg", kg);
  }

  command(c: Command, s: SimState): void {
    const x = c;
    const inside = s.player.mode === "inside";
    if (x.type === "act" && inside) {
      if (x.action === "sauna" || x.action === "avanto" || x.action === "karaoke") this.add(x.action, 1);
      else if (x.action === "avantoWin") this.add("dare", 1);
      else if (x.action === "kippis" && s.stats.money >= 40) this.add("kippis", 1);
    } else if (x.type === "bargame" && x.outcome === "win") this.add(x.game === "darts" ? "darts" : "arm", 1);
    else if (x.type === "conga" && x.a === "end" && x.led) this.max("conga", Number(x.len));
    else if (x.type === "pike") this.add("pike", 1);
    else if (x.type === "minigame" && x.cmd?.a === "catch") this.fishCaught(String(x.cmd.sp), Number(x.cmd.kg));
    else if (x.type === "brawl" && x.cmd?.a === "landed" && x.cmd.deer && x.cmd.hit) this.flag(x.cmd.weapon ? "deer_throw" : "deer_punch");
  }

  report(board: string, value: number): void {
    const def = boardOf(board);
    if (!def || !(value >= def.min && value <= def.max)) return;
    this.add(`r:${board}`, 1);
    if (def.best === "max") this.max(`b:${board}`, value);
    if (board === "hunt.fur" || board === "hunt.bird" || board === "hunt.moose") this.add("hunt_legal", 1);
    else if (board === "town.conga") this.max("conga", value);
    else if (board === "fish.big") this.max("fish_kg", value);
  }

  feedStat(e: { k: string; day?: string; counts?: boolean; subject?: string | null; moments?: readonly string[]; n?: number; id?: number }): void {
    if (e.k === "post") {
      const counts = e.counts !== false;
      if (counts) this.add("fg_posts", 1);
      if (e.day) this.put("fg_days", e.day);
      if (e.subject && /^[a-z]{2,16}$/.test(e.subject)) {
        this.put("fg_animals", e.subject);
        if (e.subject === "reindeer") this.flag("fg_deer");
      }
      for (const m of e.moments ?? []) {
        if (!/^[a-z]{2,16}$/.test(m)) continue;
        this.put("fg_moments", m);
        this.flag(`fg_${m}`);
        if (m === "bear") this.put("fg_animals", m);
        if (m === "mate" && counts) this.add("fg_mates", 1);
      }
    } else if (e.k === "best") this.max("fg_best", Number(e.n));
    else if (e.k === "likeIn") this.add("fg_likes_in", 1);
    else if (e.k === "liked" && Number.isInteger(e.id)) this.put("fg_liked", String(e.id));
  }

  evaluate(quiet = false): Grant[] {
    const out: Grant[] = [];
    for (let pass = 0; pass < 2 && this.dirty.size; pass++) {
      const keys = [...this.dirty];
      this.dirty.clear();
      for (const k of keys)
        for (const d of BY_METRIC.get(k) ?? []) {
          const v = this.val(k);
          let reached = 0;
          while (reached < d.n.length && v >= need(d, reached, this.targets)) reached++;
          const had = this.c.got[d.id] ?? 0;
          for (let t = had; t < reached; t++) {
            this.grantTier(d, t);
            out.push({ def: d, tier: t, quiet: quiet || !!d.echo });
          }
        }
      if (out.length) {
        this.c.m.earned = this.earnedCount();
        this.dirty.add("earned");
      }
    }
    return out;
  }

  private grantTier(d: AchDef, t: number): void {
    this.c.got[d.id] = t + 1;
    this.c.at[d.id] = Date.now();
    this.c.pts += d.pts[t] ?? 0;
    const r: Reward = d.rw[t] ?? {};
    if (r.money || r.pass || r.look) this.c.owed.push({ id: d.id, tier: t, money: r.money ?? 0, pass: !!r.pass, look: r.look ?? "" });
  }

  earnedCount(): number {
    let n = 0;
    for (const d of ACHIEVEMENTS) n += Math.min(d.n.length, this.c.got[d.id] ?? 0);
    return n;
  }

  claim(o: Owed, host: { money: (n: number) => void; pass: () => boolean; look: (id: string) => void }): { money: number; pass: boolean; look: string } {
    const got = { money: 0, pass: false, look: "" };
    if (!this.c.owed.includes(o)) return got;
    if (o.money > 0) {
      host.money(o.money);
      got.money = o.money;
      o.money = 0;
    }
    if (o.pass && host.pass()) {
      o.pass = false;
      got.pass = true;
    }
    if (o.look) {
      host.look(o.look);
      if (!this.c.looks.includes(o.look)) this.c.looks.push(o.look);
      got.look = o.look;
      o.look = "";
    }
    if (!o.money && !o.pass && !o.look) this.c.owed.splice(this.c.owed.indexOf(o), 1);
    return got;
  }
}
