/**
 * (achv) The achievement engine: turns what the game already keeps (SimState counters, commands on the queue,
 * reportScore() results, the toast stream) into per-character metrics, and metrics into earned tiers and owed rewards.
 * Plain TS: no DOM, no three.js, so it runs in a Node test with synthetic states and events.
 *
 * Cheap by construction: observe() is called a few times a second (the glue throttles it) and only reads scalars
 * and a handful of short arrays; events (commands, reports, toasts) are pushed in as they happen. Only achievements
 * whose metric changed are re-checked.
 *
 * Counting rules (deterministic, idempotent):
 *   - per-trip counters (s.record.drinks, s.minigames.caught, …) are counted by delta against a snapshot stored IN
 *     the SimState (`s.achv.seen`), so the snapshot is saved together with the counters it describes: a reload never
 *     counts the same drink twice, and a new trip (counters back at 0) simply starts a new snapshot.
 *   - a save made before achievements existed has no snapshot: its counters are counted from 0 (existing progress is
 *     derived), and the first evaluation of a character is quiet (granted, rewards owed, no toasts).
 *   - a tier is granted once per character: `got[id]` only ever goes up.
 *
 * Where each metric comes from (keys used by catalogue.ts):
 *   km_down / km_xc / butt_m / black_m   s.record.distanceSkied delta, split by downhill / XC skis / on your backside / on a black piste
 *   pistes, lifts, venues (sets)         s.player.pisteId (downhill, moving) / liftId while riding / interior id or venueId
 *   crashes, blackout, liftdrop, patrol  transitions: mode → "crashed", s.blackout appears, p.liftDrop appears, cooldown.patrol jumps up
 *   drinks, crawl                        s.record.drinks delta; venues drunk at per 06:00–06:00 night (stamp in s.achv.night)
 *   combo                                s.style.best (trick chain)
 *   party:*  hap:*  hap_kinds            s.party.ach (contest, surf, d10:*, s5:*, reg12:*) · s.happenings.ach / .kinds
 *   quests, quest:__all, coop            s.quests.total delta / done["__all"] / a co-op quest id in done
 *   shotski, fish, molkky, knockdowns,   s.shotski.rounds · s.minigames.caught / .molkky.won · s.brawl.knockdowns ·
 *   arrests, plunges, wallets            s.wanted.arrests · s.ice.plunges · s.crime.wallets (all deltas)
 *   fish_kg, species, fish:<sp>,         s.minigames.best (+ "catch" commands) · pilkki && auger
 *   fish_gear
 *   xc_done, xc_pappa                    s.xc.pb set · s.xc.beatPappa > 0
 *   tour:<id>, tour_kinds, mem:<key>     s.tours.done deltas · s.tours.memories
 *   drove, v_kinds, v:<kind>, v_flip,    the vehicle you drive (s.drive.current): kind, .flip, airborne time; s.drive.tow,
 *   v_air, v_tow, taxi, ride, licence    taxi phase "riding", s.drive.ride, licenceBanDay > 0
 *   putka, eject, banned, wanted,        s.brawl.putka / .eject / .bans / .barOut · s.wanted.level / phase "lost"
 *   escaped
 *   rescued, sunk                        s.ice.rescue · s.ice.plungeSeq with plungeHeavy (a vehicle went in)
 *   busk, pee_lamp, money, broke, day,   s.crime.busk.coins · s.pee.lamps · s.stats.money · game day · skill levels
 *   skill_min, coat                      (s.prog, src/sim/progress.ts) · s.coat.at
 *   aurora_s, summit_night               outdoors with weather.aurora ≥ 0.35 (s) · on the summit 22:00–04:00 (Env)
 *   packs_opened, cards, pickups         the bufo card store (Env.cards): pulls / 3, different cards, hidden packs found
 *   mp                                   another player in the room (Env.remotes)
 *   sauna, avanto, karaoke, kippis,      commands: act sauna / avanto / karaoke / kippis (inside, as the sim requires),
 *   darts, arm, conga, deer_throw,       bargame win, conga end (led, len), brawl "landed" on a reindeer (thrown /
 *   deer_punch                           punched)
 *   b:<board>, r:<board>, hunt_legal     reportScore(): best value per board, count of reports; hunt.fur / hunt.bird
 *   t:bus, t:groomer, t:pvp_car,         toast text from src/drive/impacts.ts TRAFFIC_TEXT / remote car hits and
 *   t:ping, t:together                   src/events/index.ts (ping sent online, "Party's better together")
 *   earned                               tiers earned so far (Trophy Cabinet)
 *   lift_rides, pee_n                    (daily) lift rides started (mode → "lift") · s.pee.n delta; kept only by an engine
 *                                        whose key set lists them (src/daily runs one with its own keys and stamp s.daily)
 */
