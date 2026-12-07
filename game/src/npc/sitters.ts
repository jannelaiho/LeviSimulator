/**
 * (npcsit) Village pedestrians sit down on the outdoor seats the player can use (src/world/seats.ts: street /
 * square / venue benches, bus-shelter benches, yard picnic tables, hide benches and swings, hot tubs, the XC kota
 * and aurora logs) and on the terrace chairs outside the bars (src/player/crimeSpots.ts).
 *
 * Choosing (npcsit2): nobody decides on their own. Who sits on which slot, when, looking like whom and doing what
 * comes from the shared schedule (src/npc/sitSchedule.ts: seat key + slot + time window + the shared world clock +
 * the weather at that time), the same for every player online. Twice a second the seats within ~150 m are checked: a
 * visit about to start gets a walker with its looks (Pedestrians.spawnSitter) appearing out of sight and paced to
 * sit down at the scheduled start; one already under way is placed seated if nobody sees the seat (or after a
 * teleport), else walks in late. It gets up at the scheduled end and is an ordinary walker from then on. Low tier
 * shows only the visits with the lowest priority numbers (a subset of what High shows), and at most cap() at once.
 *
 * Using: walk to the seat's stand-up spot (the same placement the player stands up to: src/sim/sit.ts standSpot),
 * turn, lower onto the seat (pose blended into the player's seated pose, src/player/sit.ts benchPose), stay a while
 * doing something (resting, phone, a hot drink / a bite, watching the slopes, talking, slumped, waiting for the bus)
 * with held head turns and weight shifts instead of a loop, then get up to the stand-up spot and walk back to the
 * street. A bus-shelter wait ends when a bus comes (a stopped coach is boarded; a ski bus that drives past gets a
 * complaint).
 *
 * Sharing: slots are claimed in seats.ts (soft while walking there, hard once sitting). The player's "Sit down"
 * skips hard claims; a visit whose slot a player sits on is not shown (every client sees that player there) and a
 * sitter gets up when a player sits down on its slot. A visit cut short here (scared, knocked off, chair taken, gone
 * for this client's bus) is relayed (src/player/npcSitSync.ts) and the others get that sitter up too.
 *
 * Still a full NPC: talking turns its head; any fight state (punched, shot at, scared by a gunshot / a crash, caught
 * pickpocketing, launched) lifts it off the seat to the stand-up spot (drawn blending out of the seated pose) and the
 * brawl code takes over; a knocked-over bench tips its sitters into the snow; picking up a terrace chair under
 * somebody gets them up and cross; the player's conga can recruit them.
 *
 * Cost: one seat query (spatial grid, ~150 m) twice a second, the schedule memoised per seat and window; sitters
 * themselves are O(1) a frame (a player-seat check twice a second). Fewer sitters and a plain seated pose on the Low tier / far LODs.
 */
import * as THREE from "three";
import type { World } from "../types";
import type { Ctx } from "./common";
import type { Brawl } from "./fight";
import type { Ped } from "./pedestrians";
import type { RoadNet } from "./roads";
import type { TrafficCar } from "./vehicles";
import type { Pose } from "./rig";
import { HIP_H, newPose, SHIN, THIGH } from "./rig";
import { idlePose } from "./anim";
import { angDiff, clamp, hash01, type Rng } from "./rng";
import { slideMove, type Walls } from "./walls";
import { roleName } from "./talk";
import { claimSlot, releaseSlot, seatsNear, seatUse, sittable, slotAt, slotClaim, slotHeight, slotKeyOf, slotsOf, type SeatSpot } from "../world/seats";
import { propsRegistry } from "../world/props";
import { collideThin } from "../world/thinSolids";
import { standSpot } from "../sim/sit";
import { crimeSpots } from "../player/crimeSpots";
import { benchLegs, benchPose } from "../player/sit";
import { weather } from "../render/weather";
import { quality } from "../render/quality";

import { keyHash, kindOf, visitId, visitsFor, WIN, type SeatKind, type SitAct, type Visit, type WxSample } from "./sitSchedule"; // (npcsit2) the shared schedule
import { spawnHidden, unseen } from "./common";
export type { SeatKind, SitAct } from "./sitSchedule";

export interface SitState {
  /** claimed slot (seats.ts key) and the seat it belongs to */
  slot: string;
  seat: string;
  kind: SeatKind;
  /** knockable bench id (-1 = none) */
  kid: number;
  /** hip point, ground height there, facing, seat height */
  hx: number;
  hz: number;
  hy: number;
  yaw: number;
  h: number;
  /** stand-up spot (walk to it first, get up to it) */
  ax: number;
  az: number;
  /** 0 walking there, 1 sitting down, 2 seated, 3 getting up */
  phase: 0 | 1 | 2 | 3;
  t: number;
  dur: number;
  act: SitAct;
  partner: Ped | null;
  lead: boolean;
  /** next slow check (players on the slot, the bus) */
  chkT: number;
  said: boolean;
  /** world yaw to look towards (watching the slopes) */
  look: number;
  /** transition start */
  sx: number;
  sz: number;
  syaw: number;
  /** how long the current transition takes */
  td: number;
  /** after getting up: board a stopped bus / complain about one that drove past */
  then: "" | "board" | "missed";
  bus: TrafficCar | null;
  /** (npcsit2) the shared-schedule visit this sit presents (null = a debug plant / forced sit) */
  visit: Visit | null;
}

const SIDE_LINES = [
  "Cold bench, eh?",
  "*shuffles over a bit*",
  "Moi.",
  "Nice evening for it.",
  "Don't mind me. Just thawing.",
  "Saving this seat for my legs. They gave up.",
  "You've got snow on your… everywhere.",
];
const ACT_SIDE: Partial<Record<SitAct, string[]>> = {
  wait: ["Bus is late. Bus is always late.", "Have you seen the ski bus? Big, white, never here?"],
  phone: ["*doesn't look up from the phone*", "Sorry, my battery dies in the cold. Like me."],
  slump: ["*snores*", "Mmmh… five more minutes, mum…"],
  drink: ["Kippis!", "Best seat in Levi. Don't tell anyone."],
  watch: ["See that one? Total yard sale.", "I could do that run. Tomorrow. Probably."],
  snack: ["Want a bite? No? More for me.", "Munkki. Sugar is a winter sport."],
};
const CHAIR_GONE = ["Hey! I was SITTING on that!", "My chair! Seriously?!", "Hei! Tuoli takaisin!", "Who steals a chair from under somebody?!"];
const MY_SEAT = ["Oh. Sorry, all yours.", "Right… I'll just go then.", "*gets up, muttering*"];
const MISSED = ["It didn't even STOP!", "Seriously?! That was my bus!", "Fine. I'll walk. In ski boots."];
const SLOT_TAKEN = ["…or not.", "Hey, I was going to sit there."];

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/** a value that holds for `per` s, then turns (0.8 s) to the next random target in -1..1 (no visible loop) */
function hold(t: number, seed: number, per: number, salt: number): number {
  const x = t / per + seed * 0.37;
  const k = Math.floor(x);
  const s = Math.floor(seed * 1000);
  const a = hash01(s, k - 1, salt) * 2 - 1,
    b = hash01(s, k, salt) * 2 - 1;
  return a + (b - a) * smooth(((x - k) * per) / 0.8);
}
/** now and then (chance `p` per `per` s window) a bump of `dur` s: 0..1..0 */
function pulse(t: number, seed: number, per: number, salt: number, dur: number, p: number): number {
  const x = t / per + seed * 0.61;
  const k = Math.floor(x);
  if (hash01(Math.floor(seed * 1000), k, salt) >= p) return 0;
  const f = (x - k) * per;
  return f < dur ? Math.sin((Math.PI * f) / dur) : 0;
}

const KEYS = Object.keys(newPose()).filter((k) => typeof (newPose() as unknown as Record<string, unknown>)[k] === "number") as (keyof Pose)[];
/** a = a + (b - a) * k for the numeric joints (booleans / props switch at the half way) */
function mixPose(a: Pose, b: Pose, k: number): void {
  const A = a as unknown as Record<string, number | boolean>,
    B = b as unknown as Record<string, number | boolean>;
  for (const key of KEYS) A[key] = (A[key] as number) + ((B[key] as number) - (A[key] as number)) * k;
  if (k > 0.5) {
    a.cup = b.cup;
    a.phone = b.phone;
  }
}

interface Cand {
  key: string;
  slots: string[];
  x: number[];
  z: number[];
  yaw: number;
  /** each picked slot's seat height above the ground there */
  h: number[];
  y: number;
  kind: SeatKind;
  kid: number;
  w: number;
}

const V = new THREE.Vector3();
const tmp4 = [0, 0, 0, 0];
/** (npcsit2) seats this near the player get their scheduled sitters; a visit is brought in this many s before its start */
const SCHED_R = 150;
const LEAD = 40;

