import type { QuestOp } from "../net/protocol";
import { modT } from "./proto";
import * as THREE from "three";
import type { World } from "../types";
import type { Ctx } from "../npc/common";
import { lodFor, unseen } from "../npc/common";
import type { Body, NpcSystem } from "../npc";
import { hash01, Rng } from "../npc/rng";
import { makeLook } from "../npc/look";
import { newPose, type Look, type Pose } from "../npc/rig";
import { IDLE_CHAT, crashPose, idlePose, stridePhase, walkPose } from "../npc/anim";
import { tossPose } from "../player/throwables";
import type { Places } from "../events/places";
import { FORT_D, type Forts } from "./forts";
import { arrivalSpot, forget, newWalker, putAt, sendTo, stepWalker, type Walker } from "./fighterWalk";
import { isPresent, setOff, stepClear } from "../events/steer";
import { H, SMALL, stepBall } from "./balls";

export const TEAM_NAMES = ["Red", "Blue"] as const;
export const TEAM_COL = ["#ff5a5a", "#5a8cff"] as const;
export const SIDE = 6;
export const ROUND_S = 60;
export const BREAK_S = 8;
export const GATHER_S = 10;
export const ROUNDS = 2;
export const OUT_S = 4;
export const CAP_PTS = 3;
export const RESULT_S = 8;
export const SEEN_M = 260;
/** a hit in the last second may still be on its way from a friend */
const SETTLE_MS = 1200;

export interface Spot {
  id: number;
  name: string;
  x: number;
  z: number;
  ax: number;
  az: number;
}

export type Ev =
  | { t: number; k: "hitP"; victim: number; by: number; slot: number; head: boolean }
  | { t: number; k: "hitN"; slot: number; by: number; head: boolean }
  | { t: number; k: "grab" | "cap" | "drop"; who: number; team: number };

/** The team of somebody who left the room: their number may soon be another player's. -1 is who only left the fight. */
export const GONE = -2;

export interface Entry {
  id: number;
  team: number;
  t: number;
}

const same = (a: Ev, b: Ev): boolean =>
  a.t === b.t &&
  a.k === b.k &&
  (a.k === "hitP"
    ? a.victim === (b as typeof a).victim
    : a.k === "hitN"
      ? a.by === (b as typeof a).by && a.slot === (b as typeof a).slot
      : a.who === (b as typeof a).who);
const order = (e: Ev): number => (e.k === "hitP" ? e.victim * 32 + 31 : e.k === "hitN" ? e.by * 32 + e.slot : e.who * 32 + 16 + e.team);

interface Seg {
  t: number;
  fx: number;
  fz: number;
  x: number;
  z: number;
  walk: number;
  cover: boolean;
  tw: number;
}

export interface Match {
  key: number;
  spot: Spot;
  seed: number;
  rounds: number;
  roundS: number;
  sched: boolean;
  host: number;
  roster: Entry[];
  log: Ev[];
  /** What came in live while the match's history was on its way. */
  fresh: { roster: Entry[]; log: Ev[] } | null;
  score: [number, number];
  hits: Map<number, number>;
  out: Map<string, number>;
  outFrom: Map<string, number>;
  flag: [number, number];
  plans: Map<number, Seg[]>;
  spawned: Set<string>;
  ended: boolean;
  /** over, and waiting for the last hits */
  settling: boolean;
  dirty: boolean;
  replayT: number;
  looks: Look[];
  poses: Pose[];
  bodies: (Body & { slot: number })[];
  /** Where each is drawn. The plan and the score are the same for everybody and never look at this. */
  walkers: Walker[];
  announced: Set<string>;
}

export interface FightOptions {
  world: World;
  npcs: NpcSystem;
  places: Places;
  forts: Forts;
  now: () => number;
  selfId: () => number;
  online: () => boolean;
  nick: (id: number) => string;
  send: (op: QuestOp, data: number[]) => boolean;
  npcThrow: (m: Match, slot: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, t0: number, lob: boolean, aim: number) => void;
  me: () => { x: number; y: number; z: number } | null;
  near: (id: number, at: Spot, metres: number) => boolean;
  other: (id: number) => { x: number; y: number; z: number } | null;
  say: (text: string, x: number, y: number, z: number) => void;
  /** Whether villagers' throws at this spot can be seen, heard or felt. Their own score never depends on it. */
  watched?: (at: Spot) => boolean;
}

/** an opener stands at the spot; what others send may be this late or early */
const OPENER_M = 60;
const EARLY_S = 5;
const EACH_ROSTER = 40;
const EACH_LOG = 200;
const LINES_HIT = ["Ouch!", "Got me!", "Argh!", "Lucky shot!", "Brrr!", "Not the face!"];
const LINES_THROW = ["Take that!", "Incoming!", "Hah!", "Lumisota!", "Eat snow!"];
const NAMES_SPOT = ["the village square", "the hotel yard", "the front slope bottom"];

const _o = [0, 0];
const _to = [0, 0];
const STANDS = { seg: null, rt: 0 };
const RUN_MPS = 3.6;
const SPRINT_MPS = 6;
/** They come from this far on the other side of the camera, where there is time enough. */
const COMES_FROM_M = 25;
const LEAVE_MPS = 1.35;
const TURN_RATE = 12;
/** Somebody who was not drawn for this long is put where the plan has them. */
const UNSEEN_MS = 1500;

export class Fight {
  readonly spots: Spot[] = [];
  readonly matches = new Map<number, Match>();
  joined = 0;
  readonly stats = { opened: 0, npcThrows: 0, npcHits: 0, playerHits: 0, caps: 0, ended: 0 };
  debugRoundS = 0;
  debugRounds = 0;
  readonly leavers: { b: Body & { slot: number }; a: Walker; look: Look; pose: Pose; t: number; won: number }[] = [];
  onResult: ((m: Match, won: boolean, draw: boolean, myHits: number) => void) | null = null;
  onLine: ((text: string, kind: "good" | "info") => void) | null = null;