import type { Command, SimState } from "../sim/types";
import { levelOf, SKILLS } from "../sim/progress";
import { boardOf } from "../scores/boards";
import { ACHIEVEMENTS, need, type AchDef, type Reward, type Targets } from "./catalogue";

/** one unclaimed reward (what is left of it: a full pack bag keeps the packs waiting) */
export interface Owed {
  id: string;
  tier: number;
  packs: number;
  money: number;
  pass: boolean;
  look: string;
}

/** what is kept per character (src/achievements/store.ts) */
export interface CharAch {
  v: 1;
  /** metric values */
  m: Record<string, number>;
  /** set metrics (their size is the metric) */
  s: Record<string, string[]>;
  /** achievement id -> tiers earned */
  got: Record<string, number>;
  /** achievement id -> Date.now() of the last tier */
  at: Record<string, number>;
  owed: Owed[];
  /** outfits handed over (re-applied to every trip's unlocked list) */
  looks: string[];
  /** the first (quiet) evaluation has run */
  init: boolean;
  /** points earned / last reported to the leaderboard */
  pts: number;
  sent: number;
}

export function freshChar(): CharAch {
  return { v: 1, m: {}, s: {}, got: {}, at: {}, owed: [], looks: [], init: false, pts: 0, sent: 0 };
}

export function cleanChar(x: unknown): CharAch {
  const c = (x && typeof x === "object" ? x : {}) as Partial<CharAch>;
  const f = freshChar();
  const obj = <T>(v: unknown, d: T): T => (v && typeof v === "object" && !Array.isArray(v) ? (v as T) : d);
  return {
    v: 1,
    m: obj(c.m, f.m),
    s: obj(c.s, f.s),
    got: obj(c.got, f.got),
    at: obj(c.at, f.at),
    owed: Array.isArray(c.owed) ? c.owed.filter((o) => o && typeof o.id === "string") : [],
    looks: Array.isArray(c.looks) ? c.looks.filter((l) => typeof l === "string") : [],
    init: !!c.init,
    pts: Number.isFinite(c.pts) ? c.pts! : 0,
    sent: Number.isFinite(c.sent) ? c.sent! : 0,
  };
}

/** Per-frame facts that aren't in SimState (filled by the glue from the world, weather, net and the card store). */
export interface Env {
  t: Targets;
  /** downhill piste id -> is it black (advanced / expert) */
  pistes: Map<string, boolean>;
  /** venue ids of the world (an interior id's first part must be one of these) */
  venues: Set<string>;
  summit: { x: number; z: number } | null;
  /** co-op quest ids */
  coop: Set<string>;
  /** visible aurora 0..1 (src/render/weather.ts) */
  aurora: number;
  /** other players in the room */
  remotes: number;
  /** the character's bufo collection (null: cards switched off) */
  cards: { opened: number; distinct: number; pickups: number; ven: string[] } | null;
}

/** a tier just earned */
export interface Grant {
  def: AchDef;
  tier: number;
  quiet: boolean;
}

interface Stamp {
  v: 1;
  /** counter values already counted */
  seen: Record<string, number>;
  /** venues drunk at in the party night g (06:00 to 06:00) */
  night?: { g: number; bars: string[] };
}
type SS = SimState & { achv?: Stamp };
// biome-ignore lint/suspicious/noExplicitAny: a loose view of state objects whose metric fields are looked up by name
type Any = Record<string, unknown> & { [k: string]: any };

