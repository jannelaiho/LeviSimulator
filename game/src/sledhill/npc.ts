/**
 * (sled) The people on the sled hill: kids and tourists who walk up (the path or the magic carpet), queue at the
 * gates, ride down with varied skill (some steer, some brake, most do neither), stop in the run-out at the worst
 * moment, get up slowly, fetch their sled and go again. Busy by day, fewer in the floodlit evening, empty at night
 * (shared world clock through Ctx.hour). Drawn into the shared NPC batch through NpcSystem.extras, sleds from the
 * hill's own instanced pool.
 *
 * Collisions happen on their own: riders bounce off each other (tubes) or both go over (toboggans), riders plough
 * into whoever stands in the run-out, empty sleds slide on and knock people over. Falls use the shared brawl
 * ragdoll (NpcSystem.launch) with no "after" grudge, so everyone dusts off and carries on. The run-out clears itself:
 * nobody sits longer than ~12 s, everyone walks out to the side, sleds nobody owns go back to the rack when unseen.
 */
import * as THREE from "three";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body, Ctx } from "../npc/common";
import { lodFor, spawnHidden, unseen } from "../npc/common";
import { makeLook } from "../npc/look";
import { newPose, type Look } from "../npc/rig";
import { Rng } from "../npc/rng";
import { idlePose, stridePhase, walkPose } from "../npc/anim";
import { BUDGET } from "../render/budget";
import { audio } from "../audio";
import { wx } from "../weather/state"; // (sled2) fewer out in a blizzard
import { bounceSleds, groundAt, newCtl, newEvents, newSled, stepSled, TOBOGGAN, TUBE, angDiff, type Sled, type SledCtl, type SledEvents } from "./physics";
import { CARPET, GATE_S, LANES, PATH_U, RUNOUT_U0, sOf, toWorld, TRAP_S, uOf, YAW_DOWN, D, laneAt } from "./site";
import { riderPose, towPose, SEAT_Y } from "./pose";
import { TOBOGGAN_COLORS, TUBE_COLORS, groundTilt, type SledPool } from "./models";

type St = "walk" | "carpet" | "queue" | "gate" | "ride" | "sit" | "fetch" | "leave" | "passenger";

export interface Sledder extends Body {
  on: boolean;
  st: St;
  look: Look;
  kid: boolean;
  sled: Sled;
  color: THREE.Color;
  ctl: SledCtl;
  /** 0..1: steering and braking */
  skill: number;
  /** 0..1: how long they wait for the lane below to clear */
  patience: number;
  /** 0..1: how long they sit in the run-out afterwards */
  slow: number;
  lane: number;
  t: number;
  runs: number;
  /** the sled is with them (towed / sat on); false = it's loose somewhere */
  has: boolean;
  /** route waypoints (world x / z) */
  route: { x: number; z: number }[];
  ri: number;
  /** walk-cycle phase */
  ph: number;
  wsp: number;
  /** towed-sled trailing point */
  tx: number;
  tz: number;
  sayT: number;
  stillT: number;
  /** race: hold at the gate until released, time from the start */
  race: { go: boolean; t: number; done: boolean } | null;
  trapped: boolean;
  seed: number;
  /** last thing that knocked them over (for the reaction line) */
  name: string;
}

/** A sled nobody sits on: slides on by itself, then waits for its owner (or goes back to the rack). */
export interface LooseSled {
  sled: Sled;
  color: THREE.Color;
  owner: Sledder | null;
  /** "player" = the local player's (src/sledhill/index.ts owns it) */
  mine: boolean;
  t: number;
  still: number;
  ctl: SledCtl;
}

const KID_LAUGH = ["AGAIN! AGAIN!", "Hahahaha!", "Did you see that?!", "Best. Day. EVER.", "Wheeeee!", "Äiti, katso! (Mum, look!)"];
const KID_HIT = ["Hey! My sled!", "OWWW… that was AWESOME.", "You did that on purpose!", "Not fair!", "Mummy, he bumped me!"];
const ADULT_HIT = ["Watch it!", "My back…", "Perkele!", "Who's steering that thing?!", "I'm too old for this.", "My coffee!!"];
const ADULT_LAUGH = ["Ha! Okay, that was fun.", "Again? …fine, ONE more.", "I haven't done this since 1987.", "My knees disagree."];
const SPILL = ["WHOAAA—", "Aaaah!", "*flump*", "Nooo—", "Weeee— oof."];
const SIT = ["Ow.", "…I'm fine.", "Give me a minute.", "Where's my hat?", "Hehe."];
const QUEUE = ["Hurry UP!", "My turn next!", "Go GO GO!", "Is it my turn?", "It's cold, can we go?"];
const FIRST = ["Aino", "Eetu", "Onni", "Venla", "Leevi", "Siiri", "Elias", "Lumi"];

const POSE = newPose();
const EV: SledEvents = newEvents();
const V = new THREE.Vector3();
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** crowd on the hill by game hour (0..1): busy by day, floodlit evening, closed at night */
export function hillLife(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h < 9 || h >= 21.5) return 0;
  if (h < 10) return (h - 9) * 0.8;
  if (h < 15.5) return 1;
  if (h < 17) return 0.8;
  if (h < 20) return 0.55;
  return 0.25;
}
/** floodlights on (evening sledging) */
export const hillLit = (hour: number): boolean => {
  const h = ((hour % 24) + 24) % 24;
  return h >= 14.5 && h < 21.75;
};

export interface SledNpcHooks {
  /** a rider (NPC) crossed the speed trap */
  onTrap?: (kmh: number, who: string) => void;
  /** a racer finished: time s from GO to the trap */
  onRaceTime?: (s: Sledder, t: number) => void;
}