export class Sitters {
  /** peds with a seat (walking to it, seated, getting up) */
  readonly list: Ped[] = [];
  enabled = true;
  /** the ski bus / coach near a shelter (NpcSystem wires Vehicles.busNear) */
  busNear: ((x: number, z: number, r: number) => TrafficCar | null) | null = null;
  readonly stats = { chose: 0, sat: 0, stood: 0, gaveUp: 0, tipped: 0, annoyed: 0, bumped: 0, boarded: 0, missed: 0, interrupted: 0, smallTalk: 0 };
  private chairs: { key: string; x: number; z: number; yaw: number }[] | null = null;
  private near: SeatSpot[] = [];
  private pl: { x: number; z: number; key: string | null }[] = [];
  private plN = 0;
  private plT = -1;
  private sitPose = newPose();
  private legsPose = newPose();
  private lifts: [number, number][] | null = null;
  private sw: Pick<import("../sim/types").SimWorld, "collide" | "collideThin" | "heightAt">;
  // ---- (npcsit2) the shared schedule (src/npc/sitSchedule.ts)
  /** world minutes on the shared clock (src/player/npcSitSync.ts: worldNow); null = no schedule (tests / intro) */
  clock: (() => number) | null = null;
  /** the weather at world minute t, the same for everyone online (glue); absent = the live weather */
  wxAt: ((t: number) => WxSample | null) | null = null;
  /** relay a batch of interruptions [kMod, reason, seatHash, slot, …] (glue: the quest relay) */
  send: ((data: number[]) => void) | null = null;
  /** a fresh walker looking like the visit's person (Pedestrians.spawnSitter) */
  spawn: ((x: number, z: number, yaw: number, v: Visit) => Ped | null) | null = null;
  private schedT = 0;
  /** a camera cut (teleport, first frame) happened within this many s: anything may be placed anywhere */
  private fillT = 0;
  private memo = new Map<string, Visit[]>();
  /** visit id -> shown here now (s 1) / over or cancelled here (s 2: never shown again); k = its window (pruning) */
  private vst = new Map<string, { s: 1 | 2; k: number }>();
  /** compact ids (cid: relayed) of visits cancelled by another player -> window */
  private cancelled = new Map<string, number>();
  /** interruptions to relay: "kMod|reason" -> [seatHash, slot, …] */
  private outbox = new Map<string, number[]>();
  /** window index of the last tick (memo pruning) */
  private lastK = -1;
  /** the shared clock this frame (world minutes; NaN = no schedule) */
  private nowW = NaN;
  private cands: { v: Visit; id: string; seat: SeatSpot | null; ch: { key: string; x: number; z: number; yaw: number } | null; shown: boolean }[] = [];
  readonly sched = {
    shown: 0,
    seatedLate: 0,
    walkedIn: 0,
    noSpot: 0,
    displaced: 0,
    sent: 0,
    received: 0,
    cancelledHere: 0,
    lostGone: 0,
    lostLate: 0,
    lostTaken: 0,
  };

  constructor(
    private world: World,
    private walls: Walls,
    private net: RoadNet,
    private rng: Rng,
    private brawl: () => Brawl | null,
  ) {
    this.sw = {
      collide: (p, r) => world.collide(p as THREE.Vector3, r),
      collideThin: (p, r) => collideThin(p, r),
      heightAt: (x, z) => world.heightAt(x, z),
    };
    (globalThis as { __npcsit?: unknown }).__npcsit = this;
  }

  /** how many may sit at once (quality tier, NPC budget) */
  cap(c: Ctx): number {
    const t = quality.tier;
    return Math.round((t === "low" ? 8 : t === "medium" ? 16 : 24) * c.budget);
  }
  get count(): number {
    return this.list.length;
  }

  private players(c: Ctx): void {
    if (this.plT === c.time) return;
    this.plT = c.time;
    this.plN = seatUse.players?.(this.pl) ?? 0;
  }
  /** a player (local or remote) sits at this hip point */
  private playerAt(c: Ctx, x: number, z: number): boolean {
    this.players(c);
    for (let i = 0; i < this.plN; i++) if (Math.abs(this.pl[i].x - x) < 0.35 && Math.abs(this.pl[i].z - z) < 0.35) return true;
    return false;
  }
  private slotFree(c: Ctx, key: string, x: number, z: number, who: object | null): boolean {
    const cl = slotClaim(key);
    if (cl && cl.who !== who) return false;
    return !this.playerAt(c, x, z);
  }

  // ------------------------------------------------------------------ choosing a seat (debug only since (npcsit2))

  private stormy(): boolean {
    const s = weather.snow,
      wind = Math.hypot(weather.windX, weather.windZ);
    const w = weather as unknown as { wxKind?: string | null; wxK?: number };
    if (w.wxKind === "blizzard" && (w.wxK ?? 1) > 0.4) return true;
    return (s > 0.7 && wind > 5) || s > 0.85;
  }

  /**
   * A walking ped (leader, on the street) may decide to sit. True = it now has a seat (the caller skips its
   * walking this frame). partner = the one friend walking with it (a pair), or null.
   */
  consider(p: Ped, c: Ctx, partner: Ped | null, force = false): boolean {
    // (npcsit2) walkers no longer pick seats on their own: who sits where comes from the shared schedule (the same
    // for every player). Only the debug "send people near me to sit" (goNear) still uses this.
    if (!force) return false;
    if (!this.enabled || p.st || p.fight || p.carry || p.sled || p.conga || p.guide || p.talkT > 0 || p.mode !== 0) return false;
    if (partner && (!partner.active || partner.fight || partner.st || partner.carry || partner.sled || partner.leader !== p)) return false;
    if (!force && this.list.length >= this.cap(c)) return false;
    // nobody would see it: not worth a seat (they despawn out there anyway)
    if (!force && Math.abs(p.x - c.px) > 160 && Math.abs(p.z - c.pz) > 160) return false;
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    const need = partner ? 2 : 1;
    let best: Cand | null = null,
      sum = 0;
    const R = force ? 25 : 12;
    const look = (key: string, kind: SeatKind, xs: number[], zs: number[], slots: string[], yaw: number, hs: number[], y: number, kid: number) => {
      const a = 1;
      const mx = xs.reduce((q, v) => q + v, 0) / xs.length,
        mz = zs.reduce((q, v) => q + v, 0) / zs.length;
      const dx = mx - p.x,
        dz = mz - p.z,
        d = Math.hypot(dx, dz);
      if (d > R || (!force && dx * fx + dz * fz < -2)) return;
      // free slots: a pair needs two side by side
      let pick: number[] | null = null;
      const free = xs.map((x, i) => sittable(hs[i]) && this.slotFree(c, slots[i], x, zs[i], null));
      if (need === 1) {
        const f: number[] = [];
        free.forEach((ok, i) => ok && f.push(i));
        // somebody already sits there: most take the far end, some sit right next to them
        if (f.length) pick = [f[Math.floor(this.rng.next() * f.length)]];
      } else for (let i = 0; i + 1 < free.length && !pick; i++) if (free[i] && free[i + 1]) pick = [i, i + 1];
      if (!pick) return;
      const w = a * (1.2 - d / R);
      sum += w;
      if (this.rng.next() * sum < w)
        best = {
          key,
          slots: pick.map((i) => slots[i]),
          x: pick.map((i) => xs[i]),
          z: pick.map((i) => zs[i]),
          yaw,
          h: pick.map((i) => hs[i]),
          y,
          kind,
          kid,
          w: a,
        };
    };
    for (const st of seatsNear(p.x, p.z, R, this.near)) {
      const n = slotsOf(st);
      const xs: number[] = [],
        zs: number[] = [],
        hs: number[] = [],
        ks: string[] = [];
      for (let i = 0; i < n; i++) {
        const q = slotAt(st, i);
        xs.push(q.x);
        zs.push(q.z);
        hs.push(slotHeight(st, this.world.heightAt(q.x, q.z)));
        ks.push(slotKeyOf(st, i));
      }
      look(st.key, kindOf(st.key), xs, zs, ks, st.yaw, hs, st.y, st.kid ?? -1);
    }
    this.chairs ??= crimeSpots(this.world)
      .weapons.filter((w) => w.w === "chair")
      .map((w) => ({ key: w.key, x: w.x + Math.sin(w.yaw) * 0.03, z: w.z + Math.cos(w.yaw) * 0.03, yaw: w.yaw }));
    if (!partner)
      for (const ch of this.chairs) {
        if (Math.abs(ch.x - p.x) > R || Math.abs(ch.z - p.z) > R || seatUse.gone?.(ch.key)) continue;
        look(ch.key, "chair", [ch.x], [ch.z], [ch.key], ch.yaw, [0.47], this.world.heightAt(ch.x, ch.z), -1);
      }
    const b = best as Cand | null;
    if (!b) return false;
    // most walk on by: ~1 in 5 passes at a keen hour (a terrace chair in the evening: ~2 in 5)
    if (!force && !this.rng.chance(clamp(0.24 * b.w, 0, 0.5))) return false;
    if (!this.start(p, c, b, 0, partner)) return false;
    if (partner && !this.start(partner, c, b, 1, p)) {
      this.giveUp(p, c, false);
      return false;
    }
    this.stats.chose++;
    return true;
  }