const BY_METRIC = new Map<string, AchDef[]>();
for (const d of ACHIEVEMENTS) {
  const l = BY_METRIC.get(d.m);
  if (l) l.push(d);
  else BY_METRIC.set(d.m, [d]);
}
/** metric keys the catalogue listens to (others are not even kept) */
export const METRICS = new Set(BY_METRIC.keys());

/** toast text -> metric (the texts live in src/drive/impacts.ts and src/events/index.ts; tests check they still exist) */
export const TOAST_KEYS: [string, string][] = [
  ["You got hit by the ski bus", "t:bus"],
  ["You're now corduroy", "t:groomer"],
  [" ran you over!", "t:pvp_car"],
  ["Ping sent", "t:ping"],
  ["Party's better together", "t:together"],
];

export class AchEngine {
  private dirty = new Set<string>();
  private st: SimState | null = null;
  /** false while observing without counting (debug session): metrics stay as they are */
  private on = true;
  /** transition trackers for the attached state (not saved: re-read on attach, never counted then) */
  private prev = { mode: "", blackout: false, liftDrop: false, patrol: 0, plungeSeq: 0, air: 0 };
  /** (daily) metric keys this engine keeps (default: the catalogue's) and the SimState field its snapshot lives in */
  private keys: ReadonlySet<string> = METRICS;
  private stampKey = "achv";

  constructor(
    readonly c: CharAch,
    public targets: Targets,
    opt?: { keys?: ReadonlySet<string>; stamp?: string }, // (daily) src/daily runs its own engine: its own keys, its own snapshot (s.daily)
  ) {
    if (opt?.keys) this.keys = opt.keys; // (daily)
    if (opt?.stamp) this.stampKey = opt.stamp; // (daily)
    // tiers whose world count resolved later (or changed) are re-checked once
    for (const k of METRICS) if (this.val(k) > 0) this.dirty.add(k);
  }

  // ------------------------------------------------------------------ metrics

  val(k: string): number {
    const set = this.c.s[k];
    return set ? set.length : (this.c.m[k] ?? 0);
  }
  add(k: string, n: number): void {
    if (!this.on || !(n > 0) || !this.keys.has(k)) return; // (daily) this.keys
    this.c.m[k] = (this.c.m[k] ?? 0) + n;
    this.dirty.add(k);
  }
  max(k: string, v: number): void {
    if (!this.on || !Number.isFinite(v) || !this.keys.has(k) || v <= (this.c.m[k] ?? 0)) return; // (daily) this.keys
    this.c.m[k] = v;
    this.dirty.add(k);
  }
  flag(k: string): void {
    this.max(k, 1);
  }
  put(k: string, item: string): void {
    if (!this.on || !item || !this.keys.has(k)) return; // (daily) this.keys
    const set = (this.c.s[k] ??= []);
    if (set.includes(item)) return;
    set.push(item);
    this.dirty.add(k);
  }

  // ------------------------------------------------------------------ state