export class SledNpcs {
  readonly list: Sledder[] = [];
  readonly loose: LooseSled[] = [];
  private rng = new Rng(4711);
  private spawnT = 0;
  private time = 0;
  /** last rider launched per lane: [s position getter, time] */
  private lastGo: { who: Sledder | null; t: number }[] = LANES.map(() => ({ who: null, t: -99 }));
  /** (sled2) the next time anyone may push off (both lanes): starts spread out instead of bunched */
  private nextGo = 0;
  /** (sled2) mean seconds between starts, from the crowd size (set each frame) */
  private spacing = 10;
  /** set by the glue: the player's position / sled for the queue logic */
  player = { x: 0, z: 0, riding: false, onLane: -1 };
  hooks: SledNpcHooks = {};
  /** counters for tests */
  readonly stats = { spawned: 0, runs: 0, spills: 0, pileups: 0, trap: 0, racked: 0, maxRunout: 0, jamT: 0 };
  /** NPC bodies near the hill on foot (for the player / impacts), rebuilt each frame */
  readonly active: Sledder[] = [];
  maxN: number;
  /** the last frame's NPC context (the glue's calls between frames use it) */
  ctx: Ctx | null = null;
  /** the passenger's ride (set by the glue each frame): sled kind, speed, lean of the driver's sled */
  passengerRide = { kind: 0 as 0 | 1, speed: 0, lean: 0, brake: 0 };

  constructor(
    private world: World,
    private npcs: NpcSystem,
    private pool: SledPool,
  ) {
    this.maxN = BUDGET.on ? 11 : 15; // (sled2) low tier was 8 (~6 on the hill: a run every ~20 s); NPCs off-screen are cheap
    for (let i = 0; i < this.maxN + 2; i++) this.list.push(this.make());
  }

  private make(): Sledder {
    const kid = this.rng.chance(0.62);
    const look = makeLook(this.rng, kid ? "kid" : "ski");
    const kind = this.rng.chance(kid ? 0.55 : 0.45) ? TUBE : TOBOGGAN;
    return {
      on: false,
      st: "walk",
      look,
      kid,
      sled: newSled(kind, 0, 0, 0, YAW_DOWN),
      color: kind === TUBE ? this.rng.pick(TUBE_COLORS) : this.rng.pick(TOBOGGAN_COLORS),
      ctl: newCtl(),
      skill: 0,
      patience: 0.5,
      slow: 0.5,
      lane: 0,
      t: 0,
      runs: 0,
      has: true,
      route: [],
      ri: 0,
      ph: 0,
      wsp: 0,
      tx: 0,
      tz: 0,
      sayT: 3,
      stillT: 0,
      race: null,
      trapped: false,
      seed: this.rng.next(),
      name: "",
      yaw: 0,
      x: 0,
      y: 0,
      z: 0,
      r: kid ? 0.26 : 0.32,
      h: kid ? 1.3 : 1.8,
      role: kid ? "kid" : "tourist",
      kind: kid ? "kid" : "person",
      fight: null,
    };
  }

  /** (re)dress a slot as a new visitor */
  private dress(n: Sledder): void {
    const r = this.rng;
    n.kid = r.chance(0.62);
    n.look = makeLook(r, n.kid ? "kid" : "ski");
    n.kind = n.kid ? "kid" : "person";
    n.role = n.kid ? "kid" : "tourist";
    n.r = n.kid ? 0.26 : 0.32;
    n.h = n.kid ? 1.3 : 1.8;
    const kind = r.chance(n.kid ? 0.55 : 0.45) ? TUBE : TOBOGGAN;
    n.sled = newSled(kind, 0, 0, 0, YAW_DOWN);
    n.color = kind === TUBE ? r.pick(TUBE_COLORS) : r.pick(TOBOGGAN_COLORS);
    n.skill = n.kid ? r.range(0, 0.9) : r.range(0.1, 0.7);
    n.patience = r.range(0, 1);
    n.slow = r.chance(0.3) ? r.range(0.6, 1) : r.range(0, 0.5);
    n.runs = r.int(4) + 2;
    n.has = true;
    n.race = null;
    n.fight = null;
    n.name = n.kid ? r.pick(FIRST) : "";
    n.ctl.load = n.kid ? 0.45 : 1;
  }

  // ---------------------------------------------------------------- routes
  private routeUp(n: Sledder, fromX: number, fromZ: number): void {
    const carpet = this.rng.chance(n.kid ? 0.9 : 0.75); // (sled2) most ride the carpet: the walk up is the slow part of the cycle
    n.route = [];
    const s0 = sOf(fromX, fromZ);
    if (carpet) {
      if (s0 > CARPET.s0 - 2) n.route.push(toWorld(CARPET.s0 + 1.5, CARPET.u));
      n.route.push(toWorld(CARPET.s0, CARPET.u));
    } else {
      for (let s = Math.min(s0, 104); s >= -3; s -= 8) n.route.push(toWorld(s, PATH_U));
      n.route.push(toWorld(-3, PATH_U + 3));
    }
    n.ri = 0;
    n.st = "walk";
    n.lane = this.pickLane(n);
  }
  private pickLane(n: Sledder): number {
    // the wild lane is for the bold; tubes prefer the family lane
    if (n.sled.kind === TUBE) return this.rng.chance(0.75) ? 0 : 1;
    return this.rng.chance(n.kid ? 0.55 : 0.35) ? 1 : 0;
  }
  private queueSpot(lane: number, i: number): { x: number; z: number } {
    return toWorld(GATE_S - 2.6 - i * 1.25, LANES[lane].u + (i % 2 ? 0.5 : -0.4));
  }