  constructor(private o: FightOptions) {
    this.findSpots();
  }

  private findSpots(): void {
    const P = this.o.places;
    const w = this.o.world;
    const avoid: [number, number][] = [...P.sculptures, P.santa];
    const anchors: [number, number, string][] = [[P.square[0], P.square[1], NAMES_SPOT[0]]];
    if (P.hotels[0]) anchors.push([P.hotels[0][0], P.hotels[0][1], NAMES_SPOT[1]]);
    anchors.push([P.torch.base[0], P.torch.base[1], NAMES_SPOT[2]]);
    // A station deck is no collider, so keep arenas clear of both ends of every lift by distance.
    const stations: [number, number][] = [];
    for (const l of w.features.lifts) {
      const n = l.points.length;
      if (n > 0) stations.push([l.points[0][0], l.points[0][1]], [l.points[n - 1][0], l.points[n - 1][1]]);
    }
    const v = new THREE.Vector3();
    const ok = (cx: number, cz: number, ax: number, az: number): number => {
      const g0 = w.heightAt(cx, cz);
      let road = 0,
        n = 0;
      for (let u = -16; u <= 16; u += 2)
        for (let s = -7; s <= 7; s += 3.5) {
          const x = cx + ax * u - az * s,
            z = cz + az * u + ax * s;
          v.set(x, 0, z);
          if (w.collide(v, 0.9)) return -1;
          if (Math.abs(w.heightAt(x, z) - g0) > 2.2) return -1;
          for (const a of avoid) if (Math.hypot(a[0] - x, a[1] - z) < 7) return -1;
          for (const a of stations) if (Math.hypot(a[0] - x, a[1] - z) < 30) return -1;
          if (w.pisteAt(x, z)) return -1;
          if (w.isOnRoad(x, z)) road++;
          n++;
        }
      return road / n > 0.15 ? -1 : road / n;
    };
    const used: [number, number][] = [];
    for (const [ax0, az0, name] of anchors) {
      let best: Spot | null = null,
        bs = Infinity;
      for (let r = 0; r <= 90 && !best; r += 9) {
        const ring = r === 0 ? 1 : Math.round((r * Math.PI * 2) / 9);
        for (let i = 0; i < ring; i++) {
          const a = (i / ring) * Math.PI * 2;
          const cx = ax0 + Math.cos(a) * r,
            cz = az0 + Math.sin(a) * r;
          if (used.some((q) => Math.hypot(q[0] - cx, q[1] - cz) < 60)) continue;
          for (let k = 0; k < 4; k++) {
            const yaw = (k / 4) * Math.PI;
            const ax = Math.cos(yaw),
              az = Math.sin(yaw);
            const sc = ok(cx, cz, ax, az);
            if (sc < 0) continue;
            const score = sc + r * 0.002;
            if (score < bs) {
              bs = score;
              best = { id: this.spots.length, name, x: cx, z: cz, ax, az };
            }
          }
        }
      }
      if (best) {
        this.spots.push(best);
        used.push([best.x, best.z]);
      }
    }
  }