  /**
   * Read the state. dt = seconds since the last call. count = false: a debug session (or the title screen): keep the
   * snapshot current but count nothing.
   */
  observe(s: SimState, dt: number, env: Env, count = true): void {
    this.on = count;
    const x = s as SS;
    const fresh = s !== this.st;
    const sx = x as unknown as Record<string, Stamp | undefined>; // (daily) the snapshot's field: s.achv, or s.daily for src/daily
    const st0 = sx[this.stampKey];
    const stamp: Stamp = st0 && st0.v === 1 && st0.seen ? st0 : (sx[this.stampKey] = { v: 1, seen: {} });
    const seen = stamp.seen;
    const p = s.player;
    const st = s.stats;
    const a = s as unknown as Any;
    const delta = (k: string, cur: unknown): number => {
      const v = typeof cur === "number" && Number.isFinite(cur) ? cur : 0;
      const was = seen[k] ?? 0;
      seen[k] = v;
      return count && v > was ? v - was : 0;
    };
    if (fresh) {
      this.st = s;
      this.prev = {
        mode: p.mode,
        blackout: !!s.blackout,
        liftDrop: !!p.liftDrop,
        patrol: s.cooldown.patrol,
        plungeSeq: a.ice?.plungeSeq ?? 0,
        air: 0,
      };
    }
    const pv = this.prev;
    const outdoors = !s.interior && p.mode !== "inside";

    // ---- distance, split by what is under you
    const old = "dist" in seen; // a save from before achievements: its whole distance counts once
    const dist = delta("dist", s.record.distanceSkied);
    if (dist > 0 && !old)
      this.add(st.xcSkis ? "km_xc" : "km_down", dist); // an old save: what kind of skis is unknown, most of it was downhill
    else if (dist > 0 && dist < 2000) {
      if (p.butt) this.add("butt_m", dist);
      else if (st.xcSkis) this.add("km_xc", dist);
      else if (st.hasSkis) {
        this.add("km_down", dist);
        if (p.pisteId && env.pistes.get(p.pisteId)) this.add("black_m", dist);
      }
    }
    if (p.mode === "ski" && st.hasSkis && !st.xcSkis && !p.butt && p.speed > 3 && p.pisteId && env.pistes.has(p.pisteId)) this.put("pistes", p.pisteId);
    if (p.mode === "lift" && p.liftId) this.put("lifts", p.liftId);

    // ---- transitions
    if (!fresh) {
      if (p.mode === "crashed" && pv.mode !== "crashed") this.add("crashes", 1);
      if (s.blackout && !pv.blackout) this.add("blackout", 1);
      if (p.liftDrop && !pv.liftDrop) this.add("liftdrop", 1);
      if (p.mode === "lift" && pv.mode !== "lift") this.add("lift_rides", 1); // (daily) lift rides started
      if (s.cooldown.patrol > pv.patrol + 5) this.flag("patrol");
      const ps = a.ice?.plungeSeq ?? 0;
      if (ps !== pv.plungeSeq && a.ice?.plungeHeavy) this.flag("sunk");
    }
    pv.mode = p.mode;
    pv.blackout = !!s.blackout;
    pv.liftDrop = !!p.liftDrop;
    pv.patrol = s.cooldown.patrol;
    pv.plungeSeq = a.ice?.plungeSeq ?? 0;

    // ---- drinks and the night's bar crawl
    const dr = delta("drinks", s.record.drinks);
    this.add("drinks", dr);
    const g = Math.floor((s.time - 360) / 1440);
    if (!stamp.night || stamp.night.g !== g) stamp.night = { g, bars: [] };
    if (dr > 0) {
      const v = s.interior ? s.interior.id.split(":")[0] : p.mode === "inside" ? p.venueId : null;
      if (v && !stamp.night.bars.includes(v)) stamp.night.bars.push(v);
      this.max("crawl", stamp.night.bars.length);
    }

    // ---- venues
    const vid = s.interior ? s.interior.id.split(":")[0] : p.mode === "inside" ? p.venueId : null;
    if (vid && env.venues.has(vid)) this.put("venues", vid);

    // ---- absolute values (max-type: safe to read at any time)
    this.max("money", st.money);
    if (st.money < 1) this.flag("broke");
    this.max("day", Math.floor(s.time / 1440) + 1);
    if (a.style) this.max("combo", a.style.best);
    if (a.prog?.xp) {
      let lo = Infinity;
      for (const k of SKILLS) lo = Math.min(lo, levelOf(a.prog.xp[k.id] ?? 0));
      if (Number.isFinite(lo)) this.max("skill_min", lo);
    }
    if (a.coat?.at) this.flag("coat");

    // ---- party / happenings / quests (the game's own one-off moments)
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
    const q = a.quests;
    if (q) {
      this.add("quests", delta("quests", q.total));
      if (q.done?.["__all"] !== undefined) this.flag("quest:__all");
      for (const id of Object.keys(q.done ?? {})) if (env.coop.has(id)) this.flag("coop");
    }

    // ---- counters of the other systems
    this.add("shotski", delta("shotski", a.shotski?.rounds));
    const mg = a.minigames;
    if (mg) {
      this.add("fish", delta("fish", mg.caught));
      this.add("molkky", delta("molkky", mg.molkky?.won));
      for (const [sp, kg] of Object.entries((mg.best ?? {}) as Record<string, number>)) this.fishCaught(sp, kg);
      if (mg.pilkki && mg.auger) this.flag("fish_gear");
    }
    const b = a.brawl;
    if (b) {
      this.add("knockdowns", delta("kd", b.knockdowns));
      if (b.putka) this.flag("putka");
      if (b.eject) this.flag("eject");
      if (Object.keys(b.bans ?? {}).length || Object.keys(b.barOut ?? {}).length) this.flag("banned");
    }
    const w = a.wanted;
    if (w) {
      this.add("arrests", delta("arrests", w.arrests));
      this.max("wanted", w.level);
      if (w.phase === "lost") this.flag("escaped");
    }
    const ice = a.ice;
    if (ice) {
      this.add("plunges", delta("plunges", ice.plunges));
      if (ice.rescue) this.flag("rescued");
    }
    const cr = a.crime;
    if (cr) {
      this.add("wallets", delta("wallets", cr.wallets));
      if ((cr.busk?.coins ?? 0) >= 1) this.flag("busk");
    }
    if ((a.pee?.lamps ?? 0) > 0) this.flag("pee_lamp");
    this.add("pee_n", delta("pee", a.pee?.n)); // (daily) pees (s.pee.n, lifetime counter)
    const xc = a.xc;
    if (xc) {
      if (xc.pb) this.flag("xc_done");
      if ((xc.beatPappa ?? 0) > 0) this.flag("xc_pappa");
    }
    const tours = a.tours;
    if (tours) {
      for (const [k, n] of Object.entries((tours.done ?? {}) as Record<string, number>)) {
        const d = delta(`tour:${k}`, n);
        if (d > 0 || n > 0) {
          this.add(`tour:${k}`, d);
          this.put("tour_kinds", k);
        }
      }
      for (const m of (tours.memories ?? []) as string[]) this.flag(`mem:${m}`);
    }

    // ---- vehicles
    const dv = a.drive;
    if (dv) {
      if (dv.licenceBanDay > 0) this.flag("licence");
      if (dv.tow) this.flag("v_tow");
      if (dv.taxi?.phase === "riding") this.flag("taxi");
      if (dv.ride) this.flag("ride");
      const v = p.mode === "drive" && dv.current >= 0 ? ((dv.vehicles ?? []) as Any[]).find((q) => q.id === dv.current) : null;
      if (v) {
        this.flag("drove");
        this.put("v_kinds", v.kind);
        this.flag(`v:${v.kind}`);
        if (v.flip) this.flag("v_flip");
        pv.air = v.air ? pv.air + dt : 0;
        if (pv.air >= 1) this.flag("v_air");
      } else pv.air = 0;
    }

    // ---- outdoors: the sky and the summit
    if (outdoors && !s.blackout) {
      if (env.aurora >= 0.35) this.add("aurora_s", dt);
      const h = (((s.time % 1440) + 1440) % 1440) / 60;
      if (env.summit && (h >= 22 || h < 4) && Math.hypot(p.x - env.summit.x, p.z - env.summit.z) < 120) this.flag("summit_night");
    }

    // ---- the world outside the sim
    if (env.remotes > 0) this.flag("mp");
    if (env.cards) {
      this.max("packs_opened", env.cards.opened);
      this.max("cards", env.cards.distinct);
      this.max("pickups", env.cards.pickups);
    }
    this.on = true;
  }