  // ---------------------------------------------------------------- spawning
  private spawn(n: Sledder, c: Ctx): boolean {
    this.dress(n);
    const r = this.rng;
    const fill = !!c.fill;
    // a camera cut (teleport, first frame): fill the hill anywhere at once; otherwise arrive unseen
    if (fill) {
      const pick = r.next();
      // (freeze) spread over the whole cycle (most of it is the climb back up): front-loaded fills all rode in the
      // first seconds and then walked up together, a minute and a half with nobody coming down
      if (pick < 0.15) {
        const lane = (n.lane = this.pickLane(n));
        const p = toWorld(r.range(8, 80), LANES[lane].u + r.range(-0.8, 0.8));
        this.place(n, p.x, p.z);
        n.sled.x = p.x;
        n.sled.z = p.z;
        n.sled.y = groundAt(this.world, p.x, p.z);
        n.sled.heading = YAW_DOWN;
        n.sled.vx = D.x * r.range(3, 8);
        n.sled.vz = D.z * r.range(3, 8);
        n.st = "ride";
        n.t = 0;
        n.trapped = false;
      } else if (pick < 0.45) {
        const p = toWorld(r.range(-2, 90), PATH_U + r.range(-0.6, 0.6));
        this.place(n, p.x, p.z);
        this.routeUp(n, p.x, p.z);
      } else if (pick < 0.7) {
        // (freeze) on the magic carpet, somewhere along it
        n.lane = this.pickLane(n);
        const p = toWorld(r.range(CARPET.s1 + 4, CARPET.s0 - 2), CARPET.u);
        this.place(n, p.x, p.z);
        n.st = "carpet";
        n.t = 0;
      } else if (pick < 0.85) {
        n.lane = this.pickLane(n);
        const p = this.queueSpot(n.lane, r.int(3));
        this.place(n, p.x, p.z);
        n.st = "queue";
        n.t = 0;
      } else {
        const p = toWorld(r.range(TRAP_S + 3, TRAP_S + 35), r.range(-6, 9));
        this.place(n, p.x, p.z);
        this.sitDown(n);
      }
    } else {
      // walk in from the village side (bottom of the path) or over the top behind the hut
      // (from the village side, over the top behind the hut, from the east edge): the first one out of sight
      const opts = [toWorld(132, -26), toWorld(-16, -22), toWorld(150, -18), toWorld(-22, -8), toWorld(110, 22), toWorld(128, 16)];
      const k0 = r.int(opts.length);
      let o: { x: number; z: number } | null = null;
      for (let k = 0; k < opts.length && !o; k++) {
        const q = opts[(k0 + k) % opts.length];
        if (spawnHidden(c, q.x, this.world.heightAt(q.x, q.z), q.z, 380, 25)) o = q;
      }
      if (!o) return false;
      this.place(n, o.x, o.z);
      this.routeUp(n, o.x, o.z);
    }
    n.on = true;
    this.stats.spawned++;
    return true;
  }
  private place(n: Sledder, x: number, z: number): void {
    n.x = x;
    n.z = z;
    n.y = this.world.heightAt(x, z);
    n.tx = x - D.x * 1.6;
    n.tz = z - D.z * 1.6;
    n.yaw = YAW_DOWN + Math.PI;
    n.sayT = this.rng.range(2, 8);
    n.t = 0;
    n.stillT = 0;
  }

  // ---------------------------------------------------------------- per frame (NpcSystem.extras)
  update = (c: Ctx): void => {
    this.ctx = c;
    const dt = c.dt;
    this.time += dt;
    this.active.length = 0;
    const hc = toWorld(60, -2);
    const far = Math.hypot(c.px - hc.x, c.pz - hc.z) > 650;
    // nobody near: the hill empties (unseen), no simulation cost
    const blizzard = wx.kind === "blizzard" ? 1 - 0.7 * wx.k : 1; // (sled2) a blizzard thins the crowd
    const want = far ? 0 : Math.round(this.maxN * hillLife(c.hour) * blizzard * Math.min(1, 0.6 + c.budget * 0.4)); // (freeze) low tier: 9 rather than 6 (too few runs on the hill)
    // (sled2) one start every ~cycle / crowd seconds (a loop is ~70 s): 9 people -> one every ~8 s, kept within 5..18 s
    this.spacing = Math.min(18, Math.max(5, 72 / Math.max(1, want)));
    // (freeze) nobody near: the hill empties (as the header says; before, only riders finishing their last run left)
    if (far) for (const s of this.list) if (s.on && s.st !== "passenger" && unseen(c, s.x, s.y, s.z)) s.on = false;
    let n = 0;
    for (const s of this.list) if (s.on) n++;
    if (dt > 0) {
      this.spawnT -= dt;
      // (freeze) a camera cut fills the whole hill at once (one per frame left it to walk-ins from 130 m away: few runs)
      for (let k = c.fill ? want : 1; k > 0 && n < want && (this.spawnT <= 0 || c.fill); k--) {
        this.spawnT = c.fill ? 0 : this.rng.range(1, 3);
        const free = this.list.find((s) => !s.on && s.st !== "passenger");
        if (!free || !this.spawn(free, c)) break;
        n++;
      }
      // fixed sub-steps for the sleds (stable at any frame rate)
      const steps = Math.min(6, Math.ceil(dt / 0.02));
      const h = dt / steps;
      for (let k = 0; k < steps; k++) this.physics(h, c);
      for (const s of this.list) if (s.on) this.think(s, c, dt, n > want + 1);
      this.looseUpkeep(c, dt);
    }
    // jam watch for tests: how long the run-out has had > 4 people / sleds standing in it
    let inRunout = 0;
    for (const s of this.list)
      if (s.on && (s.st === "sit" || (s.st === "ride" && Math.hypot(s.sled.vx, s.sled.vz) < 0.5)) && sOf(s.x, s.z) > TRAP_S && sOf(s.x, s.z) < TRAP_S + 40)
        inRunout++;
    this.stats.maxRunout = Math.max(this.stats.maxRunout, inRunout);
    this.stats.jamT = inRunout >= 5 ? this.stats.jamT + dt : 0;
    // bodies for the player / impacts (on foot, sitting, down)
    for (const s of this.list) {
      if (!s.on) continue;
      if (s.st !== "ride" && s.st !== "passenger") c.bodies.push(s);
      this.active.push(s);
    }
    this.draw(c);
  };