  spotNear(x: number, z: number, r: number): Spot | null {
    let best: Spot | null = null,
      bd = r;
    for (const s of this.spots) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  roundStart(m: Match, r: number): number {
    return m.key + r * (m.roundS + BREAK_S) * 1000;
  }
  endT(m: Match): number {
    return m.key + (m.rounds * m.roundS + (m.rounds - 1) * BREAK_S) * 1000;
  }
  roundAt(m: Match, t: number): number {
    if (t < m.key || t >= this.endT(m)) return -1;
    const k = Math.floor((t - m.key) / ((m.roundS + BREAK_S) * 1000));
    return t - this.roundStart(m, k) < m.roundS * 1000 ? k : -1;
  }
  phase(m: Match, t: number): "gather" | "round" | "break" | "result" | "gone" {
    if (t < m.key) return "gather";
    const e = this.endT(m);
    if (t >= e + RESULT_S * 1000) return "gone";
    if (t >= e) return "result";
    return this.roundAt(m, t) >= 0 ? "round" : "break";
  }

  at(spot: number, t = this.o.now()): Match | null {
    for (const m of this.matches.values()) if (m.spot.id === spot && this.phase(m, t) !== "gone") return m;
    return null;
  }

  private make(spot: Spot, key: number, seed: number, rounds: number, roundS: number, sched: boolean, host: number): Match {
    const rng = new Rng(seed * 31 + 7);
    const looks: Look[] = [];
    for (let i = 0; i < SIDE * 2; i++) {
      const lk = makeLook(rng, rng.chance(0.25) ? "kid" : rng.chance(0.5) ? "ski" : "street");
      const team = i < SIDE ? 0 : 1;
      const c = new THREE.Color(team ? "#2459d6" : "#d8262e");
      lk.jacket = c.clone().offsetHSL((rng.next() - 0.5) * 0.04, 0, (rng.next() - 0.5) * 0.12);
      lk.hat = c.clone().offsetHSL(0, -0.1, 0.12);
      looks.push(lk);
    }
    const m: Match = {
      key,
      spot,
      seed,
      rounds,
      roundS,
      sched,
      host,
      roster: [],
      log: [],
      fresh: null,
      score: [0, 0],
      hits: new Map(),
      out: new Map(),
      outFrom: new Map(),
      flag: [0, 0],
      plans: new Map(),
      spawned: new Set(),
      ended: false,
      settling: false,
      dirty: true,
      replayT: 0,
      looks,
      poses: looks.map(() => newPose()),
      bodies: looks.map((_, i) => ({ x: 0, y: 0, z: 0, yaw: 0, r: 0.34, h: 1.7, role: null, kind: "person" as const, fight: null, drunk: 0, slot: i })),
      walkers: looks.map(newWalker),
      announced: new Set(),
    };
    for (const b of m.bodies) b.react = { strike: () => this.o.say("Hey! Snowballs only!", b.x, b.y + 2, b.z), launch: () => false };
    return m;
  }

  open(spot: Spot): Match | null {
    const now = this.o.now();
    if (this.at(spot.id, now)) return null;
    const key = Math.round(now + GATHER_S * 1000);
    const seed = Math.floor(Math.random() * 1e6);
    const rounds = this.debugRounds || ROUNDS,
      roundS = this.debugRoundS || ROUND_S;
    const m = this.make(spot, key, seed, rounds, roundS, false, this.o.selfId());
    this.matches.set(key, m);
    this.stats.opened++;
    this.o.send("open", [spot.id, modT(key), seed, rounds, roundS]);
    return m;
  }

  scheduled(spotId: number, key: number, seed: number): Match | null {
    const spot = this.spots[spotId];
    if (!spot) return null;
    const have = this.matches.get(key);
    if (have) return have;
    const other = this.at(spotId);
    if (other && Math.abs(other.key - key) > 1000) return null;
    const m = this.make(spot, key, seed, ROUNDS, ROUND_S, true, 0);
    this.matches.set(key, m);
    return m;
  }

  /** Adds one event; a repeated one counts once, and the order is the same for everybody. */
  note(m: Match, e: Ev): void {
    e.t = Math.round(e.t);
    m.fresh?.log.push(e);
    if (m.log.some((q) => same(q, e))) return;
    m.log.push(e);
    m.log.sort((a, b) => a.t - b.t || order(a) - order(b));
    m.dirty = true;
  }
  enter(m: Match, r: Entry): void {
    r.t = Math.round(r.t);
    m.fresh?.roster.push(r);
    if (m.roster.some((q) => q.id === r.id && q.t === r.t && q.team === r.team)) return;
    m.roster.push(r);
    m.roster.sort((a, b) => a.t - b.t || a.id - b.id || a.team - b.team);
    m.dirty = true;
  }

  forget(): void {
    for (const m of this.matches.values()) this.walkOff(m);
    this.matches.clear();
    this.joined = 0;
  }
  /** Drops what was noted on the clock of a lost connection. */
  dropStray(m: Match): void {
    const from = m.key - 2 * GATHER_S * 1000;
    m.log = m.log.filter((e) => e.t >= from);
    m.roster = m.roster.filter((r) => r.t >= from);
    m.dirty = true;
  }
  allOut(m: Match, t: number): void {
    for (const id of new Set(m.roster.map((r) => r.id))) this.gone(m, id, t);
  }
  /** Notes that a player left the room; null when they were never in the match or it is noted already. */
  gone(m: Match, id: number, t: number): Entry | null {
    let last: Entry | null = null;
    for (const r of m.roster) if (r.id === id && r.t <= t) last = r;
    if (!last || last.team === GONE) return null;
    const left = { id, team: GONE, t };
    this.enter(m, left);
    return left;
  }

  private counts(m: Match, t: number): [number, number] {
    const team = new Map<number, number>();
    for (const r of m.roster)
      if (r.t <= t) {
        if (r.team < 0) team.delete(r.id);
        else team.set(r.id, r.team);
      }
    const c: [number, number] = [0, 0];
    for (const v of team.values()) c[v]++;
    return c;
  }
  teamOf(m: Match, id: number, t = Infinity): number {
    let team = -1;
    for (const r of m.roster) if (r.id === id && r.t <= t) team = r.team;
    return team;
  }
  active(m: Match, slot: number, t: number, c = this.counts(m, t)): boolean {
    const team = slot < SIDE ? 0 : 1;
    const side = Math.max(SIDE, c[0], c[1]);
    return slot % SIDE < Math.max(0, Math.min(SIDE, side - c[team]));
  }
  players(m: Match, t = Infinity): Map<number, number> {
    const team = new Map<number, number>();
    for (const r of m.roster)
      if (r.t <= t) {
        if (r.team < 0) team.delete(r.id);
        else team.set(r.id, r.team);
      }
    return team;
  }

  join(m: Match): number {
    const now = this.o.now();
    const me = this.o.selfId();
    const c = this.counts(m, now);
    const team = c[0] <= c[1] ? 0 : 1;
    this.enter(m, { id: me, team, t: now });
    this.joined = m.key;
    this.o.send("join", [modT(m.key), team, modT(now)]);
    return team;
  }

  leave(m: Match): void {
    const now = this.o.now();
    const me = this.o.selfId();
    if (this.teamOf(m, me) < 0) return;
    this.enter(m, { id: me, team: -1, t: now });
    if (m.flag[0] === me || m.flag[1] === me) this.event(m, "drop", m.flag[0] === me ? 0 : 1);
    if (this.joined === m.key) this.joined = 0;
    this.o.send("leave", [modT(m.key), modT(now)]);
  }

  event(m: Match, k: "grab" | "cap" | "drop", team: number): void {
    const now = this.o.now();
    const me = this.o.selfId();
    this.note(m, { t: now, k, who: me, team });
    this.o.send("mark", [modT(m.key), k === "grab" ? 2 : k === "cap" ? 3 : 4, team, 0, modT(now)]);
  }

  playerHit(m: Match, victim: number, by: number, slot: number, head: boolean, t: number): void {
    this.note(m, { t, k: "hitP", victim, by, slot, head });
  }
  npcHit(m: Match, slot: number, by: number, head: boolean, t: number, send: boolean): void {
    this.note(m, { t, k: "hitN", slot, by, head });
    if (send) this.o.send("mark", [modT(m.key), 1, slot, head ? 1 : 0, modT(t)]);
  }

  /** The match with this key, made if the spot is free; of two at one spot the earlier stays. */
  ensure(spotId: number, key: number, seed: number, rounds: number, roundS: number, sched: boolean, host = 0): Match | null {
    const spot = this.spots[spotId];
    const have = this.matches.get(key);
    if (!spot || have) return have ?? null;
    const other = this.at(spot.id);
    if (other) {
      if (other.key <= key || other.key <= this.o.now()) return null;
      this.matches.delete(other.key);
      if (this.joined === other.key) this.joined = 0;
    }
    const m = this.make(spot, key, seed, rounds, roundS, sched, host);
    this.matches.set(key, m);
    return m;
  }

  private believesOpen(id: number, d: number[], key: number): boolean {
    if (!this.mayBeOn(key, d[3], d[4])) return false;
    const spot = this.spots[d[0]];
    return !!spot && this.o.near(id, spot, OPENER_M);
  }
  /** Whether a match somebody tells about can be on now. */
  mayBeOn(key: number, rounds: number, roundS: number): boolean {
    const since = (this.o.now() - key) / 1000;
    return rounds <= ROUNDS && roundS <= ROUND_S && since > -(GATHER_S + EARLY_S) && since < rounds * (roundS + BREAK_S) + RESULT_S;
  }
  /** Every player's own entries are few, and none of them is from the future or from before the match. */
  private believes(m: Match, id: number, t: number): boolean {
    if (t > this.o.now() + EARLY_S * 1000 || t < m.key - 2 * GATHER_S * 1000) return false;
    let entries = 0,
      events = 0;
    for (const r of m.roster) if (r.id === id) entries++;
    for (const e of m.log) if (e.k !== "hitP" && (e.k === "hitN" ? e.by : e.who) === id) events++;
    return entries < EACH_ROSTER && events < EACH_LOG;
  }

  receive(id: number, op: string, d: number[], unwrap: (tMod: number) => number): void {
    if (op === "open") {
      if (!this.believesOpen(id, d, unwrap(d[1]))) return;
      const known = this.matches.size;
      if (this.ensure(d[0], unwrap(d[1]), d[2], d[3], d[4], false, id) && this.matches.size > known) this.stats.opened++;
      return;
    }
    const m = this.matches.get(unwrap(d[0]));
    if (!m) return;
    const t = unwrap((op === "join" ? d[2] : op === "leave" ? d[1] : d[4]) ?? 0);
    if (!this.believes(m, id, t)) return;
    if (op === "join") this.enter(m, { id, team: d[1] ? 1 : 0, t });
    else if (op === "leave") this.enter(m, { id, team: -1, t });
    else if (op === "mark") {
      if (d[2] >= (d[1] === 1 ? 2 * SIDE : 2)) return;
      if (d[1] === 1) this.note(m, { t, k: "hitN", slot: d[2], by: id, head: !!d[3] });
      else this.note(m, { t, k: d[1] === 2 ? "grab" : d[1] === 3 ? "cap" : "drop", who: id, team: d[2] });
    }
  }

  private P(m: Match, t: number, u: number, w: number, out = _o): number[] {
    const s = m.spot;
    const dir = t === 0 ? 1 : -1;
    const cx = s.x - s.ax * FORT_D * dir,
      cz = s.z - s.az * FORT_D * dir;
    const ux = s.ax * dir,
      uz = s.az * dir;
    out[0] = cx + ux * u - uz * w;
    out[1] = cz + uz * u + ux * w;
    return out;
  }

  private plan(m: Match, slot: number, r: number): Seg[] {
    const k = slot * 16 + r;
    let p = m.plans.get(k);
    if (p) return p;
    p = [];
    const rng = new Rng(Math.floor(hash01(m.seed, slot * 977 + r * 131, 11) * 4294967295));
    const team = slot < SIDE ? 0 : 1;
    const i = slot % SIDE;
    const cover = () => [0.75, (rng.next() - 0.5) * 5.2] as const;
    let [u, w] = [0.75, (i - (SIDE - 1) / 2) * 0.9];
    let t = 0;
    let pos = this.P(m, team, u, w, [0, 0]).slice();
    const end = m.roundS;
    while (t < end) {
      const roll = rng.next();
      let nu: number, nw: number;
      if (roll < 0.62) [nu, nw] = cover();
      else if (roll < 0.94) [nu, nw] = [2.6 + rng.next() * 4.5, (rng.next() - 0.5) * 10];
      else [nu, nw] = [-1 + rng.next(), (rng.next() - 0.5) * 3];
      const to = this.P(m, team, nu, nw, [0, 0]).slice();
      const dist = Math.hypot(to[0] - pos[0], to[1] - pos[1]);
      const walk = Math.min(4, dist / 3.2);
      const stay = 2.2 + rng.next() * 2.8;
      const tw = rng.next() < 0.88 ? t + walk + stay * (0.35 + rng.next() * 0.4) : -1;
      p.push({ t, fx: pos[0], fz: pos[1], x: to[0], z: to[1], walk, cover: nu < 1.5 && nu > 0, tw });
      t += walk + stay;
      pos = to;
      u = nu;
      w = nw;
    }
    void u;
    void w;
    m.plans.set(k, p);
    return p;
  }

  planPos(m: Match, slot: number, t: number, out: number[]): { seg: Seg | null; walking: boolean; rt: number } {
    const team = slot < SIDE ? 0 : 1;
    const r = this.roundAt(m, t);
    if (r < 0) {
      this.P(m, team, -0.3 - (slot % 2) * 0.8, ((slot % SIDE) - (SIDE - 1) / 2) * 1.1, out);
      return { seg: null, walking: false, rt: 0 };
    }
    const rt = (t - this.roundStart(m, r)) / 1000;
    const pl = this.plan(m, slot, r);
    let seg = pl[0];
    for (const s of pl) {
      if (s.t > rt) break;
      seg = s;
    }
    const u = seg.walk > 0 ? Math.min(1, (rt - seg.t) / seg.walk) : 1;
    out[0] = seg.fx + (seg.x - seg.fx) * u;
    out[1] = seg.fz + (seg.z - seg.fz) * u;
    return { seg, walking: u < 1, rt };
  }

  private opponents(m: Match, team: number, t: number): number[] {
    const out: number[] = [];
    const pl = [...this.players(m, t)]
      .filter(([, tm]) => tm !== team)
      .map(([id]) => id)
      .sort((a, b) => a - b);
    out.push(...pl);
    const o = team === 0 ? 1 : 0;
    for (let i = 0; i < SIDE; i++) if (this.active(m, o * SIDE + i, t)) out.push(-(o * SIDE + i + 1));
    return out;
  }

  private isOut(m: Match, key: string, t: number): boolean {
    return (m.out.get(key) ?? -1) > t;
  }

  /** Goes on from the last replay; starts over when something was noted since, which may lie further back. */
  replay(m: Match, now: number): void {
    const afresh = m.dirty || now < m.replayT;
    const from = afresh ? Number.NEGATIVE_INFINITY : m.replayT;
    if (afresh) {
      m.score = [0, 0];
      m.hits.clear();
      m.out.clear();
      m.outFrom.clear();
      m.flag = [0, 0];
    }
    const evs: { t: number; f: () => void }[] = [];
    const setOut = (key: string, t: number) => {
      m.out.set(key, t + OUT_S * 1000);
      m.outFrom.set(key, t);
    };
    const live = (t: number) => this.roundAt(m, t) >= 0;
    for (const r of m.roster)
      if (r.team < 0 && r.t > from && r.t <= now)
        evs.push({
          t: r.t,
          f: () => {
            if (r.team === GONE) m.hits.delete(r.id);
            for (let f = 0; f < 2; f++) if (m.flag[f] === r.id) m.flag[f] = 0;
          },
        });
    for (const e of m.log) {
      if (e.t <= from || e.t > now) continue;
      evs.push({
        t: e.t,
        f: () => {
          if (!live(e.t)) return;
          if (e.k === "hitP") {
            const vt = this.teamOf(m, e.victim, e.t);
            if (vt < 0 || this.isOut(m, "p" + e.victim, e.t)) return;
            const bt = e.slot >= 0 ? (e.slot < SIDE ? 0 : 1) : this.teamOf(m, e.by, e.t);
            if (bt < 0 || bt === vt) return;
            if (e.slot >= 0 && (!this.active(m, e.slot, e.t) || this.isOut(m, "n" + e.slot, e.t))) return;
            m.score[bt]++;
            if (e.slot < 0) m.hits.set(e.by, (m.hits.get(e.by) ?? 0) + 1);
            setOut("p" + e.victim, e.t);
            for (let f = 0; f < 2; f++) if (m.flag[f] === e.victim) m.flag[f] = 0;
          } else if (e.k === "hitN") {
            const bt = this.teamOf(m, e.by, e.t);
            const st = e.slot < SIDE ? 0 : 1;
            if (bt < 0 || bt === st || !this.active(m, e.slot, e.t) || this.isOut(m, "n" + e.slot, e.t) || this.isOut(m, "p" + e.by, e.t)) return;
            m.score[bt]++;
            m.hits.set(e.by, (m.hits.get(e.by) ?? 0) + 1);
            setOut("n" + e.slot, e.t);
          } else {
            const tm = this.teamOf(m, e.who, e.t);
            if (tm < 0) return;
            if (e.k === "grab" && e.team !== tm && !m.flag[e.team] && !this.isOut(m, "p" + e.who, e.t)) m.flag[e.team] = e.who;
            else if (e.k === "cap" && m.flag[e.team] === e.who) {
              m.flag[e.team] = 0;
              m.score[tm] += CAP_PTS;
            } else if (e.k === "drop" && m.flag[e.team] === e.who) m.flag[e.team] = 0;
          }
        },
      });
    }
    for (let r = 0; r < m.rounds; r++) {
      const rs = this.roundStart(m, r);
      if (rs > now) break;
      if (rs + m.roundS * 1000 <= from) continue;
      for (let slot = 0; slot < SIDE * 2; slot++) {
        const pl = this.plan(m, slot, r);
        pl.forEach((sg, k) => {
          if (sg.tw < 0) return;
          const tw = rs + sg.tw * 1000;
          if (tw <= from || tw > now || tw - rs >= m.roundS * 1000) return;
          evs.push({
            t: tw,
            f: () => {
              if (!this.active(m, slot, tw) || this.isOut(m, "n" + slot, tw)) return;
              const team = slot < SIDE ? 0 : 1;
              const opp = this.opponents(m, team, tw);
              if (!opp.length) return;
              const tgt = opp[Math.floor(hash01(m.seed, slot * 977 + r * 131 + k * 7, 23) * opp.length)];
              if (tgt > 0) return;
              const ts = -tgt - 1;
              if (this.isOut(m, "n" + ts, tw)) return;
              if (hash01(m.seed, slot * 977 + r * 131 + k * 7, 29) < this.npcHitP(m, slot, ts, tw)) {
                m.score[team]++;
                setOut("n" + ts, tw + 700);
              }
            },
          });
        });
      }
    }
    for (let r = 0; r < m.rounds; r++) {
      const re = this.roundStart(m, r) + m.roundS * 1000;
      if (re > from && re <= now)
        evs.push({
          t: re,
          f: () => {
            m.out.clear();
            m.flag = [0, 0];
          },
        });
    }
    evs.sort((a, b) => a.t - b.t);
    for (const e of evs) e.f();
    m.dirty = false;
    m.replayT = now;
  }

  private npcHitP(m: Match, slot: number, ts: number, t: number): number {
    const a = [0, 0],
      b = [0, 0];
    this.planPos(m, slot, t, a);
    const tp = this.planPos(m, ts, t, b);
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    return Math.max(0.06, 0.42 - d * 0.009 - (tp.seg?.cover && !tp.walking ? 0.18 : 0));
  }

  private spawnThrows(m: Match, now: number): void {
    const r = this.roundAt(m, now);
    if (r < 0 || this.o.watched?.(m.spot) === false) return;
    const rs = this.roundStart(m, r);
    const meId = this.o.selfId();
    for (let slot = 0; slot < SIDE * 2; slot++) {
      const pl = this.plan(m, slot, r);
      for (let k = 0; k < pl.length; k++) {
        const sg = pl[k];
        if (sg.tw < 0) continue;
        const tw = rs + sg.tw * 1000;
        if (tw > now || now - tw > 1200) continue;
        const key = `${slot}:${r}:${k}`;
        if (m.spawned.has(key) || !this.active(m, slot, now)) continue;
        m.spawned.add(key);
        if (this.isOut(m, "n" + slot, tw)) continue;
        const team = slot < SIDE ? 0 : 1;
        const opp = this.opponents(m, team, tw);
        if (!opp.length) continue;
        const tgt = opp[Math.floor(hash01(m.seed, slot * 977 + r * 131 + k * 7, 23) * opp.length)];
        const from = [0, 0];
        if (!this.drawnAt(m, slot, now, 0, from)) this.planPos(m, slot, tw, from);
        const fy = this.o.world.heightAt(from[0], from[1]) + 1.55;
        let tx: number,
          ty: number,
          tz: number,
          lob = false,
          aim = -1;
        if (tgt > 0) {
          const p = tgt === meId ? this.o.me() : this.o.other(tgt);
          if (!p || this.isOut(m, "p" + tgt, tw)) continue;
          const off = hash01(m.seed, slot * 977 + r * 131 + k * 7, 31) < 0.45 ? 0 : 1.2 + hash01(m.seed, slot, k * 13) * 1.6;
          const side = hash01(m.seed, k, slot * 3) < 0.5 ? -1 : 1;
          const dx = p.x - from[0],
            dz = p.z - from[1],
            d = Math.hypot(dx, dz) || 1;
          tx = p.x + (-dz / d) * off * side;
          tz = p.z + (dx / d) * off * side;
          ty = p.y + 1.25;
        } else {
          const ts = -tgt - 1;
          if (this.isOut(m, "n" + ts, tw)) continue;
          const hit = hash01(m.seed, slot * 977 + r * 131 + k * 7, 29) < this.npcHitP(m, slot, ts, tw);
          const b = [0, 0];
          const drawn = this.drawnAt(m, ts, now, 0, b);
          if (!drawn) this.planPos(m, ts, tw, b);
          const flight = Math.hypot(b[0] - from[0], b[1] - from[1]) / 14 + 0.15;
          if (!drawn) this.planPos(m, ts, tw + flight * 1000, b);
          else this.drawnAt(m, ts, now, flight, b);
          const off = hit ? 0 : 1.4 + hash01(m.seed, slot, k * 17) * 1.5;
          const side = hash01(m.seed, k, slot * 5) < 0.5 ? -1 : 1;
          const dx = b[0] - from[0],
            dz = b[1] - from[1],
            d = Math.hypot(dx, dz) || 1;
          tx = b[0] + (-dz / d) * off * side;
          tz = b[1] + (dx / d) * off * side;
          ty = this.o.world.heightAt(b[0], b[1]) + 1.1;
          if (!hit && hash01(m.seed, slot * 977 + r * 131 + k * 7, 37) < 0.6) {
            const tt = 1 - team,
              w = (hash01(m.seed, slot, k * 19) - 0.5) * 5;
            this.P(m, tt, 1.6, w, b);
            tx = b[0];
            tz = b[1];
            ty = this.o.world.heightAt(b[0], b[1]) + 0.45 + hash01(m.seed, k, slot * 7) * 0.6;
          }
          lob = hit;
          aim = hit ? ts : -1;
          if (hit) this.stats.npcHits++;
        }
        const v = aimAt(from[0], fy, from[1], tx, ty, tz, 13 + hash01(m.seed, slot, k) * 3);
        this.o.npcThrow(m, slot, from[0], fy, from[1], v[0], v[1], v[2], tw, lob, aim);
        this.stats.npcThrows++;
        const b = m.bodies[slot];
        if (hash01(m.seed, slot * 3 + k, 41) < 0.12) this.o.say(LINES_THROW[Math.floor(hash01(slot, k, 5) * LINES_THROW.length)], b.x, b.y + 2, b.z);
      }
    }
  }

  private finish(m: Match, now: number): void {
    m.ended = true;
    this.replay(m, now);
    this.stats.ended++;
    const [a, b] = m.score;
    const line =
      a === b
        ? `Lumisota at ${m.spot.name}: a ${a}–${b} draw.`
        : `Lumisota at ${m.spot.name}: Team ${TEAM_NAMES[a > b ? 0 : 1]} wins ${Math.max(a, b)}–${Math.min(a, b)}!`;
    const me = this.o.me();
    const close = !!me && Math.hypot(me.x - m.spot.x, me.z - m.spot.z) < 80;
    const myTeam = this.joined === m.key ? this.teamOf(m, this.o.selfId(), now) : -1;
    if (myTeam >= 0) this.onResult?.(m, a !== b && (a > b ? 0 : 1) === myTeam, a === b, m.hits.get(this.o.selfId()) ?? 0);
    else if (close) this.onLine?.(`🏆 ${line}`, "info");
  }

  update(dt: number): void {
    const now = this.o.now();
    for (const [key, m] of this.matches) {
      const ph = this.phase(m, now);
      if (ph === "gone") {
        if (m.settling && !m.ended && this.joined === key) this.finish(m, now);
        this.walkOff(m);
        this.matches.delete(key);
        if (this.joined === key) this.joined = 0;
        continue;
      }
      if (m.dirty || now - m.replayT > 250) this.replay(m, now);
      this.spawnThrows(m, now);
      if (ph === "result") m.settling = true;
      if (ph === "result" && !m.ended && now - this.endT(m) >= SETTLE_MS) {
        this.finish(m, now);
      }
    }
    void dt;
  }

  arena(camX: number, camZ: number): Match | null {
    const now = this.o.now();
    let best: Match | null = null,
      bd = 300;
    for (const m of this.matches.values()) {
      const d = Math.hypot(m.spot.x - camX, m.spot.z - camZ);
      if (d < bd && this.phase(m, now) !== "gone") {
        bd = d;
        best = m;
      }
    }
    return best;
  }

  /** Where somebody is drawn, `secs` seconds further on their way. False when they are not on the screen. */
  private drawnAt(m: Match, slot: number, now: number, secs: number, out: number[]): boolean {
    const a = m.walkers[slot];
    if (Number.isNaN(a.x) || now - a.seenAt > UNSEEN_MS) return false;
    out[0] = a.x;
    out[1] = a.z;
    if (a.there || a.next >= a.way.length) return true;
    const [tx, tz] = a.way[a.next];
    const d = Math.hypot(tx - a.x, tz - a.z) || 1;
    const k = Math.min(1, (a.speed * secs) / d);
    out[0] += (tx - a.x) * k;
    out[1] += (tz - a.z) * k;
    return true;
  }

  /** One step of a fighter on the screen towards where the plan has them. */
  private walkFighter(c: Ctx, m: Match, slot: number, now: number, playing: boolean, gathers: boolean): void {
    const a = m.walkers[slot],
      s = m.spot;
    const team = slot < SIDE ? 0 : 1;
    const seg = playing ? this.planPos(m, slot, now, _to).seg : null;
    if (!playing) this.P(m, team, -3 + (slot % 3) * 1.1, slot % SIDE < 3 ? 5.3 : 6.4, _to);
    else if (seg) {
      _to[0] = seg.x;
      _to[1] = seg.z;
    }
    const isFirst = a.seenAt === Number.NEGATIVE_INFINITY;
    const isNew = now - a.seenAt > UNSEEN_MS || (a.arriving && !gathers);
    if (isNew) forget(a);
    a.seenAt = now;
    const left = (m.key - now) / 1000;
    const dx = s.x - c.cam.x,
      dz = s.z - c.cam.z,
      d = Math.hypot(dx, dz) || 1;
    if (isFirst && gathers && d + COMES_FROM_M < left * SPRINT_MPS) {
      const side = (slot % 2 ? 1 : -1) * (6 + (slot % SIDE) * 2);
      const at = arrivalSpot(c, c.cam.x - (dx / d) * 12 + (-dz / d) * side, c.cam.z - (dz / d) * 12 + (dx / d) * side);
      putAt(a, at[0], at[1]);
      a.arriving = true;
      a.goes = undefined;
    }
    sendTo(a, s, _to[0], _to[1]);
    if (Number.isNaN(a.x)) putAt(a, a.way[0][0], a.way[0][1]);
    const x = a.x,
      z = a.z;
    const hurry = gathers ? Math.hypot(a.toX - a.x, a.toZ - a.z) / Math.max(0.5, left - 3) : 0;
    const mps = Math.min(SPRINT_MPS, Math.max(RUN_MPS, hurry));
    stepWalker(c, a, m.walkers, s, mps, playing && this.isOut(m, "n" + slot, now));
    a.stride = (a.stride + stridePhase(a.speed * c.dt, Math.max(0.3, a.speed))) % (Math.PI * 200);
    const dir = team === 0 ? 1 : -1;
    const faces = a.speed > 0.4 ? Math.atan2(x - a.x, z - a.z) : Math.atan2(a.x - (s.x + s.ax * FORT_D * dir), a.z - (s.z + s.az * FORT_D * dir));
    const b = m.bodies[slot];
    const off = Math.atan2(Math.sin(faces - b.yaw), Math.cos(faces - b.yaw));
    b.yaw = isNew ? faces : b.yaw + off * Math.min(1, c.dt * TURN_RATE);
    if (!a.arriving) a.yaw = b.yaw;
    b.x = a.x;
    b.z = a.z;
    b.y = c.world.heightAt(b.x, b.z);
    isPresent(c, a);
  }

  fighterHit(x: number, y: number, z: number, r: number, skip: number, only: number, out: { head: boolean }): number {
    if (only === -2) return -1;
    const now = this.o.now();
    for (const m of this.matches.values()) {
      if (Math.abs(m.spot.x - x) > FORT_D + 12 || Math.abs(m.spot.z - z) > FORT_D + 12) continue;
      if (this.roundAt(m, now) < 0) continue;
      for (const b of m.bodies) {
        if (b.slot === skip || (only >= 0 && b.slot !== only) || !this.active(m, b.slot, now) || (only < 0 && this.isOut(m, "n" + b.slot, now))) continue;
        const crouch = (b as Body & { crouchH?: number }).crouchH ?? b.h;
        if (Math.hypot(b.x - x, b.z - z) > b.r + r || y < b.y - 0.05 || y > b.y + crouch + 0.1) continue;
        out.head = y > b.y + crouch * 0.8;
        return b.slot;
      }
    }
    return -1;
  }

  matchOfFighter(x: number, z: number): Match | null {
    for (const m of this.matches.values()) if (Math.abs(m.spot.x - x) < FORT_D + 12 && Math.abs(m.spot.z - z) < FORT_D + 12) return m;
    return null;
  }

  private walkOff(m: Match): void {
    const [red, blue] = m.score;
    for (let slot = 0; slot < SIDE * 2; slot++) {
      const a = m.walkers[slot];
      if (Number.isNaN(a.x)) continue; // never drawn here
      const body = m.bodies[slot];
      let dx = body.x - m.spot.x,
        dz = body.z - m.spot.z;
      const l = Math.hypot(dx, dz) || 1;
      const turn = (hash01(m.seed, slot, 91) - 0.5) * 1.2;
      dx /= l;
      dz /= l;
      const c = Math.cos(turn),
        s = Math.sin(turn);
      const team = slot < SIDE ? 0 : 1;
      a.yaw = body.yaw;
      setOff(a, Math.atan2(-(dx * c - dz * s), -(dx * s + dz * c)));
      this.leavers.push({
        b: body,
        a,
        look: m.looks[slot],
        pose: m.poses[slot],
        t: -hash01(m.seed, slot, 92) * 1.5,
        won: red === blue ? 0 : (red > blue ? 0 : 1) === team ? 1 : -1,
      });
    }
  }

  private drawLeavers(c: Ctx): void {
    for (let i = this.leavers.length - 1; i >= 0; i--) {
      const L = this.leavers[i],
        b = L.b;
      L.t += c.dt;
      const walking = L.t > 0;
      if (walking) {
        stepClear(c, L.a, LEAVE_MPS, b.slot % 2 ? 0.9 : -0.9);
        b.x = L.a.x;
        b.z = L.a.z;
        b.y = c.world.heightAt(b.x, b.z);
        b.yaw = L.a.yaw;
      }
      const far = Math.hypot(b.x - c.cam.x, b.z - c.cam.z);
      if ((L.t > 0.5 && unseen(c, b.x, b.y, b.z)) || far > 160) {
        this.leavers.splice(i, 1);
        continue;
      }
      isPresent(c, L.a);
      c.bodies.push(b);
      const lod = lodFor(c, b.x, b.y, b.z);
      if (lod < 0) continue;
      const p = L.pose,
        t = c.time + b.slot * 1.7;
      if (walking) walkPose(p, stridePhase(t * 3.2, LEAVE_MPS), LEAVE_MPS);
      else {
        idlePose(p, t, 1, b.slot);
        if (L.won > 0) {
          p.shL = p.shR = 2.9 + Math.sin(t * 6) * 0.2;
          p.elbowL = p.elbowR = 0.3;
          p.expr = 2;
        } else if (L.won < 0) p.headPitch = 0.35;
      }
      c.batch.add(b.x, b.y, b.z, b.yaw, p, L.look, lod);
    }
  }

  draw(c: Ctx): void {
    const now = this.o.now();
    const pos = [0, 0];
    if (this.leavers.length) this.drawLeavers(c);
    for (const m of this.matches.values()) {
      if (Math.hypot(m.spot.x - c.cam.x, m.spot.z - c.cam.z) > SEEN_M) continue;
      const ph = this.phase(m, now);
      const teams = this.counts(m, now);
      for (let slot = 0; slot < SIDE * 2; slot++) {
        const playing = this.active(m, slot, now, teams);
        const b = m.bodies[slot];
        const a = m.walkers[slot];
        const team = slot < SIDE ? 0 : 1;
        this.walkFighter(c, m, slot, now, playing, ph === "gather");
        const { seg, rt } = playing ? this.planPos(m, slot, now, pos) : STANDS;
        const walking = a.speed > 0.4;
        const cover = !!seg?.cover && !walking;
        const outT = playing && this.isOut(m, "n" + slot, now) ? (now - (m.outFrom.get("n" + slot) ?? now)) / 1000 : -1;
        (b as Body & { crouchH?: number }).crouchH = cover ? 1.15 : b.h;
        c.bodies.push(b);
        const lod = lodFor(c, b.x, b.y, b.z);
        if (lod < 0) continue;
        const p = m.poses[slot];
        const t = c.time + slot * 1.7;
        if (outT >= 0) {
          crashPose(p, 2, t, 0);
        } else if (ph === "result") {
          idlePose(p, t, 1, slot);
          const won = m.score[team] > m.score[1 - team];
          if (won) {
            p.shL = p.shR = 2.9 + Math.sin(t * 6) * 0.2;
            p.elbowL = p.elbowR = 0.3;
            p.expr = 2;
          } else p.headPitch = 0.35;
        } else if (walking) {
          walkPose(p, a.stride, a.speed);
        } else {
          idlePose(p, t, slot % 4 || IDLE_CHAT, slot);
          if (cover) {
            p.crouch = 0.32;
            p.hipL = p.hipR = 1.0;
            p.kneeL = p.kneeR = 1.6;
            p.torsoPitch = 0.35;
            p.footPitch = -0.2;
          }
        }
        if (playing && seg && seg.tw >= 0 && outT < 0 && ph === "round") {
          const dtw = rt - seg.tw;
          if (dtw > -0.45 && dtw < 0) tossPose(p, false, Math.min(1, (dtw + 0.45) / 0.45), -1);
          else if (dtw >= 0 && dtw < 0.5) tossPose(p, false, -1, dtw);
          else if (dtw >= 0.6 && dtw < 1.4) {
            p.crouch = 0.4;
            p.torsoPitch = 0.9;
            p.shR = 0.6;
            p.elbowR = 0.2;
            p.kneeL = p.kneeR = 1.3;
            p.hipL = p.hipR = 1.0;
          }
        }
        c.batch.add(b.x, b.y, b.z, b.yaw, p, m.looks[slot], lod);
      }
    }
  }

  fighterSays(m: Match, slot: number): void {
    const b = m.bodies[slot];
    if (hash01(slot, Math.floor(this.o.now() / 997), 3) < 0.5)
      this.o.say(LINES_HIT[Math.floor(hash01(slot, Math.floor(this.o.now() / 13), 4) * LINES_HIT.length)], b.x, b.y + 2, b.z);
  }

  playerOut(m: Match, id: number, now = this.o.now()): number {
    const u = m.out.get("p" + id) ?? -1;
    return u > now ? (u - now) / 1000 : 0;
  }
}

const _b = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
export function aimAt(x: number, y: number, z: number, tx: number, ty: number, tz: number, speed: number): [number, number, number] {
  const dx = tx - x,
    dz = tz - z,
    d = Math.hypot(dx, dz) || 1;
  const reach = (el: number): number => {
    _b.x = 0;
    _b.y = y;
    _b.z = 0;
    _b.vx = speed * Math.cos(el);
    _b.vy = speed * Math.sin(el);
    _b.vz = 0;
    for (let i = 0; i < 4 / H; i++) {
      stepBall(_b, SMALL.k, 0, 0);
      if (_b.vy < 0 && _b.y <= ty) return _b.x;
    }
    return _b.x;
  };
  let lo = -0.5,
    hi = 0.78,
    el = hi;
  if (reach(hi) >= d) {
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      if (reach(mid) < d) lo = mid;
      else hi = mid;
    }
    el = (lo + hi) / 2;
  }
  return [(dx / d) * speed * Math.cos(el), speed * Math.sin(el), (dz / d) * speed * Math.cos(el)];
}