  private start(p: Ped, c: Ctx, b: Cand, i: number, partner: Ped | null): boolean {
    const hx = b.x[i],
      hz = b.z[i];
    standSpot(hx, hz, b.yaw, this.sw, V);
    const ax = V.x,
      az = V.z;
    if (Math.abs(this.world.heightAt(ax, az) - this.world.heightAt(p.x, p.z)) > 1.5) return false;
    // no building in between (they walk straight there)
    for (let k = 1; k <= 3; k++) {
      const u = k / 4;
      if (this.walls.blocked(p.x + (ax - p.x) * u, p.z + (az - p.z) * u, 0.25) >= 0) return false;
    }
    if (!claimSlot(b.slots[i], p, false)) return false;
    const act = this.actFor(p, c, b.kind, !!partner);
    const st: SitState = {
      slot: b.slots[i],
      seat: b.key,
      kind: b.kind,
      kid: b.kid,
      hx,
      hz,
      hy: this.world.heightAt(hx, hz),
      yaw: b.yaw,
      h: b.h[i],
      ax,
      az,
      phase: 0,
      t: 0,
      dur: this.durFor(act, b.kind),
      act,
      partner,
      lead: i === 0,
      chkT: this.rng.range(0, 0.5),
      said: false,
      look: this.lookYaw(hx, hz, b.yaw),
      sx: 0,
      sz: 0,
      syaw: 0,
      td: 1,
      then: "",
      bus: null,
      visit: null,
    };
    if (act === "watch" && Number.isNaN(st.look)) st.act = "rest";
    p.st = st;
    this.list.push(p);
    return true;
  }

  private actFor(p: Ped, c: Ctx, kind: SeatKind, pair: boolean): SitAct {
    const h = ((c.hour % 24) + 24) % 24,
      r = this.rng.next();
    if (kind === "swing") return "swing";
    if (kind === "tub") return pair ? "talk" : r < 0.75 ? "rest" : "drink";
    if ((p.drunk ?? 0) > 0.5 && (h >= 22 || h < 6.5) && r < 0.6) return "slump";
    if (pair) return "talk";
    if (kind === "bus") return "wait";
    if (kind === "chair") return r < 0.6 ? "drink" : r < 0.85 ? "phone" : "rest";
    const lunch = h >= 11 && h < 14,
      fika = h >= 14.5 && h < 17.5;
    if (kind === "picnic") return lunch ? (r < 0.75 ? "snack" : "phone") : r < 0.5 ? "rest" : "phone";
    if (r < 0.3) return "rest";
    if (r < 0.5) return "phone";
    if (r < 0.72) return "watch";
    return lunch || fika ? "snack" : "rest";
  }
  private durFor(act: SitAct, kind: SeatKind): number {
    const r = this.rng;
    let d: number;
    switch (act) {
      case "rest":
        d = r.range(15, 55);
        break;
      case "phone":
        d = r.range(25, 80);
        break;
      case "snack":
        d = r.range(50, 140);
        break;
      case "drink":
        d = r.range(80, 220);
        break;
      case "watch":
        d = r.range(35, 110);
        break;
      case "talk":
        d = r.range(50, 160);
        break;
      case "slump":
        d = r.range(90, 260);
        break;
      case "wait":
        d = r.range(90, 240);
        break;
      default:
        d = r.range(20, 60);
    }
    if (kind === "log") d *= 1.3;
    return this.stormy() && act !== "slump" && kind !== "tub" ? Math.min(d * 0.25, 20) : d;
  }
  /** world yaw from the seat to the nearest lift bottom within ~500 m in front of it (NaN = none: nothing to watch) */
  private lookYaw(x: number, z: number, yaw: number): number {
    this.lifts ??= this.world.features.lifts.map((l) => l.points[0] as [number, number]).filter((q) => !!q);
    let best = NaN,
      bd = 500;
    for (const [lx, lz] of this.lifts) {
      const d = Math.hypot(lx - x, lz - z);
      if (d >= bd) continue;
      const a = Math.atan2(-(lx - x), -(lz - z));
      if (Math.abs(angDiff(yaw, a)) > 1.7) continue;
      bd = d;
      best = a;
    }
    return best;
  }

  // ------------------------------------------------------------------ every frame