  /** sled physics for riders + loose sleds, and the collisions between them */
  private physics(h: number, c: Ctx): void {
    const w = this.world;
    for (const s of this.list) {
      if (!s.on || s.st !== "ride" || s.fight) continue;
      if (s.race && !s.race.go) continue;
      this.steerAi(s);
      const so = sOf(s.sled.x, s.sled.z);
      stepSled(s.sled, s.ctl, w, h, EV);
      if (s.race && s.race.go && !s.race.done) s.race.t += h;
      const sn = sOf(s.sled.x, s.sled.z);
      if (so < TRAP_S && sn >= TRAP_S && !s.trapped) {
        s.trapped = true;
        const kmh = Math.hypot(s.sled.vx, s.sled.vz) * 3.6;
        this.stats.trap++;
        this.hooks.onTrap?.(kmh, s.name || (s.kid ? "kid" : "tourist"));
        if (s.race && !s.race.done) {
          s.race.done = true;
          this.hooks.onRaceTime?.(s, s.race.t);
        }
      }
      s.x = s.sled.x;
      s.z = s.sled.z;
      s.y = s.sled.y;
      if (EV.spill > 0) this.spill(s, c, EV.spill, EV.spillWhy === "hit" ? "hit" : "");
      else if (EV.hit > 3) audio.play("thump", { x: s.x, y: s.y, z: s.z }, { gain: Math.min(0.8, EV.hit * 0.1) });
    }
    for (const l of this.loose) {
      const so = sOf(l.sled.x, l.sled.z);
      stepSled(l.sled, l.ctl, w, h, EV);
      void so;
    }
    // ---- rider vs rider, rider vs loose sled, sleds vs people on foot / sitting
    const riders = this.list.filter((s) => s.on && s.st === "ride" && !s.fight && !(s.race && !s.race.go));
    for (let i = 0; i < riders.length; i++) {
      const a = riders[i];
      for (let j = i + 1; j < riders.length; j++) {
        const b = riders[j];
        if (Math.abs(a.sled.x - b.sled.x) > 2 || Math.abs(a.sled.z - b.sled.z) > 2) continue;
        const rel = bounceSleds(a.sled, a.ctl.load, b.sled, b.ctl.load);
        if (rel <= 0) continue;
        this.crashPair(a, b, rel, c);
      }
      for (const l of this.loose) {
        if (Math.abs(a.sled.x - l.sled.x) > 2 || Math.abs(a.sled.z - l.sled.z) > 2) continue;
        const rel = bounceSleds(a.sled, a.ctl.load, l.sled, 0.3);
        if (rel > 4.5 && a.sled.kind === TOBOGGAN) this.spill(a, c, rel, "sled");
      }
    }
    // moving sleds (ridden or empty) into people standing / sitting / walking
    for (const s of this.list) {
      if (!s.on || s.fight || s.st === "ride" || s.st === "passenger") continue;
      for (const a of riders) {
        if (a === s || a.fight) continue;
        this.sledHitsBody(a.sled, s, c, a);
      }
      for (const l of this.loose) this.sledHitsBody(l.sled, s, c, null);
    }
  }

  private sledHitsBody(sl: Sled, b: Sledder, c: Ctx, rider: Sledder | null): void {
    const dx = b.x - sl.x,
      dz = b.z - sl.z;
    const rr = b.r + (sl.kind === TUBE ? 0.6 : 0.42);
    if (dx * dx + dz * dz > rr * rr) return;
    const v = Math.hypot(sl.vx, sl.vz);
    if (v < 1.2) return;
    const d = Math.hypot(dx, dz) || 1;
    if ((sl.vx * dx + sl.vz * dz) / d < 0.8) return; // moving away / past
    if (v > 3.2) {
      // bowled over
      this.knock(b, sl.vx * 0.7, sl.vz * 0.7, 1.5 + v * 0.15, c);
      this.react(b, c, false);
      this.stats.pileups++;
      if (rider) {
        if (sl.kind === TOBOGGAN && v > 4.5) this.spill(rider, c, v, "person");
        else {
          sl.vx *= 0.55;
          sl.vz *= 0.55;
        }
        this.react(rider, c, true);
      } else {
        sl.vx *= 0.5;
        sl.vz *= 0.5;
      }
    } else {
      // a nudge: they stagger, the sled stops
      this.npcs.bump(b, sl.vx * 0.5, sl.vz * 0.5);
      sl.vx *= 0.3;
      sl.vz *= 0.3;
      if (b.fight) b.fight.after = null;
    }
  }

  private crashPair(a: Sledder, b: Sledder, rel: number, c: Ctx): void {
    const tubes = a.sled.kind === TUBE && b.sled.kind === TUBE;
    if (tubes ? rel < 6 : rel < 3.2) {
      if (rel > 1.5) {
        audio.play("thump", { x: a.x, y: a.y, z: a.z }, { gain: Math.min(0.7, rel * 0.12), pitch: tubes ? 1.5 : 1 });
        if (this.rng.chance(0.4)) this.react(this.rng.chance(0.5) ? a : b, c, true);
      }
      return;
    }
    this.stats.pileups++;
    for (const s of [a, b]) if (s.sled.kind === TOBOGGAN || rel > 6) this.spill(s, c, rel, "sled");
    this.react(a, c, true);
    this.react(b, c, false);
  }

  /** come off the sled: the body flies on with the sled's speed, the sled slides on empty */
  private spill(s: Sledder, c: Ctx, v: number, why: string): void {
    const sl = s.sled;
    this.stats.spills++;
    const vx = sl.vx,
      vz = sl.vz;
    this.knock(s, vx * 0.9, vz * 0.9, 1.2 + v * 0.12, c);
    if (this.rng.chance(0.5)) c.say(this.rng.pick(SPILL), s.x, s.y + s.h, s.z, true, s.kid ? "Kid" : "Tourist");
    // the sled carries on without them
    sl.vx *= why === "hit" ? 0.5 : 0.8;
    sl.vz *= why === "hit" ? 0.5 : 0.8;
    this.loose.push({ sled: sl, color: s.color, owner: s, mine: false, t: 0, still: 0, ctl: newCtl() });
    s.has = false;
    s.st = "fetch";
    s.t = 0;
    audio.play("tumble", { x: s.x, y: s.y, z: s.z }, { gain: 0.6, pitch: s.kid ? 1.3 : 1 });
  }