  /** first evaluation of a character: what can be derived from elsewhere (venues the card store saw, bars drunk at) */
  seed(s: SimState, env: Env): void {
    for (const v of env.cards?.ven ?? []) if (env.venues.has(v)) this.put("venues", v);
    for (const v of Object.keys(((s as unknown as Any).party?.regular ?? {}) as Record<string, number>)) if (env.venues.has(v)) this.put("venues", v);
  }

  private fishCaught(sp: string, kg: number): void {
    if (!/^[a-z]{2,16}$/.test(sp)) return;
    this.put("species", sp);
    this.flag(`fish:${sp}`);
    if (Number.isFinite(kg)) this.max("fish_kg", kg);
  }

  // ------------------------------------------------------------------ events

  /** a command going onto the sim queue (s = the state it will run on) */
  command(c: Command, s: SimState): void {
    const x = c as unknown as Any;
    const inside = s.player.mode === "inside";
    if (x.type === "act" && inside) {
      if (x.action === "sauna" || x.action === "avanto" || x.action === "karaoke") this.add(x.action, 1);
      else if (x.action === "kippis" && s.stats.money >= 40) this.add("kippis", 1);
    } else if (x.type === "bargame" && x.outcome === "win") this.add(x.game === "darts" ? "darts" : "arm", 1);
    else if (x.type === "conga" && x.a === "end" && x.led) this.max("conga", Number(x.len));
    else if (x.type === "minigame" && x.cmd?.a === "catch") this.fishCaught(String(x.cmd.sp), Number(x.cmd.kg));
    else if (x.type === "brawl" && x.cmd?.a === "landed" && x.cmd.deer && x.cmd.hit) this.flag(x.cmd.weapon ? "deer_throw" : "deer_punch");
  }