  /** Pedestrians.update: before the walkers move. */
  update(c: Ctx): void {
    const dt = c.dt;
    // (npcsit2) the shared schedule: who should be sitting near here now (twice a second), interruptions out
    this.nowW = this.clock ? this.clock() : NaN;
    if (c.fill) {
      this.fillT = 1.2;
      this.schedT = 0; // place the ones under way right now, before anyone looks
    } else this.fillT -= dt;
    if (Number.isFinite(this.nowW)) {
      this.schedT -= dt;
      if (this.schedT <= 0) {
        this.schedT = 0.5;
        if (this.enabled && this.spawn) this.schedule(c);
        this.flush();
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      const st = p.st;
      if (!p.active || !st) {
        this.drop(p, i);
        continue;
      }
      if (p.fight) {
        this.interrupt(p, c);
        continue;
      }
      st.t += dt;
      p.talkT -= dt; // (the walking loops that count it down skip sitters)
      if (st.phase === 0) this.walkTo(p, st, c);
      else if (st.phase === 1) {
        const k = st.t / st.td;
        const turn = smooth(Math.min(1, k / 0.45)),
          u = smooth((k - 0.3) / 0.7);
        p.yaw = st.syaw + angDiff(st.syaw, st.yaw) * turn;
        p.x = st.sx + (st.hx - st.sx) * u;
        p.z = st.sz + (st.hz - st.sz) * u;
        p.y = st.hy;
        p.r = 0.35 - 0.13 * u;
        p.moving = 0;
        if (k >= 1) {
          st.phase = 2;
          st.t = 0;
          p.x = st.hx;
          p.z = st.hz;
          this.stats.sat++;
        }
      } else if (st.phase === 2) this.seated(p, st, c);
      else {
        const k = st.t / st.td,
          u = smooth((k - 0.15) / 0.85);
        p.x = st.hx + (st.ax - st.hx) * u;
        p.z = st.hz + (st.az - st.hz) * u;
        p.y = this.world.heightAt(p.x, p.z);
        p.r = 0.22 + 0.13 * u;
        p.moving = 0;
        if (k >= 1) this.finish(p, c);
      }
    }
  }

  private walkTo(p: Ped, st: SitState, c: Ctx): void {
    const dt = c.dt;
    const v = st.visit; // (npcsit2)
    // somebody (a player) took it, or it is gone (chair picked up, bench knocked over): never mind
    const gone = (st.kind === "chair" && seatUse.gone?.(st.slot)) || (st.kid >= 0 && propsRegistry.current?.knockedDown(st.kid));
    // (npcsit2) a scheduled one keeps coming until a while after its start (it was sent in to arrive on time)
    const late = v ? (this.nowW > v.start + 25 && st.t > 25) || this.nowW >= v.end - 2 : st.t > 25;
    // (npcsit2) held up on the way (stuck behind something) and nobody sees the seat: it is just sitting there
    if (
      v &&
      late &&
      !gone &&
      this.nowW < v.end - 2 &&
      this.slotFree(c, st.slot, st.hx, st.hz, p) &&
      unseen(c, st.hx, st.hy + 0.5, st.hz) &&
      unseen(c, p.x, p.y, p.z)
    ) {
      claimSlot(st.slot, p, true);
      st.phase = 2;
      st.t = this.nowW - v.start;
      p.x = st.hx;
      p.z = st.hz;
      p.y = st.hy;
      p.yaw = st.yaw;
      p.r = 0.22;
      p.moving = 0;
      this.sched.seatedLate++;
      return;
    }
    if (gone || !this.slotFree(c, st.slot, st.hx, st.hz, p) || late || (!v && st.partner && !st.partner.st)) {
      if (!gone && !late && Math.hypot(p.x - c.px, p.z - c.pz) < 10 && this.rng.chance(0.4)) this.say(c, p, this.rng.pick(SLOT_TAKEN));
      if (v) {
        this.done(v); // (npcsit2) a player took the slot (everybody sees that player there) / gone / too late here
        if (gone) this.sched.lostGone++;
        else if (late) {
          this.sched.lostLate++;
          if (this.lostLog.length < 30)
            this.lostLog.push({
              id: visitId(v.seat, v.slot, v.k),
              left: Math.hypot(st.ax - p.x, st.az - p.z),
              walked: st.t,
              held: st.td,
              late: this.nowW - v.start,
            });
        } else this.sched.lostTaken++;
      }
      this.giveUp(p, c, !v);
      return;
    }
    if (p.talkT > 0) {
      p.moving = 0;
      p.yaw += angDiff(p.yaw, Math.atan2(-(c.px - p.x), -(c.pz - p.z))) * Math.min(1, dt * 6);
      return;
    }
    const dx = st.ax - p.x,
      dz = st.az - p.z,
      d = Math.hypot(dx, dz);
    if (d < 0.25) {
      if (!claimSlot(st.slot, p, true)) {
        this.giveUp(p, c, true);
        return;
      }
      // (npcsit2) early: wait by the seat (facing it) until the scheduled start
      if (v && this.nowW < v.start - 0.05) {
        p.moving = 0;
        p.yaw += angDiff(p.yaw, st.yaw) * Math.min(1, dt * 3);
        return;
      }
      st.phase = 1;
      st.t = 0;
      st.td = 1.15;
      st.sx = p.x;
      st.sz = p.z;
      st.syaw = p.yaw;
      p.moving = 0;
      return;
    }
    // (npcsit2) paced to sit down at the scheduled start (brisker when late)
    const spd = v ? clamp(d / Math.max(0.5, v.start - 2.5 - this.nowW), 0.7, 2.4) : p.speed * 0.9;
    const step = Math.min(d, spd * dt);
    const x0 = p.x,
      z0 = p.z;
    slideMove(this.walls, p, (dx / d) * step, (dz / d) * step, 0.3, null, dt);
    // round other props (benches, bins) on the way, but not in the last metre (the seat's own box); (npcsit2) a
    // scheduled one held up for a second (pressed against a table) slips past instead: it has a time to keep
    if (d > 1.2 && !(v && st.td > 1)) {
      V.set(p.x, 0, p.z);
      if (this.world.collide(V, 0.3)) {
        p.x = V.x;
        p.z = V.z;
      }
    }
    p.y = this.world.heightAt(p.x, p.z);
    const m = Math.hypot(p.x - x0, p.z - z0);
    p.moving = dt > 0 ? m / dt : 0;
    if (m > 0.002) p.yaw += angDiff(p.yaw, Math.atan2(-(p.x - x0), -(p.z - z0))) * Math.min(1, dt * 8);
    if (v) st.td = m < step * 0.3 ? st.td + dt : Math.max(0, st.td - dt * 0.5); // (npcsit2) held-up time (phase 0 only)
  }

  private seated(p: Ped, st: SitState, c: Ctx): void {
    p.x = st.hx;
    p.z = st.hz;
    p.y = st.hy;
    p.moving = 0;
    // the bench is knocked over (a car, a bear, the player): everybody on it goes over backwards
    if (st.kid >= 0 && propsRegistry.current?.knockedDown(st.kid)) {
      this.tip(p, c);
      return;
    }
    // the chair under them is picked up
    if (st.kind === "chair" && seatUse.gone?.(st.slot)) {
      this.release(p);
      this.standNow(p, st, 3);
      this.stats.annoyed++;
      this.brawl()?.provoke(c, p, this.rng.pick(CHAIR_GONE), 0.25);
      return;
    }
    st.chkT -= c.dt;
    if (st.chkT <= 0) {
      st.chkT = 0.5;
      // a player sat down on this very slot (a remote one: it never saw this NPC; peds are per client)
      if (this.playerAt(c, st.hx, st.hz)) {
        this.stats.bumped++;
        if (st.visit) this.done(st.visit); // (npcsit2) no message: every client sees that player on the slot
        if (Math.hypot(p.x - c.px, p.z - c.pz) < 14) this.say(c, p, this.rng.pick(MY_SEAT));
        this.getUp(p, st, 0.7);
        return;
      }
      // the local player sat down next to it: a line of small talk, now and then
      if (!st.said && st.act !== "slump") {
        this.players(c);
        for (let i = 0; i < this.plN; i++) {
          const q = this.pl[i];
          if (!q.key || q.key === st.slot || !(q.key.startsWith(st.seat + ":") || Math.hypot(q.x - st.hx, q.z - st.hz) < 1.3)) continue;
          st.said = true;
          if (this.rng.chance(0.6)) {
            const lines = ACT_SIDE[st.act];
            this.say(c, p, lines && this.rng.chance(0.6) ? this.rng.pick(lines) : this.rng.pick(SIDE_LINES));
            this.stats.smallTalk++;
          }
        }
      }
      // waiting for the bus: it comes
      if (st.act === "wait" && this.busNear) {
        const b = this.busNear(st.hx, st.hz, 40);
        if (b) {
          const tox = st.hx - b.x,
            toz = st.hz - b.z,
            d = Math.hypot(tox, toz);
          const coming = Math.abs(b.v) < 0.5 ? d < 22 : (-Math.sin(b.yaw) * tox - Math.cos(b.yaw) * toz) / (d || 1) > 0.3;
          if (coming) {
            st.then = Math.abs(b.v) < 0.5 ? "board" : "missed";
            st.bus = b;
            if (st.visit) this.report(st.visit, 4); // (npcsit2) buses are this client's: tell the others it left
            this.getUp(p, st, 0.9);
            return;
          }
        }
      }
    }
    // (npcsit2) a scheduled one gets up at the scheduled end (pairs share it); the clock jumping back ends it too
    const v = st.visit;
    if (v) {
      if (this.nowW >= v.end || this.nowW < v.start - 90 || st.dur < 0) {
        this.done(v);
        this.getUp(p, st, 1.0);
      }
      return;
    }
    // the follower of a pair gets up with the one it came with
    if (st.partner && !st.lead) {
      if (!st.partner.st || st.partner.st.phase === 3 || !st.partner.active) this.getUp(p, st, 1.1 + this.rng.range(0, 0.4));
      return;
    }
    if (st.t >= st.dur) {
      this.getUp(p, st, 1.0);
      const q = st.partner;
      if (q?.st && q.st.phase === 2) this.getUp(q, q.st, 1.2);
    }
  }

  private getUp(p: Ped, st: SitState, td: number): void {
    if (st.phase === 3) return;
    // stand up to a free spot (recomputed: things may have moved); still holding the slot until up
    standSpot(st.hx, st.hz, st.yaw, this.sw, V);
    st.ax = V.x;
    st.az = V.z;
    st.phase = 3;
    st.t = 0;
    st.td = td;
  }

  /** Up and away: back to the street (or onto the bus). */
  private finish(p: Ped, c: Ctx): void {
    const st = p.st!;
    if (st.visit) this.done(st.visit); // (npcsit2) from here on an ordinary walker
    this.release(p);
    p.r = 0.35;
    this.stats.stood++;
    const then = st.then,
      bus = st.bus;
    p.st = null;
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
    if (then === "board" && bus?.active) {
      // walk to the coach door and in (gone when it reaches it)
      p.mode = 1;
      p.tx = bus.x;
      p.tz = bus.z;
      p.lastVenue = -1;
      this.stats.boarded++;
      return;
    }
    if (then === "missed") {
      this.stats.missed++;
      if (Math.hypot(p.x - c.px, p.z - c.pz) < 30) this.say(c, p, this.rng.pick(MISSED));
    }
    if (!p.leader) this.toStreet(p);
  }

  /** Walk (mode 2: straight) back to the nearest street, then on along it either way. */
  private toStreet(p: Ped): void {
    const cur = this.net.nearest(p.x, p.z, 60) ?? this.net.nearest(p.x, p.z, 300);
    if (!cur) {
      p.mode = 2;
      p.tx = p.x;
      p.tz = p.z;
      return;
    }
    if (this.rng.chance(0.5) && cur.i + 1 < this.net.roads[cur.r].n) {
      const len = this.net.segLen({ ...cur, dir: 1 });
      cur.dir = -1;
      cur.i += 1;
      cur.t = len - cur.t;
    }
    p.cur = cur;
    this.net.sample(cur, tmp4);
    p.tx = tmp4[0];
    p.tz = tmp4[1];
    p.mode = 2;
    p.edge = this.rng.chance(0.5) ? 1 : -1;
    p.dodge = 0;
  }

  private giveUp(p: Ped, c: Ctx, partnerToo: boolean): void {
    void c;
    this.stats.gaveUp++;
    const q = p.st?.partner;
    this.release(p);
    this.unshow(p.st); // (npcsit2)
    p.st = null;
    p.r = 0.35;
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
    if (!p.leader) this.toStreet(p);
    if (partnerToo && q?.st && q.st.phase < 2) this.giveUp(q, c, false);
  }

  /** In a fight now (punched, scared, launched, provoked): off the seat, the brawl code moves it from here on. */
  private interrupt(p: Ped, c: Ctx): void {
    const st = p.st!;
    this.stats.interrupted++;
    const seated = st.phase >= 1;
    const mode = p.fight?.mode;
    if (st.visit) this.report(st.visit, mode === "air" || mode === "down" ? 2 : 1); // (npcsit2) scared / knocked off: tell the others
    this.release(p);
    if (seated && mode !== "air" && mode !== "down") this.standNow(p, st, 0);
    else {
      p.st = null;
      p.r = 0.35;
      const i = this.list.indexOf(p);
      if (i >= 0) this.list.splice(i, 1);
    }
    // after the fight: back to the street (not a dash across the square to its old road cursor)
    if (!p.leader) this.toStreet(p);
    void c;
  }

  /** Jump up right now (scared, chair gone, recruited): to the stand-up spot, drawn blending out of the seated pose. */
  standNow(p: Ped, st: SitState, reason = 1): void {
    // (npcsit2) reason: relayed to the other players (1 left / scared, 3 chair taken; 0 = not: already relayed / from the relay)
    if (st.visit) {
      if (reason > 0) this.report(st.visit, reason);
      else this.done(st.visit);
    }
    this.release(p);
    const seated = st.phase >= 1;
    if (seated) {
      standSpot(st.hx, st.hz, st.yaw, this.sw, V);
      p.stUp = { ox: p.x - V.x, oz: p.z - V.z, yaw: p.yaw, h: st.h, t: 0, k0: st.phase === 2 ? 1 : smooth(st.t / st.td) };
      p.x = V.x;
      p.z = V.z;
      p.y = this.world.heightAt(p.x, p.z);
    }
    p.st = null;
    p.r = 0.35;
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
  }

  private tip(p: Ped, c: Ctx): void {
    const st = p.st!;
    if (st.visit) this.report(st.visit, 2); // (npcsit2)
    this.release(p);
    p.st = null;
    p.r = 0.35;
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
    this.stats.tipped++;
    // over backwards, off the seat
    const bx = Math.sin(st.yaw),
      bz = Math.cos(st.yaw);
    p.yaw = st.yaw;
    this.brawl()?.launch(c, p, bx * 1.6, 1.4, bz * 1.6, 2.5);
    if (!p.leader) this.toStreet(p);
  }

  private release(p: Ped): void {
    if (p.st) releaseSlot(p.st.slot, p);
  }
  /** The ped is gone / reused: forget its seat. */
  forget(p: Ped): void {
    this.unshow(p.st); // (npcsit2) despawned / reused before its end: it may be shown again (seated, if unseen)
    this.release(p);
    p.st = null;
    p.stUp = null;
    p.r = 0.35;
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
  }
  private drop(p: Ped, i: number): void {
    this.unshow(p.st); // (npcsit2)
    this.release(p);
    p.st = null;
    p.r = 0.35;
    this.list.splice(i, 1);
  }

  private say(c: Ctx, p: Ped, text: string): void {
    c.say(text, p.x, p.y + p.h * (p.st && p.st.phase >= 1 ? 0.75 : 1) + 0.3, p.z, true, roleName(p.role));
  }

  // ------------------------------------------------------------------ (npcsit2) presenting the shared schedule

  /** the live weather as a schedule sample (offline / no glue: one player, the weather they see) */
  private liveWx = (): WxSample => {
    const w = weather as unknown as { wxKind?: string | null; wxK?: number; tempC?: number };
    return { snow: weather.snow, wind: Math.hypot(weather.windX, weather.windZ), kind: w.wxKind ?? null, k: w.wxK ?? 1, tempC: w.tempC };
  };
  /** compact relay id of a visit: [seat hash, slot, window mod 1e6] (the relay takes numbers up to 1e7) */
  private static hashOf(seat: string): number {
    return keyHash(seat) % 9999991;
  }
  private cid(v: Visit): string {
    return `${Sitters.hashOf(v.seat)}|${v.slot}|${v.k % 1e6}`;
  }
  /** over here (ended, cancelled, the slot taken by a player): never shown again */
  private done(v: Visit): void {
    this.vst.set(visitId(v.seat, v.slot, v.k), { s: 2, k: v.k });
  }
  /** its walker is gone before the end (despawned, reused): it may be shown again */
  private unshow(st: SitState | null | undefined): void {
    const v = st?.visit;
    if (!v) return;
    const id = visitId(v.seat, v.slot, v.k);
    if (this.vst.get(id)?.s === 1) this.vst.delete(id);
  }
  /** cut short here (scared, knocked off, chair taken, left for a bus): cancel it for every other player too */
  private report(v: Visit, reason: number): void {
    const id = visitId(v.seat, v.slot, v.k);
    if (this.vst.get(id)?.s === 2) return;
    this.done(v);
    this.sched.cancelledHere++;
    if (!this.send) return;
    const key = `${v.k % 1e6}|${reason}`;
    let a = this.outbox.get(key);
    if (!a) this.outbox.set(key, (a = []));
    a.push(Sitters.hashOf(v.seat), v.slot);
  }
  /** relay the batch: [kMod, reason, hash, slot, hash, slot, hash, slot] (the relay carries up to 8 numbers) */
  private flush(): void {
    if (!this.outbox.size || !this.send) return;
    for (const [key, a] of this.outbox) {
      const [km, why] = key.split("|").map(Number);
      for (let i = 0; i < a.length; i += 6) {
        this.send([km, why, ...a.slice(i, i + 6)]);
        this.sched.sent++;
      }
    }
    this.outbox.clear();
  }
  /** Another player's interruption (glue: the quest relay): that sitter gets up and goes; never shown again here. */
  onRemote(data: unknown[]): void {
    const km = Number(data[0]),
      why = Number(data[1]);
    if (!Number.isFinite(km) || !Number.isFinite(why)) return;
    const c = this.lastC;
    for (let i = 2; i + 1 < data.length; i += 2) {
      const h = Number(data[i]),
        slot = Number(data[i + 1]);
      if (!Number.isFinite(h) || !Number.isFinite(slot)) continue;
      const id = `${h}|${slot}|${km}`;
      this.sched.received++;
      this.cancelled.set(id, Number.isFinite(this.nowW) ? Math.floor(this.nowW / WIN) : km);
      for (const p of this.list) {
        const st = p.st,
          v = st?.visit;
        if (!st || !v || this.cid(v) !== id) continue;
        if (st.phase === 0) {
          this.done(v);
          if (c) this.giveUp(p, c, false);
        } else if (st.phase === 3) this.done(v);
        else {
          this.standNow(p, st, 0);
          // a jump and a dash off (scared / knocked off), a cross word (chair taken), or just off (a bus)
          if (c && why === 3) this.brawl()?.provoke(c, p, this.rng.pick(CHAIR_GONE), 0.1);
          else if (why === 1 || why === 2) this.brawl()?.scare(p, 4);
          else if (!p.leader) this.toStreet(p);
        }
        break;
      }
    }
  }
  private lastC: Ctx | null = null;
  /** debug: walk-ins that never made it (left = m still to go, walked = s on the way, held = s held up, late = s past the start) */
  readonly lostLog: { id: string; left: number; walked: number; held: number; late: number }[] = [];

  /** Who should be on the seats near the player now (or in a few s): bring them in. Twice a second. */
  /** (freeze) hidden-spot searches left this schedule tick (each is up to 24 probes; failures retry every 0.5 s) */
  private spotBudget = 0;
  private schedule(c: Ctx): void {
    this.lastC = c;
    this.spotBudget = 3; // (freeze)
    const now = this.nowW;
    const k = Math.floor(now / WIN);
    if (k !== this.lastK) {
      this.lastK = k;
      for (const key of this.memo.keys()) if (Number(key.slice(key.lastIndexOf("#") + 1)) < k - 1) this.memo.delete(key);
      for (const [id, e] of this.vst) if (e.k < k - 1) this.vst.delete(id);
      for (const [id, kk] of this.cancelled) if (kk < k - 2) this.cancelled.delete(id);
    }
    // Low shows the lowest-priority-number visits only (a subset of what High shows, never somebody else)
    const t = quality.tier;
    const frac = t === "low" ? 0.5 : t === "medium" ? 0.75 : 1;
    const wx = (t: number) => this.wxAt?.(t) ?? this.liveWx();
    const cands = this.cands;
    cands.length = 0;
    const k1 = now > (k + 1) * WIN - LEAD ? k + 1 : k;
    const look = (key: string, n: number, seat: SeatSpot | null, ch: Sitters["cands"][number]["ch"]) => {
      for (let kk = k; kk <= k1; kk++) {
        const mk = `${key}#${kk}`;
        let vs = this.memo.get(mk);
        if (!vs) this.memo.set(mk, (vs = visitsFor(key, n, kk, wx)));
        for (const v of vs) {
          if (v.prio >= frac || now < v.start - LEAD || now > v.end - 3) continue;
          const id = visitId(v.seat, v.slot, v.k);
          const e = this.vst.get(id);
          if (e?.s === 2 || this.cancelled.has(this.cid(v))) continue;
          cands.push({ v, id, seat, ch, shown: e?.s === 1 });
        }
      }
    };
    for (const st of seatsNear(c.px, c.pz, SCHED_R, this.near)) look(st.key, slotsOf(st), st, null);
    this.chairs ??= crimeSpots(this.world)
      .weapons.filter((w) => w.w === "chair")
      .map((w) => ({ key: w.key, x: w.x + Math.sin(w.yaw) * 0.03, z: w.z + Math.cos(w.yaw) * 0.03, yaw: w.yaw }));
    for (const ch of this.chairs) if (Math.abs(ch.x - c.px) < SCHED_R && Math.abs(ch.z - c.pz) < SCHED_R) look(ch.key, 1, null, ch);
    if (!cands.length) return;
    // the cap goes to the lowest priority numbers among everything due here now (shown or not): two players at the
    // same spot pick the same people, whatever each already shows. One that cannot come in yet keeps its place.
    let room = this.cap(c) - this.list.length;
    for (const q of cands) if (q.shown) room++;
    cands.sort((a, b) => a.v.prio - b.v.prio || (a.id < b.id ? -1 : 1));
    for (const q of cands) {
      if (room <= 0) break;
      room--;
      if (!q.shown) this.activate(c, q.v, q.id, q.seat, q.ch);
    }
  }

  private activate(c: Ctx, v: Visit, id: string, seat: SeatSpot | null, ch: Sitters["cands"][number]["ch"]): boolean {
    let hx: number, hz: number, yaw: number, h: number, kid: number, slot: string;
    if (seat) {
      const q = slotAt(seat, v.slot);
      hx = q.x;
      hz = q.z;
      yaw = seat.yaw;
      h = slotHeight(seat, this.world.heightAt(hx, hz));
      kid = seat.kid ?? -1;
      slot = slotKeyOf(seat, v.slot);
      // no seat there (a planter rim sunk into the slope): nobody comes for this one
      if (!sittable(h)) {
        this.done(v);
        return false;
      }
    } else if (ch) {
      if (seatUse.gone?.(ch.key)) return false; // picked up by a player here: try again when it is back
      hx = ch.x;
      hz = ch.z;
      yaw = ch.yaw;
      h = 0.47;
      kid = -1;
      slot = ch.key;
    } else return false;
    if (kid >= 0 && propsRegistry.current?.knockedDown(kid)) return false;
    // a player sits there: everyone sees that, so everyone skips this visit
    if (this.playerAt(c, hx, hz)) {
      this.sched.displaced++;
      this.done(v);
      return false;
    }
    if (slotClaim(slot)) return false; // a debug plant / a leftover sitter still getting up: next tick
    const now = this.nowW;
    const hy = this.world.heightAt(hx, hz);
    standSpot(hx, hz, yaw, this.sw, V);
    const ax = V.x,
      az = V.z;
    // late (it should be sitting already) and nobody sees the seat: already seated; otherwise it walks in from out of sight
    const seatedNow = now >= v.start && (this.fillT > 0 || unseen(c, hx, hy + 0.5, hz));
    // under way, the seat in view: walk in late only if there is a good while left (else wait till nobody looks)
    if (!seatedNow && now > v.start && v.end - now < 30) return false;
    let p: Ped | null = null;
    if (seatedNow) p = this.spawn!(hx, hz, yaw, v);
    else {
      if (this.spotBudget-- <= 0) return false; // (freeze) cap the searches per tick; the rest try again next tick
      const spot = this.hiddenSpot(c, ax, az, yaw, v, now);
      if (!spot) {
        this.sched.noSpot++;
        return false;
      }
      p = this.spawn!(spot[0], spot[1], Math.atan2(-(ax - spot[0]), -(az - spot[1])), v);
    }
    if (!p) return false;
    claimSlot(slot, p, seatedNow);
    const st: SitState = {
      slot,
      seat: v.seat,
      kind: v.kind,
      kid,
      hx,
      hz,
      hy,
      yaw,
      h,
      ax,
      az,
      phase: seatedNow ? 2 : 0,
      t: seatedNow ? now - v.start : 0,
      dur: v.end - v.start,
      act: v.act,
      partner: null,
      lead: v.mate < 0 || v.slot < v.mate,
      chkT: this.rng.range(0, 0.5),
      said: false,
      look: this.lookYaw(hx, hz, yaw),
      sx: 0,
      sz: 0,
      syaw: 0,
      td: seatedNow ? 1 : 0,
      then: "",
      bus: null,
      visit: v,
    };
    if (st.act === "watch" && Number.isNaN(st.look)) st.act = "rest";
    if (seatedNow) {
      p.x = hx;
      p.z = hz;
      p.y = hy;
      p.yaw = yaw;
      p.r = 0.22;
      p.moving = 0;
      this.sched.seatedLate++;
    } else this.sched.walkedIn++;
    p.st = st;
    this.list.push(p);
    this.vst.set(id, { s: 1, k: v.k });
    this.sched.shown++;
    // a pair: each knows the other (the talk pose turns to it)
    if (v.mate >= 0)
      for (const q of this.list) {
        const w = q.st?.visit;
        if (q !== p && w && w.seat === v.seat && w.k === v.k && w.slot === v.mate) {
          st.partner = q;
          q.st!.partner = p;
        }
      }
    return true;
  }

  /** Where a walker can appear unseen and walk straight to (ax, az) in about the time left (or next to its partner). */
  private hiddenSpot(c: Ctx, ax: number, az: number, yaw: number, v: Visit, now: number): [number, number] | null {
    // the partner of a pair already walking there: come along with it
    if (v.mate >= 0)
      for (const q of this.list) {
        const w = q.st?.visit;
        if (!w || w.seat !== v.seat || w.k !== v.k || w.slot !== v.mate || q.st!.phase !== 0) continue;
        const rx = Math.cos(q.yaw) * 0.8,
          rz = -Math.sin(q.yaw) * 0.8;
        if (this.walls.blocked(q.x + rx, q.z + rz, 0.3) < 0 && unseen(c, q.x + rx, q.y, q.z + rz)) return [q.x + rx, q.z + rz];
      }
    const want = clamp((v.start - 4 - now) * 1.2, 18, 70);
    const ay = this.world.heightAt(ax, az);
    for (let i = 0; i < 24; i++) {
      // from in front of the seat (round the back means round the bench / table): within ~75° of where it faces;
      // then from anywhere; the last tries accept props on the way (a held-up walker slips past them)
      const a = i < 10 ? yaw + Math.PI + this.rng.range(-1.3, 1.3) : this.rng.next() * Math.PI * 2;
      const d = i < 6 ? want * this.rng.range(0.8, 1.2) : this.rng.range(18, Math.max(20, Math.min(80, (v.start + 10 - now) * 1.8)));
      let x = ax + Math.sin(a) * d,
        z = az + Math.cos(a) * d;
      // on a street / path where there is one (that is where people come from)
      const cur = this.net.nearest(x, z, 20);
      if (cur) {
        this.net.sample(cur, tmp4);
        x = tmp4[0];
        z = tmp4[1];
      }
      if (this.walls.blocked(x, z, 0.4) >= 0) continue;
      const y = this.world.heightAt(x, z);
      if (Math.abs(y - ay) > 4) continue;
      if (!(this.fillT > 0) && !spawnHidden(c, x, y, z, 380, 15)) continue;
      // a clear straight walk: no building (every 1.5 m), no prop (a bench, a table) before the last metre
      const len = Math.hypot(ax - x, az - z);
      let ok = true;
      for (let dd = 0.75; dd < len && ok; dd += 1.5) if (this.walls.blocked(ax + ((x - ax) * dd) / len, az + ((z - az) * dd) / len, 0.3) >= 0) ok = false;
      if (i < 18)
        for (let dd = 1.3; dd < len && ok; dd += 0.8) {
          V.set(ax + ((x - ax) * dd) / len, 0, az + ((z - az) * dd) / len);
          if (this.world.collide(V, 0.3)) ok = false;
        }
      if (ok) return [x, z];
    }
    return null;
  }

  /** Debug / tests: the scheduled visits on the seats near (x, z) at world minute t (default now), shown here or not. */
  visitsNear(x: number, z: number, r = 60, t = this.nowW): (Visit & { id: string; shown: number })[] {
    const out: (Visit & { id: string; shown: number })[] = [];
    if (!Number.isFinite(t)) return out;
    const k = Math.floor(t / WIN);
    const wx = (t: number) => this.wxAt?.(t) ?? this.liveWx();
    const add = (key: string, n: number) => {
      for (const v of visitsFor(key, n, k, wx)) {
        const id = visitId(v.seat, v.slot, v.k);
        out.push({ ...v, id, shown: this.vst.get(id)?.s ?? 0 });
      }
    };
    for (const st of seatsNear(x, z, r, [])) add(st.key, slotsOf(st));
    this.chairs ??= crimeSpots(this.world)
      .weapons.filter((w) => w.w === "chair")
      .map((w) => ({ key: w.key, x: w.x + Math.sin(w.yaw) * 0.03, z: w.z + Math.cos(w.yaw) * 0.03, yaw: w.yaw }));
    for (const ch of this.chairs) if (Math.hypot(ch.x - x, ch.z - z) < r) add(ch.key, 1);
    return out;
  }
  /** Debug: the schedule tick's counters + now */
  schedInfo(): { now: number; k: number; cancelled: number; memo: number } & Sitters["sched"] {
    return { ...this.sched, now: this.nowW, k: Math.floor(this.nowW / WIN), cancelled: this.cancelled.size, memo: this.memo.size };
  }

  // ------------------------------------------------------------------ drawing

  /** Pose of a ped sitting down / seated / getting up (phase >= 1). */
  pose(p: Ped, out: Pose, c: Ctx, lod: number): void {
    const st = p.st!;
    if (st.phase === 2) {
      this.seatedPose(p, st, out, c, lod);
      return;
    }
    // blend standing <-> seated
    idlePose(out, c.time, 5, p.seed);
    const k = st.phase === 1 ? smooth((st.t / st.td - 0.25) / 0.75) : 1 - smooth(st.t / st.td / 0.85);
    if (k <= 0) return;
    this.seatedPose(p, st, this.sitPose, c, 1);
    mixPose(out, this.sitPose, k);
    // a hand on the knee pushing up / lowering down: lean forward mid-way
    out.torsoPitch += Math.sin(Math.PI * k) * 0.35;
  }

  /** A ped that just jumped up (fight state): blend its brawl pose out of the seated one. Returns the remaining blend (0 = done). */
  upBlend(p: Ped, out: Pose, c: Ctx): number {
    const u = p.stUp!;
    u.t += c.dt;
    const k = u.k0 * (1 - smooth(u.t / 0.35));
    if (k <= 0) {
      p.stUp = null;
      return 0;
    }
    benchPose(this.sitPose, c.time, p.seed, u.h, p.look.scale);
    // out = brawl pose; mix towards the seated one
    const keep = newPoseCache;
    Object.assign(keep, out);
    Object.assign(out, this.sitPose);
    mixPose(out, keep, 1 - k);
    return k;
  }

  private seatedPose(p: Ped, st: SitState, o: Pose, c: Ctx, lod: number): void {
    // (npcsit2) a scheduled sitter moves on the shared clock (since its start): the same sip / glance / laugh on every screen
    const t = st.visit && Number.isFinite(this.nowW) ? this.nowW - st.visit.start : c.time,
      s = p.seed;
    benchPose(o, t, s, st.h, p.look.scale);
    // the seated pose's feet swing on a sine: hold them instead, moving now and then
    benchLegs(o, st.h, p.look.scale, 0.5 + 0.5 * hold(t, s, 9, 1), 0.5 + 0.5 * hold(t, s, 11, 2));
    o.headYaw = 0.55 * hold(t, s, 5.5, 4);
    o.headPitch = 0.08 + 0.06 * hold(t, s, 8, 5);
    if (lod >= 1 || quality.tier === "low") {
      // plain: arms on the thighs, a cup / phone if that is what it is doing
      if (st.act === "phone") o.phone = true;
      if (st.act === "drink" || st.act === "snack") o.cup = true;
      this.talkHead(p, o, c);
      return;
    }
    // weight shift + breathing
    const shift = hold(t, s, 7, 3);
    o.rootRoll = 0.03 * shift;
    o.torsoRoll = -0.025 * shift;
    o.legOutL = 0.08 + 0.05 * Math.max(0, shift);
    o.legOutR = 0.08 + 0.05 * Math.max(0, -shift);
    o.torsoPitch += 0.012 * Math.sin(t * 1.55 + s * 2);
    switch (st.act) {
      case "rest": {
        // now and then elbows on the knees; sometimes arms folded against the cold; a glance at the mitts
        const lean = Math.max(0, hold(t, s, 14, 6));
        const fold = hold(t, s, 19, 9) > 0.45 ? 1 : 0;
        o.torsoPitch += 0.38 * lean;
        o.headPitch -= 0.3 * lean;
        if (fold) {
          o.shL = 0.36;
          o.shR = 0.3;
          o.armOutL = o.armOutR = 0.2;
          o.elbowL = o.elbowR = 1.65;
          o.twistL = o.twistR = 1.2;
        } else {
          o.shL = o.shR = 0.35 + 0.45 * lean;
          o.elbowL = o.elbowR = 0.9 + 0.5 * lean;
          const g = pulse(t, s, 13, 10, 1.8, 0.5);
          o.shR += g * 0.5;
          o.elbowR += g * 0.8;
          o.headPitch += g * 0.35;
          o.headYaw *= 1 - g;
        }
        break;
      }
      case "phone": {
        o.phone = true;
        const up = pulse(t, s, 12, 11, 2.6, 0.6);
        o.torsoPitch += 0.12 * (1 - up);
        o.shR = 0.55;
        o.elbowR = 1.7;
        o.armOutR = 0.05;
        o.twistR = 0.5;
        o.shL = 0.5;
        o.elbowL = 1.5;
        o.twistL = 0.45;
        o.headPitch = 0.5 * (1 - up) + 0.05;
        o.headYaw *= up;
        break;
      }
      case "snack":
      case "drink": {
        // a hot drink in the right hand, a sip now and then; a bite of a munkki with the left (snack)
        o.cup = true;
        const sip = pulse(t, s, 7, 12, 1.7, 0.7);
        o.shR = 0.45 + sip * 0.85;
        o.elbowR = 1.45 + sip * 0.75;
        o.armOutR = 0.2 - sip * 0.12;
        o.headPitch -= sip * 0.3;
        if (st.act === "snack") {
          const bite = pulse(t, s + 0.3, 9, 13, 1.3, 0.6);
          o.shL = 0.4 + bite * 0.95;
          o.elbowL = 1.3 + bite * 0.95;
          o.armOutL = 0.1 - bite * 0.15;
          o.headPitch += bite * 0.1;
        }
        break;
      }
      case "watch": {
        // looking up at the slopes (the nearest lift), the odd point and grin at somebody falling
        const rel = clamp(angDiff(p.yaw, st.look), -1.4, 1.4);
        o.torsoYaw = rel * 0.3;
        o.headYaw = rel * 0.55 + 0.22 * hold(t, s, 4, 7);
        o.headPitch = -0.12 + 0.05 * hold(t, s, 6, 8);
        const pt = pulse(t, s, 16, 14, 1.8, 0.35);
        if (pt > 0) {
          o.shR = 0.4 + pt * 1.2;
          o.elbowR = 0.9 - pt * 0.7;
          o.armOutR = 0.1;
          if (pt > 0.5) o.expr = 2;
        }
        break;
      }
      case "talk": {
        const q = st.partner;
        let side = st.lead ? 1 : -1;
        if (q) side = (q.x - p.x) * Math.cos(p.yaw) - (q.z - p.z) * Math.sin(p.yaw) > 0 ? -1 : 1;
        o.torsoYaw = side * 0.22;
        o.headYaw = side * (0.75 + 0.15 * hold(t, s, 3, 15));
        // take turns: one talks (hands, mouth) while the other listens (nods)
        const talking = Math.sin(t * 0.42 + (st.lead ? 0 : Math.PI)) > 0;
        if (talking) {
          const g = Math.max(0, Math.sin(t * 0.8 + s * 5));
          o.shR = 0.35 + g * (0.4 + 0.25 * Math.sin(t * 5.1 + s));
          o.elbowR = 1.0 + g * 0.5;
          o.armOutR = 0.2 + g * 0.15;
          if (g > 0.2 && Math.sin(t * 9.3 + s * 3) > 0.1) o.expr = 1;
        } else o.headPitch += 0.12 * pulse(t, s, 3, 16, 0.6, 0.6);
        if (pulse(t, s, 11, 17, 1.4, 0.3) > 0.3) o.expr = 2; // a laugh
        break;
      }
      case "slump": {
        const side = hash01(Math.floor(s * 100), 3) < 0.5 ? -1 : 1;
        const jerk = pulse(t, s, 20, 18, 1.3, 0.5);
        o.torsoPitch = 0.5 + 0.05 * Math.sin(t * 0.4 + s) - 0.3 * jerk;
        o.torsoRoll = 0.18 * side;
        o.rootRoll = 0.05 * side + 0.04 * Math.sin(t * 0.3 + s);
        o.headPitch = 0.6 - 0.6 * jerk;
        o.headYaw = 0.2 * side + 0.3 * jerk * Math.sin(t * 3);
        o.shL = o.shR = -0.05;
        o.armOutL = o.armOutR = 0.32;
        o.elbowL = o.elbowR = 0.25;
        o.legOutL = o.legOutR = 0.3;
        o.kneeL = 0.85;
        o.kneeR = 1.0;
        break;
      }
      case "wait": {
        // arms folded, looking down the road for the bus, checking the phone (the time) every so often
        const ph = pulse(t, s, 15, 19, 4, 0.5);
        o.headYaw = 1.05 * hold(t, s, 6, 20);
        if (ph > 0.2) {
          o.phone = true;
          o.shR = 0.55;
          o.elbowR = 1.7;
          o.twistR = 0.5;
          o.shL = 0.36;
          o.elbowL = 1.65;
          o.twistL = 1.2;
          o.armOutL = 0.2;
          o.headPitch = 0.45;
          o.headYaw *= 0.2;
        } else {
          o.shL = 0.36;
          o.shR = 0.3;
          o.armOutL = o.armOutR = 0.2;
          o.elbowL = o.elbowR = 1.65;
          o.twistL = o.twistR = 1.2;
        }
        break;
      }
      case "swing": {
        // a kid on the swing: legs kick, hands on the chains
        const w = Math.sin(t * 2.3 + s);
        o.kneeL = o.kneeR = 0.85 + 0.45 * w;
        o.hipL = o.hipR = 1.45 + 0.15 * w;
        o.torsoPitch = -0.08 * w;
        o.shL = o.shR = 1.25;
        o.armOutL = o.armOutR = 0.22;
        o.elbowL = o.elbowR = 1.2;
        break;
      }
    }
    this.talkHead(p, o, c);
  }

  /** talked to: the head (and a little of the chest) turns to the player */
  private talkHead(p: Ped, o: Pose, c: Ctx): void {
    if (p.talkT <= 0) return;
    const rel = clamp(angDiff(p.yaw, Math.atan2(-(c.px - p.x), -(c.pz - p.z))), -1.4, 1.4);
    o.headYaw = rel * 0.7;
    o.torsoYaw = rel * 0.3;
    o.headPitch = -0.05;
  }

  // ------------------------------------------------------------------ debug / tests (window.__npcsit)

  /**
   * Debug: where each seated sitter is drawn, from its seated pose now: the ground under its hips, the seat height it
   * sits at, its size, its hip joint and the lower of its boot soles (world heights; the legs' small outward splay ignored).
   */
  seatedLegs(): { slot: string; x: number; z: number; ground: number; h: number; scale: number; hipY: number; soleY: number }[] {
    const c = this.lastC;
    const out: { slot: string; x: number; z: number; ground: number; h: number; scale: number; hipY: number; soleY: number }[] = [];
    if (!c) return out;
    const o = this.legsPose;
    for (const p of this.list) {
      const st = p.st;
      if (!st || st.phase !== 2) continue;
      this.seatedPose(p, st, o, c, 0);
      const sc = p.look.scale;
      const hip = HIP_H - o.crouch;
      const ankle = (a: number, k: number) => hip - THIGH * Math.cos(a) - SHIN * Math.cos(a - k);
      const sole = Math.min(ankle(o.hipL, o.kneeL), ankle(o.hipR, o.kneeR)) - (HIP_H - THIGH - SHIN);
      out.push({ slot: st.slot, x: p.x, z: p.z, ground: this.world.heightAt(p.x, p.z), h: st.h, scale: sc, hipY: p.y + hip * sc, soleY: p.y + sole * sc });
    }
    return out;
  }

  /** Debug: up to n peds near the player go and sit on seats near them (ignores hour / weather / appetite). */
  goNear(c: Ctx, peds: Ped[], n: number, r = 40): number {
    let k = 0;
    for (const p of peds) {
      if (k >= n) break;
      if (!p.active || p.leader || p.st || Math.hypot(p.x - c.px, p.z - c.pz) > r) continue;
      if (p.friends && p.friends.length > 1) continue;
      if (this.consider(p, c, null, true)) k++;
    }
    return k;
  }
  /** Debug: put ped p straight onto a free slot of the seat `seatKey` (slot index i or the first free one). */
  plant(
    c: Ctx,
    p: Ped,
    seat: SeatSpot | { key: string; x: number; z: number; yaw: number; h?: number },
    i = -1,
    act: SitAct = "rest",
    dur = 600,
  ): string | null {
    const isSeat = "w" in seat;
    const n = isSeat ? slotsOf(seat as SeatSpot) : 1;
    for (let k = 0; k < n; k++) {
      if (i >= 0 && k !== i) continue;
      const q = isSeat ? slotAt(seat as SeatSpot, k) : { x: seat.x, z: seat.z };
      const key = isSeat ? slotKeyOf(seat as SeatSpot, k) : seat.key;
      const hy = this.world.heightAt(q.x, q.z);
      const seatH = isSeat ? slotHeight(seat as SeatSpot, hy) : (seat.h ?? 0.47);
      if (!sittable(seatH) || !this.slotFree(c, key, q.x, q.z, null)) continue;
      if (p.st) this.forget(p);
      if (p.friends) {
        const j = p.friends.indexOf(p);
        if (j >= 0) p.friends.splice(j, 1);
        p.friends = null;
      }
      p.leader = null;
      claimSlot(key, p, true);
      standSpot(q.x, q.z, seat.yaw, this.sw, V);
      p.st = {
        slot: key,
        seat: seat.key,
        kind: kindOf(seat.key),
        kid: (seat as SeatSpot).kid ?? -1,
        hx: q.x,
        hz: q.z,
        hy,
        yaw: seat.yaw,
        h: seatH,
        ax: V.x,
        az: V.z,
        phase: 2,
        t: 0,
        dur,
        act,
        partner: null,
        lead: true,
        chkT: 0.5,
        said: false,
        look: this.lookYaw(q.x, q.z, seat.yaw),
        sx: 0,
        sz: 0,
        syaw: 0,
        td: 1,
        then: "",
        bus: null,
        visit: null,
      };
      if (act === "watch" && Number.isNaN(p.st.look)) p.st.act = "rest";
      p.x = q.x;
      p.z = q.z;
      p.y = hy;
      p.yaw = seat.yaw;
      p.r = 0.22;
      p.mode = 0;
      p.fight = null;
      this.list.push(p);
      return key;
    }
    return null;
  }
  /** Debug: everybody seated gets up now (or the ones on `seat`). */
  upAll(seat?: string): number {
    let n = 0;
    for (const p of this.list)
      if (p.st && p.st.phase === 2 && (!seat || p.st.seat === seat)) {
        p.st.t = p.st.dur;
        if (p.st.visit) p.st.dur = -1; // (npcsit2)
        if (p.st.partner) p.st.partner = null;
        n++;
      }
    return n;
  }
  /** Debug: drop every sitter at once (tests that need empty benches). */
  clear(): void {
    for (const p of [...this.list])
      if (p.st) {
        const st = p.st;
        if (st.visit) this.done(st.visit); // (npcsit2) not straight back
        this.release(p);
        if (st.phase >= 1) {
          p.x = st.ax;
          p.z = st.az;
          p.y = this.world.heightAt(p.x, p.z);
        }
        this.forget(p);
        if (!p.leader) this.toStreet(p);
      }
  }
  /** Debug: sitters as plain data. */
  snapshot(): {
    slot: string;
    seat: string;
    kind: SeatKind;
    act: SitAct;
    phase: number;
    t: number;
    dur: number;
    x: number;
    z: number;
    role: string | null;
    fight: string | null;
    id: string | null;
    seed: number;
    vseed: number;
    start: number;
    end: number;
    mate: number;
    sinceStart: number;
  }[] {
    return this.list.map((p) => {
      const v = p.st!.visit;
      return {
        slot: p.st!.slot,
        seat: p.st!.seat,
        kind: p.st!.kind,
        act: p.st!.act,
        phase: p.st!.phase,
        t: p.st!.t,
        dur: p.st!.dur,
        x: p.x,
        z: p.z,
        role: p.role,
        fight: p.fight?.mode ?? null,
        id: v ? visitId(v.seat, v.slot, v.k) : null,
        seed: p.seed,
        vseed: v?.seed ?? -1,
        start: v?.start ?? NaN,
        end: v?.end ?? NaN,
        mate: v?.mate ?? -1,
        sinceStart: v ? this.nowW - v.start : NaN,
      };
    });
  }
}

const newPoseCache = newPose();