  private knock(b: Sledder, vx: number, vz: number, vy: number, c: Ctx): void {
    void c;
    if (this.npcs.launch(b, vx, vy, vz, 2.5 + this.rng.next() * 2.5) && b.fight) b.fight.after = null; // no grudge: they dust off and carry on
    if (b.st !== "ride") {
      if (b.st === "gate" || b.st === "queue") b.st = "fetch";
      if (b.st === "sit") b.st = "fetch";
    }
  }

  private react(s: Sledder, c: Ctx, hitter: boolean): void {
    if (s.sayT > 0) return;
    s.sayT = 4;
    const laugh = s.kid ? this.rng.chance(hitter ? 0.75 : 0.45) : this.rng.chance(hitter ? 0.45 : 0.15);
    const line = laugh ? this.rng.pick(s.kid ? KID_LAUGH : ADULT_LAUGH) : this.rng.pick(s.kid ? KID_HIT : ADULT_HIT);
    c.say(line, s.x, s.y + s.h + 0.3, s.z, true, s.kid ? "Kid" : "Tourist");
    if (laugh) audio.play("laugh", { x: s.x, y: s.y + 1.2, z: s.z }, { gain: 0.5, pitch: s.kid ? 1.4 : 1 });
    else audio.play("groan", { x: s.x, y: s.y + 1.2, z: s.z }, { gain: 0.45, pitch: s.kid ? 1.35 : 1 });
  }

  /** riding AI: keep to the lane, the good ones brake in the run-out */
  private steerAi(s: Sledder): void {
    const sl = s.sled;
    const ss = sOf(sl.x, sl.z),
      u = uOf(sl.x, sl.z);
    const v = Math.hypot(sl.vx, sl.vz);
    const c = s.ctl;
    c.push = v < 1.2 && ss < 6 ? 1 : 0;
    if (sl.kind === TUBE) {
      c.lean = 0;
      c.brake = ss > TRAP_S + 6 && s.skill > 0.6 ? 1 : 0;
      return;
    }
    const lu = ss < 90 ? LANES[s.lane].u : u;
    const want = YAW_DOWN + clamp((u - lu) * 0.18, -0.5, 0.5);
    const err = angDiff(sl.heading, want);
    const noise = (1 - s.skill) * Math.sin(this.time * (1.3 + s.seed) + s.seed * 9) * 0.9;
    c.lean = clamp(-err * 2.5 * s.skill + noise, -1, 1);
    // braking: skilled ones from the trap line, the rest at random, some never
    c.brake = ss > TRAP_S + 2 && s.skill > 0.35 ? 1 : ss > 40 && s.skill < 0.15 && Math.sin(this.time + s.seed * 7) > 0.7 ? 0.6 : 0;
    c.flat = s.kid && s.skill > 0.7 && ss > 10 && ss < 80 && Math.sin(this.time * 0.3 + s.seed * 5) > 0.5;
  }

  private sitDown(n: Sledder): void {
    n.st = "sit";
    n.t = 0;
    n.has = true;
    n.sled.x = n.x;
    n.sled.z = n.z;
    n.sled.y = groundAt(this.world, n.x, n.z);
    n.sled.vx = n.sled.vz = 0;
  }