  /** a reportScore() result */
  report(board: string, value: number): void {
    const def = boardOf(board);
    if (!def || !(value >= def.min && value <= def.max)) return;
    this.add(`r:${board}`, 1);
    if (def.best === "max") this.max(`b:${board}`, value);
    if (board === "hunt.fur" || board === "hunt.bird") this.add("hunt_legal", 1);
    else if (board === "town.conga") this.max("conga", value);
    else if (board === "fish.big") this.max("fish_kg", value);
  }

  /**
   * (frosta) a Frostagram event (src/player/frostafeed.ts FeedStat; counted and de-spammed there):
   *   fg_posts / fg_days / fg_animals / fg_deer   a counted post · its UTC day · a forest animal / reindeer in frame
   *   fg_best                                      most likes from other people on one of my posts
   *   fg_likes_in · fg_liked                       a like from somebody else · other people's posts I liked (ids)
   */
  feedStat(e: { k: string; day?: string; subject?: string | null; n?: number; id?: number }): void {
    if (e.k === "post") {
      this.add("fg_posts", 1);
      if (e.day) this.put("fg_days", e.day);
      if (e.subject && /^[a-z]{2,16}$/.test(e.subject)) {
        this.put("fg_animals", e.subject);
        if (e.subject === "reindeer") this.flag("fg_deer");
      }
    } else if (e.k === "best") this.max("fg_best", Number(e.n));
    else if (e.k === "likeIn") this.add("fg_likes_in", 1);
    else if (e.k === "liked" && Number.isInteger(e.id)) this.put("fg_liked", String(e.id));
  }

  /** a toast the game showed */
  toast(text: string): void {
    for (const [k, m] of TOAST_KEYS) if (text.includes(k)) this.flag(m);
  }

  // ------------------------------------------------------------------ evaluation

  /** Check the achievements whose metric changed. quiet: grant without toasts (first run with existing progress). */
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
        this.c.m.earned = this.earnedCount(); // Trophy Cabinet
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
    if (r.packs || r.money || r.pass || r.look)
      this.c.owed.push({ id: d.id, tier: t, packs: r.packs ?? 0, money: r.money ?? 0, pass: !!r.pass, look: r.look ?? "" });
  }

  earnedCount(): number {
    let n = 0;
    for (const d of ACHIEVEMENTS) n += Math.min(d.n.length, this.c.got[d.id] ?? 0);
    return n;
  }

  // ------------------------------------------------------------------ rewards

  /**
   * Hand over what an owed reward can give now. host.packs(n) returns how many packs fit; pass() false = you already
   * hold one (it waits). Returns what was given; the entry is removed once empty.
   */
  claim(
    o: Owed,
    host: { packs: (n: number) => number; money: (n: number) => void; pass: () => boolean; look: (id: string) => void },
  ): { packs: number; money: number; pass: boolean; look: string } {
    const got = { packs: 0, money: 0, pass: false, look: "" };
    if (!this.c.owed.includes(o)) return got;
    if (o.money > 0) {
      host.money(o.money);
      got.money = o.money;
      o.money = 0;
    }
    if (o.packs > 0) {
      const n = Math.max(0, Math.min(o.packs, host.packs(o.packs)));
      o.packs -= n;
      got.packs = n;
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
    if (!o.packs && !o.money && !o.pass && !o.look) this.c.owed.splice(this.c.owed.indexOf(o), 1);
    return got;
  }
}