  /** states other than riding */
  private think(s: Sledder, c: Ctx, dt: number, surplus: boolean): void {
    s.sayT -= dt;
    s.t += dt;
    if (s.fight) {
      s.stillT = 0;
      return;
    }
    if (s.st === "passenger") return;
    const w = this.world;
    switch (s.st) {
      case "ride": {
        const v = Math.hypot(s.sled.vx, s.sled.vz);
        s.yaw = s.sled.heading;
        if (v < 0.25 && sOf(s.x, s.z) > 6) {
          s.stillT += dt;
          if (s.stillT > 0.5) {
            this.stats.runs++;
            this.sitDown(s);
            if (this.rng.chance(0.35)) {
              const laugh = this.rng.chance(0.6);
              c.say(laugh ? this.rng.pick(s.kid ? KID_LAUGH : ADULT_LAUGH) : this.rng.pick(SIT), s.x, s.y + 1.2, s.z, true, s.kid ? "Kid" : "Tourist");
            }
          }
        } else s.stillT = 0;
        // stuck somewhere odd for long (pushed into a fence): get off
        if (s.t > 45) {
          this.sitDown(s);
          s.t = 99;
        }
        return;
      }
      case "sit": {
        // get up slowly: 1..12 s, the slow ones longer; somebody heading straight at you makes you hurry (sometimes)
        const limit = 1 + s.slow * 6; // (sled2) was 11: a shorter cycle, a run-out that clears
        if (s.t > limit) {
          s.st = "fetch";
          s.t = 0;
        }
        return;
      }
      case "fetch": {
        // get the sled back (it may have slid on), then out of the run-out to the side and up again
        if (!s.has) {
          const l = this.loose.find((q) => q.owner === s);
          if (!l || Math.hypot(l.sled.x - s.x, l.sled.z - s.z) > 70 || s.t > 40) {
            if (l) l.owner = null;
            // gave up: borrow one from the rack at the top
            s.has = true;
            s.sled = newSled(s.sled.kind, s.x, s.y, s.z, YAW_DOWN);
            this.leaveOrAgain(s);
            return;
          }
          if (this.walkTo(s, l.sled.x, l.sled.z, dt, s.kid ? 2.2 : 1.6, c)) {
            this.loose.splice(this.loose.indexOf(l), 1);
            s.sled = l.sled;
            s.has = true;
            s.tx = s.x - Math.sin(s.yaw) * 1.6;
            s.tz = s.z - Math.cos(s.yaw) * 1.6;
            if (s.t > 2 && this.rng.chance(0.3))
              c.say(this.rng.pick(s.kid ? ["Got it!", "Come back, sled!"] : ["There you are.", "*sigh*"]), s.x, s.y + 1.3, s.z, true);
          }
          return;
        }
        const ss = sOf(s.x, s.z),
          u = uOf(s.x, s.z);
        if (ss > 4 && u > RUNOUT_U0 - 1.5) {
          // out to the west side, sideways across the run-out (not up the lanes)
          this.walkTo(s, toWorld(Math.max(ss, TRAP_S + 3), RUNOUT_U0 - 2.5).x, toWorld(Math.max(ss, TRAP_S + 3), RUNOUT_U0 - 2.5).z, dt, s.kid ? 1.9 : 1.4, c);
          return;
        }
        this.leaveOrAgain(s);
        return;
      }
      case "walk":
      case "leave": {
        const p = s.route[s.ri];
        if (!p) {
          if (s.st === "leave") {
            if (unseen(c, s.x, s.y, s.z)) s.on = false;
            return;
          }
          // at the carpet foot / the top
          const ss = sOf(s.x, s.z);
          if (Math.abs(uOf(s.x, s.z) - CARPET.u) < 1 && ss > 20) {
            s.st = "carpet";
            s.t = 0;
          } else this.joinQueue(s);
          return;
        }
        const up = s.st === "walk" && sOf(s.x, s.z) < 100;
        if (this.walkTo(s, p.x, p.z, dt, (s.kid ? 1.5 : 1.25) * (up ? 0.85 : 1), c)) s.ri++;
        if (s.st === "leave" && surplus && unseen(c, s.x, s.y, s.z)) s.on = false;
        return;
      }
      case "carpet": {
        // standing on the belt: carried up at the belt speed
        s.x -= D.x * CARPET.speed * dt;
        s.z -= D.z * CARPET.speed * dt;
        const u = uOf(s.x, s.z),
          ss = sOf(s.x, s.z);
        const fix = toWorld(ss, CARPET.u);
        s.x += (fix.x - s.x) * Math.min(1, dt * 4);
        s.z += (fix.z - s.z) * Math.min(1, dt * 4);
        void u;
        s.y = w.heightAt(s.x, s.z) + 0.12;
        s.yaw = YAW_DOWN + Math.PI;
        s.wsp = 0;
        this.trail(s);
        if (ss <= CARPET.s1 + 0.5) {
          s.route = [toWorld(CARPET.s1 - 1.5, CARPET.u + 1.6)];
          s.ri = 0;
          s.st = "walk";
        }
        return;
      }
      case "queue": {
        const q = this.queueOf(s.lane);
        const i = q.indexOf(s);
        const spot = this.queueSpot(s.lane, Math.max(0, i));
        this.walkTo(s, spot.x, spot.z, dt, 1.2, c);
        s.yaw += angDiff(s.yaw, YAW_DOWN) * Math.min(1, dt * 3);
        if (s.sayT <= 0 && this.rng.chance(dt * 0.05)) {
          s.sayT = 12;
          c.say(this.rng.pick(QUEUE), s.x, s.y + s.h, s.z, true, s.kid ? "Kid" : "Tourist");
        }
        if (i === 0 && !this.list.some((o) => o.on && o.st === "gate" && o.lane === s.lane)) {
          s.st = "gate";
          s.t = 0;
        }
        return;
      }
      case "gate": {
        const g = toWorld(GATE_S, LANES[s.lane].u);
        if (!this.walkTo(s, g.x, g.z, dt, 1.1, c) && s.t < 6) return;
        // sit down on the sled and wait for the lane to clear (the impatient don't wait long)
        s.yaw += angDiff(s.yaw, YAW_DOWN) * Math.min(1, dt * 4);
        if (s.race) {
          if (s.race.go) this.launch(s);
          return;
        }
        const last = this.lastGo[s.lane];
        const below = last.who && last.who.on && last.who.st === "ride" ? sOf(last.who.sled.x, last.who.sled.z) : 999;
        const clearS = 12 + s.patience * 40;
        const waitT = 2 + s.patience * 6;
        const pl = this.player;
        const playerInLane = pl.onLane === s.lane && sOf(pl.x, pl.z) < 14 && sOf(pl.x, pl.z) > -2;
        // (sled2) and the shared start clock: one start at a time across both lanes, spread out
        if (!playerInLane && s.t > 1.2 && this.time >= this.nextGo && (below > clearS || this.time - last.t > waitT)) this.launch(s);
        return;
      }
    }
  }

  private launch(s: Sledder): void {
    const sl = s.sled;
    const g = toWorld(GATE_S + 0.6, LANES[s.lane].u);
    sl.x = g.x;
    sl.z = g.z;
    sl.y = groundAt(this.world, g.x, g.z);
    sl.heading = YAW_DOWN + (this.rng.next() - 0.5) * 0.2;
    const push = 1 + this.rng.next() * 1.5;
    sl.vx = D.x * push;
    sl.vz = D.z * push;
    sl.vy = 0;
    sl.grounded = true;
    sl.spinRate = sl.kind === TUBE ? (this.rng.next() - 0.5) * 2 : 0;
    s.st = "ride";
    s.t = 0;
    s.stillT = 0;
    s.trapped = false;
    this.lastGo[s.lane] = { who: s, t: this.time };
    this.nextGo = this.time + this.spacing * (0.6 + this.rng.next() * 0.8); // (sled2)
  }

  private leaveOrAgain(s: Sledder): void {
    s.runs--;
    if (s.runs <= 0) {
      s.st = "leave";
      const exit = this.rng.chance(0.5) ? toWorld(132, -26) : toWorld(150, -18);
      s.route = [toWorld(Math.max(sOf(s.x, s.z), TRAP_S + 6), -12), exit];
      s.ri = 0;
      return;
    }
    this.routeUp(s, s.x, s.z);
  }

  private joinQueue(s: Sledder): void {
    s.st = "queue";
    s.t = 0;
    // the shorter queue, unless they have a favourite
    const a = this.queueOf(0).length,
      b = this.queueOf(1).length;
    if (Math.abs(a - b) > 2) s.lane = a < b ? 0 : 1;
  }

  private queueOf(lane: number): Sledder[] {
    return this.list.filter((o) => o.on && o.st === "queue" && o.lane === lane).sort((a, b) => (a.t < b.t ? 1 : -1));
  }

  /** move towards (x, z); true when there */
  private walkTo(s: Sledder, x: number, z: number, dt: number, speed: number, c: Ctx): boolean {
    const dx = x - s.x,
      dz = z - s.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.35) {
      s.wsp += (0 - s.wsp) * Math.min(1, dt * 6);
      this.trail(s);
      return true;
    }
    const st = Math.min(d, speed * dt);
    s.x += (dx / d) * st;
    s.z += (dz / d) * st;
    // keep off the hut / rack / fences
    V.set(s.x, 0, s.z);
    if (this.world.collide(V, s.r)) {
      s.x = V.x;
      s.z = V.z;
    }
    s.y = this.world.heightAt(s.x, s.z);
    s.yaw += angDiff(s.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 6);
    s.wsp += (speed - s.wsp) * Math.min(1, dt * 6);
    s.ph += stridePhase(st, Math.max(0.3, speed));
    this.trail(s);
    void c;
    return false;
  }

  /** the towed sled follows on its rope */
  private trail(s: Sledder): void {
    const dx = s.tx - s.x,
      dz = s.tz - s.z;
    const d = Math.hypot(dx, dz);
    const L = s.kid ? 1.3 : 1.6;
    if (d > L) {
      s.tx = s.x + (dx / d) * L;
      s.tz = s.z + (dz / d) * L;
    }
  }

  /** loose sleds: stop, then wait for their owner; unowned ones go back to the rack when nobody's looking */
  private looseUpkeep(c: Ctx, dt: number): void {
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const l = this.loose[i];
      l.t += dt;
      const v = Math.hypot(l.sled.vx, l.sled.vz);
      l.still = v < 0.1 ? l.still + dt : 0;
      if (l.owner && (!l.owner.on || l.owner.has)) l.owner = null;
      const away = Math.hypot(l.sled.x - c.px, l.sled.z - c.pz);
      if (!l.owner && !l.mine && l.still > 15 && (unseen(c, l.sled.x, l.sled.y, l.sled.z) || away > 120)) {
        this.loose.splice(i, 1);
        this.stats.racked++;
      } else if (l.mine && l.still > 90 && away > 60 && unseen(c, l.sled.x, l.sled.y, l.sled.z)) {
        this.loose.splice(i, 1);
        this.stats.racked++;
      }
    }
  }

  // ---------------------------------------------------------------- drawing
  private draw(c: Ctx): void {
    const pool = this.pool;
    const hA = (x: number, z: number) => this.world.heightAt(x, z);
    for (const s of this.list) {
      if (!s.on) continue;
      const lod = lodFor(c, s.x, s.y, s.z, 300);
      // the sled
      if (s.has && s.st !== "passenger") {
        if (s.st === "ride" || s.st === "sit" || (s.st === "gate" && s.t > 0.8)) {
          const sl = s.sled;
          const yaw = sl.kind === TUBE ? sl.spin : sl.heading;
          const sx = s.st === "gate" ? s.x : sl.x,
            sz = s.st === "gate" ? s.z : sl.z;
          const tl = groundTilt(hA, sx, sz, yaw);
          pool.add(sl.kind, sx, s.st === "gate" ? groundAt(this.world, sx, sz) : sl.y, sz, yaw, tl.pitch, tl.roll, s.color);
        } else if (!s.fight) {
          const yaw = Math.atan2(-(s.x - s.tx), -(s.z - s.tz));
          const tl = groundTilt(hA, s.tx, s.tz, yaw);
          pool.add(s.sled.kind, s.tx, hA(s.tx, s.tz), s.tz, yaw, tl.pitch, tl.roll, s.color);
        }
      }
      if (lod < 0) continue;
      // the person
      let yaw = s.yaw,
        y = s.y,
        x = s.x,
        z = s.z;
      if (s.fight && this.npcs.brawl.pose(s, POSE, c.time)) {
        // falling / lying / getting up (shared ragdoll)
      } else if (s.st === "passenger") {
        // behind the player on their toboggan (placed by the glue)
        const pr = this.passengerRide;
        riderPose(POSE, { kind: pr.kind, speed: pr.speed, lean: pr.lean, brake: pr.brake, flat: false, back: true, time: c.time, seed: s.seed, spin: 0 });
      } else if (s.st === "ride" || s.st === "sit" || (s.st === "gate" && s.t > 0.8)) {
        const sl = s.sled;
        const v = s.st === "ride" ? Math.hypot(sl.vx, sl.vz) : 0;
        riderPose(POSE, {
          kind: sl.kind,
          speed: v,
          lean: s.ctl.lean,
          brake: s.ctl.brake,
          flat: s.ctl.flat,
          back: false,
          time: c.time,
          seed: s.seed,
          spin: sl.kind === TUBE ? angDiff(sl.heading, sl.spin) : 0,
        });
        if (s.st === "ride") {
          x = sl.x;
          z = sl.z;
          y = sl.y;
          yaw = sl.heading;
        } else y = groundAt(this.world, x, z);
        if (s.st === "sit" && s.t < 1.2 && s.slow > 0.5) POSE.expr = 1;
      } else if (s.st === "carpet" || (s.st === "queue" && s.wsp < 0.3)) {
        idlePose(POSE, c.time, 5, s.seed * 7);
        if (s.has) towPose(POSE, 0);
      } else {
        walkPose(POSE, s.ph, Math.max(0.2, s.wsp));
        if (s.has) towPose(POSE, 0);
      }
      if (s.st === "ride" && s.sled.kind === TUBE) POSE.rootY += 0;
      void SEAT_Y;
      c.batch.add(x, y, z, yaw, POSE, s.look, lod);
    }
    for (const l of this.loose) {
      const sl = l.sled;
      const yaw = sl.kind === TUBE ? sl.spin : sl.heading;
      const tl = groundTilt(hA, sl.x, sl.z, yaw);
      pool.add(sl.kind, sl.x, sl.y, sl.z, yaw, tl.pitch, tl.roll, l.color);
    }
  }

  // ---------------------------------------------------------------- for the glue (player interplay, race, passenger)

  /** NPC riders near (x, z) (for the player's sled collisions) */
  ridersNear(x: number, z: number, r: number, out: Sledder[]): Sledder[] {
    out.length = 0;
    for (const s of this.list)
      if (s.on && s.st === "ride" && !s.fight && !(s.race && !s.race.go) && Math.abs(s.sled.x - x) < r && Math.abs(s.sled.z - z) < r) out.push(s);
    return out;
  }
  /** a rider of ours ran into something / someone: off they come */
  spillRider(s: Sledder, c: Ctx | null, v: number): void {
    const cc = c ?? this.ctx;
    if (s.st !== "ride" || !cc) return;
    this.spill(s, cc, v, "hit");
  }
  /** knock an NPC on foot over (player's sled into them is impacts' job; this is for the glue's own cases) */
  knockBody(s: Sledder, vx: number, vz: number): void {
    if (this.ctx) this.knock(s, vx, vz, 1.5, this.ctx);
  }
  sayAt(s: Sledder, hitter: boolean): void {
    if (this.ctx) this.react(s, this.ctx, hitter);
  }
  /** the player drops / leaves a sled: it becomes a loose sled (ours) */
  addLoose(sl: Sled, color: THREE.Color, mine: boolean): LooseSled {
    const l: LooseSled = { sled: sl, color, owner: null, mine, t: 0, still: 0, ctl: newCtl() };
    this.loose.push(l);
    return l;
  }
  removeLoose(l: LooseSled): void {
    const i = this.loose.indexOf(l);
    if (i >= 0) this.loose.splice(i, 1);
  }
  /** a queueing / gate NPC near (x, z) that would hop on behind someone */
  hitchhiker(x: number, z: number, r = 5, kidOnly = false): Sledder | null {
    let best: Sledder | null = null,
      bd = r;
    for (const s of this.list) {
      if (!s.on || s.fight || (s.st !== "queue" && s.st !== "gate" && s.st !== "walk")) continue;
      if (kidOnly && (!s.kid || s.race)) continue; // (freeze) an adult queueing closer hid the kid
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) (bd = d), (best = s);
    }
    return best;
  }
  /** make s a passenger (the glue places it every frame); their own sled is left at the top */
  takePassenger(s: Sledder): void {
    if (s.has) {
      const p = toWorld(GATE_S - 4, uOf(s.x, s.z));
      s.sled.x = p.x;
      s.sled.z = p.z;
      s.sled.y = groundAt(this.world, p.x, p.z);
      s.sled.vx = s.sled.vz = 0;
      this.loose.push({ sled: s.sled, color: s.color, owner: s, mine: false, t: 0, still: 0, ctl: newCtl() });
      s.has = false;
    }
    s.st = "passenger";
    s.t = 0;
  }
  /** the passenger's ride is over: thrown off (vx / vz) or getting off */
  dropPassenger(s: Sledder, vx: number, vz: number, thrown: boolean): void {
    if (s.st !== "passenger") return;
    s.st = "fetch";
    s.t = 0;
    s.yaw += 0;
    if (thrown && this.ctx) this.knock(s, vx, vz, 1.6, this.ctx);
  }
  /** draw a passenger at a given spot (called by the glue's extras hook before this one) */
  placePassenger(s: Sledder, x: number, y: number, z: number, yaw: number): void {
    s.x = x;
    s.y = y;
    s.z = z;
    s.yaw = yaw;
  }
  /** race: put a good kid at the gate of `lane`, held until go */
  racer(lane: number, c: Ctx): Sledder | null {
    let s = this.list.find((q) => q.on && q.lane === lane && (q.st === "gate" || q.st === "queue") && !q.fight && q.has) ?? null;
    if (!s) {
      s = this.list.find((q) => !q.on) ?? null;
      if (!s) return null;
      this.dress(s);
      const g = toWorld(GATE_S, LANES[lane].u);
      this.place(s, g.x, g.z);
      s.on = true;
    }
    s.lane = lane;
    s.sled.kind = TOBOGGAN;
    s.color = TOBOGGAN_COLORS[0];
    s.kid = true;
    s.skill = 0.92;
    s.patience = 1;
    s.name = s.name || this.rng.pick(FIRST);
    const g = toWorld(GATE_S, LANES[lane].u);
    s.x = g.x;
    s.z = g.z;
    s.y = this.world.heightAt(g.x, g.z);
    s.st = "gate";
    s.t = 2;
    s.race = { go: false, t: 0, done: false };
    void c;
    return s;
  }
  go(s: Sledder): void {
    if (s.race) s.race.go = true;
  }
  /** debug / tests */
  debug(): Record<string, unknown> {
    const by: Record<string, number> = {};
    for (const s of this.list) if (s.on) by[s.st] = (by[s.st] ?? 0) + 1;
    return { on: this.list.filter((s) => s.on).length, loose: this.loose.length, states: by, ...this.stats };
  }
  /** lanes in use: the s position of every NPC rider per lane (the glue's gate logic) */
  laneBusy(lane: number): number {
    let best = 999;
    for (const s of this.list)
      if (s.on && s.st === "ride" && laneAt(sOf(s.sled.x, s.sled.z), uOf(s.sled.x, s.sled.z)) === lane) best = Math.min(best, sOf(s.sled.x, s.sled.z));
    return best;
  }
}
