/**
 * (snowball) Lumisota: an organised snowball fight in the village square (and two other open spots).
 *
 *  - Two teams (red / blue), a snow fort each (src/snowball/forts.ts), 3-minute rounds with a short break in
 *    between (forts rebuilt), a hit puts you out for a few seconds (you sit in the snow), 1 point a hit and
 *    3 for bringing the other team's flag home. Players fill the teams first, NPC fighters the rest (6 a side),
 *    so it plays solo too.
 *  - Shared: a match is a pure function of (spot, start time, seed) plus the room's relayed events: joins,
 *    hits (the victim reports hits on players, the thrower hits on NPC fighters), flag grabs / captures. NPC
 *    fighters move and throw on a seeded schedule; whether an NPC's throw at another NPC hits is a seeded coin.
 *    Every client replays the same event log on the shared clock, so everybody sees the same fight and score.
 *  - Anyone can start one (E at the arena sign); the daily "Lumisota" happening (src/events/schedule.ts) runs
 *    matches back to back at the village square, on the world clock.
 */
import { modT } from "./proto";
import * as THREE from "three";
import type { World } from "../types";
import type { Ctx } from "../npc/common";
import { lodFor, unseen } from "../npc/common"; // (lumifix) unseen: leavers despawn out of sight
import type { Body, NpcSystem } from "../npc";
import { hash01, Rng } from "../npc/rng";
import { makeLook } from "../npc/look";
import { newPose, type Look, type Pose } from "../npc/rig";
import { crashPose, idlePose, stridePhase, walkPose } from "../npc/anim";
import { tossPose } from "../player/throwables";
import type { Places } from "../events/places";
import { FORT_D, type Forts } from "./forts";
import { H, SMALL, stepBall } from "./balls";

export const TEAM_NAMES = ["Red", "Blue"] as const;
export const TEAM_FI = ["Punaiset", "Siniset"] as const;
export const TEAM_COL = ["#ff5a5a", "#5a8cff"] as const;
/** fighters a side (players + NPCs); more players just make the sides bigger */
export const SIDE = 6;
// (lumifix) a whole match ~2.5 real minutes (was 20 + 2 x 180 + 12 + 14 = ~6.8 min): 10 + 2 x 60 + 8 + 8
export const ROUND_S = 60;
export const BREAK_S = 8;
export const GATHER_S = 10;
export const ROUNDS = 2;
/** seconds out after a hit */
export const OUT_S = 4;
/** points for a flag brought home */
export const CAP_PTS = 3;
/** how long the result stays up (s) */
export const RESULT_S = 8; // (lumifix) was 14

export interface Spot {
  id: number;
  name: string;
  x: number;
  z: number;
  /** axis (unit) from the red fort towards the blue one */
  ax: number;
  az: number;
}

type Ev =
  | { t: number; k: "hitP"; victim: number; by: number; slot: number; head: boolean }
  | { t: number; k: "hitN"; slot: number; by: number; head: boolean }
  | { t: number; k: "grab" | "cap" | "drop"; who: number; team: number };

interface Seg {
  /** start (s from round start) */
  t: number;
  /** walking from (fx, fz) to (x, z) takes `walk` s, then it stays until the next segment */
  fx: number;
  fz: number;
  x: number;
  z: number;
  walk: number;
  cover: boolean;
  /** throw time (s from round start), -1 = none */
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
  /** roster changes: player id, team (-1 = left), time */
  roster: { id: number; team: number; t: number }[];
  log: Ev[];
  /** derived by replay() */
  score: [number, number];
  hits: Map<number, number>;
  /** "p<id>" / "n<slot>" -> out until (ms) */
  out: Map<string, number>;
  /** out since (ms), for poses */
  outFrom: Map<string, number>;
  flag: [number, number];
  plans: Map<number, Seg[]>;
  /** NPC throws already launched as balls ("slot:round:k") */
  spawned: Set<string>;
  ended: boolean;
  dirty: boolean;
  replayT: number;
  looks: Look[];
  poses: Pose[];
  bodies: (Body & { slot: number })[];
  /** gather walk-in start per slot (local only) */
  arrive: ([number, number] | null)[];
  /** out-blend: last drawn position per slot */
  lastPos: [number, number][];
  announced: Set<string>;
}

export interface FightOptions {
  world: World;
  npcs: NpcSystem;
  places: Places;
  forts: Forts;
  /** shared clock (ms) */
  now: () => number;
  selfId: () => number;
  online: () => boolean;
  nick: (id: number) => string;
  /** relay a "lumisota" quest message (false offline) */
  send: (op: string, data: number[]) => boolean;
  /** launch an NPC fighter's ball (lob = decided hit on fighter `aim`) */
  npcThrow: (m: Match, slot: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, t0: number, lob: boolean, aim: number) => void;
  /** the local player's position (feet) */
  me: () => { x: number; y: number; z: number } | null;
  /** another player's drawn position */
  other: (id: number) => { x: number; y: number; z: number } | null;
  say: (text: string, x: number, y: number, z: number) => void;
}

const LINES_HIT = ["Ouch!", "Got me!", "Argh!", "Lucky shot!", "Brrr!", "Not the face!"];
const LINES_THROW = ["Take that!", "Incoming!", "Hah!", "Lumisota!", "Eat snow!"];
const NAMES_SPOT = ["the village square", "the hotel yard", "the front slope bottom"];

const _o = [0, 0];

export class Fight {
  readonly spots: Spot[] = [];
  readonly matches = new Map<number, Match>();
  /** the match the local player plays in (key) */
  joined = 0;
  /** test counters */
  readonly stats = { opened: 0, npcThrows: 0, npcHits: 0, playerHits: 0, caps: 0, ended: 0 };
  /** test: run the clock of new local matches with these round seconds */
  debugRoundS = 0;
  /** test: first/only round count override */
  debugRounds = 0;
  /**
   * (lumifix) Fighters of a finished match walking off (the match itself is gone): each heads away from the
   * arena at a stroll and is dropped only once out of view (or far off), so the crowd never pops out on screen.
   */
  readonly leavers: { b: Body & { slot: number }; dx: number; dz: number; look: Look; pose: Pose; t: number; won: number }[] = [];
  /** called at the end of a match the local player was in: (won, draw, myHits, match) */
  onResult: ((m: Match, won: boolean, draw: boolean, myHits: number) => void) | null = null;
  /** shown to everyone near the arena at the end */
  onLine: ((text: string, kind: "good" | "info") => void) | null = null;

  constructor(private o: FightOptions) {
    this.findSpots();
  }

  // ------------------------------------------------------------------ arenas

  /** Open, flat, unbuilt snow ~34 x 16 m near the square, a hotel and the bottom of the front slope. */
  private findSpots(): void {
    const P = this.o.places;
    const w = this.o.world;
    const avoid: [number, number][] = [...P.sculptures, P.santa];
    const anchors: [number, number, string][] = [[P.square[0], P.square[1], NAMES_SPOT[0]]];
    if (P.hotels[0]) anchors.push([P.hotels[0][0], P.hotels[0][1], NAMES_SPOT[1]]);
    anchors.push([P.torch.base[0], P.torch.base[1], NAMES_SPOT[2]]);
    const v = new THREE.Vector3();
    const ok = (cx: number, cz: number, ax: number, az: number): number => {
      // samples over the arena: no solids, mostly snow (not road), gentle slope; returns a badness score or -1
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

  // ------------------------------------------------------------------ timeline

  roundStart(m: Match, r: number): number {
    return m.key + r * (m.roundS + BREAK_S) * 1000;
  }
  endT(m: Match): number {
    return m.key + (m.rounds * m.roundS + (m.rounds - 1) * BREAK_S) * 1000;
  }
  /** round index live at t (-1 = gather / break / over) */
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

  /** a match at this spot that isn't over */
  at(spot: number, t = this.o.now()): Match | null {
    for (const m of this.matches.values()) if (m.spot.id === spot && this.phase(m, t) !== "gone") return m;
    return null;
  }

  // ------------------------------------------------------------------ open / join / leave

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
      score: [0, 0],
      hits: new Map(),
      out: new Map(),
      outFrom: new Map(),
      flag: [0, 0],
      plans: new Map(),
      spawned: new Set(),
      ended: false,
      dirty: true,
      replayT: 0,
      looks,
      poses: looks.map(() => newPose()),
      bodies: looks.map((_, i) => ({ x: 0, y: 0, z: 0, yaw: 0, r: 0.34, h: 1.7, role: null, kind: "person" as const, fight: null, drunk: 0, slot: i })),
      arrive: looks.map(() => null),
      lastPos: looks.map(() => [NaN, NaN] as [number, number]),
      announced: new Set(),
    };
    // fighters take punches / bottles in their stride (no brawl state): a line and on with the fight
    for (const b of m.bodies) b.react = { strike: () => this.o.say("Hey! Snowballs only!", b.x, b.y + 2, b.z), launch: () => false };
    return m;
  }

  /** local player starts a match at spot (relayed); false if one is already on there */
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

  /** a match from the daily happening (same for everyone: keyed on the world clock) */
  scheduled(spotId: number, key: number, seed: number): Match | null {
    const spot = this.spots[spotId];
    if (!spot) return null;
    const have = this.matches.get(key);
    if (have) return have;
    const other = this.at(spotId);
    if (other && Math.abs(other.key - key) > 1000) return null; // a player-started one is running there
    const m = this.make(spot, key, seed, ROUNDS, ROUND_S, true, 0);
    this.matches.set(key, m);
    return m;
  }

  /** players per team at t */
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
  /** team of player id at t (-1 = not in it) */
  teamOf(m: Match, id: number, t = Infinity): number {
    let team = -1;
    for (const r of m.roster) if (r.id === id && r.t <= t) team = r.team;
    return team;
  }
  /** NPC slot playing at t? */
  active(m: Match, slot: number, t: number): boolean {
    const c = this.counts(m, t);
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
    m.roster.push({ id: me, team, t: now });
    m.dirty = true;
    this.joined = m.key;
    this.o.send("join", [modT(m.key), team, modT(now)]);
    return team;
  }

  leave(m: Match): void {
    const now = this.o.now();
    const me = this.o.selfId();
    if (this.teamOf(m, me) < 0) return;
    m.roster.push({ id: me, team: -1, t: now });
    if (m.flag[0] === me || m.flag[1] === me) this.event(m, "drop", m.flag[0] === me ? 0 : 1);
    m.dirty = true;
    if (this.joined === m.key) this.joined = 0;
    this.o.send("leave", [modT(m.key), modT(now)]);
  }

  /** a flag event by the local player (grab: team = the flag's team) */
  event(m: Match, k: "grab" | "cap" | "drop", team: number): void {
    const now = this.o.now();
    const me = this.o.selfId();
    m.log.push({ t: now, k, who: me, team });
    m.dirty = true;
    this.o.send("mark", [modT(m.key), k === "grab" ? 2 : k === "cap" ? 3 : 4, team, 0, modT(now)]);
  }

  /** a player was hit by a ball (reported by the victim): `by` = thrower id (0 NPC), slot = NPC slot or -1 */
  playerHit(m: Match, victim: number, by: number, slot: number, head: boolean, t: number): void {
    m.log.push({ t, k: "hitP", victim, by, slot, head });
    m.dirty = true;
  }
  /** our ball hit NPC fighter `slot` */
  npcHit(m: Match, slot: number, by: number, head: boolean, t: number, send: boolean): void {
    m.log.push({ t, k: "hitN", slot, by, head });
    m.dirty = true;
    if (send) this.o.send("mark", [modT(m.key), 1, slot, head ? 1 : 0, modT(t)]);
  }

  /** relayed "lumisota" message (unwrapped times are done by the caller) */
  receive(id: number, op: string, d: number[], unwrap: (tMod: number) => number): void {
    if (op === "open") {
      const spot = this.spots[d[0]];
      if (!spot) return;
      const key = unwrap(d[1]);
      if (this.matches.has(key)) return;
      const other = this.at(spot.id);
      if (other) {
        // two people started one at once: the earlier start wins everywhere
        if (other.key <= key) return;
        this.matches.delete(other.key);
        if (this.joined === other.key) this.joined = 0;
      }
      this.matches.set(key, this.make(spot, key, d[2], d[3], d[4], false, id));
      this.stats.opened++;
      return;
    }
    const m = this.matches.get(unwrap(d[0]));
    if (!m) return;
    if (op === "join") m.roster.push({ id, team: d[1] ? 1 : 0, t: unwrap(d[2] ?? 0) });
    else if (op === "leave") m.roster.push({ id, team: -1, t: unwrap(d[1] ?? 0) });
    else if (op === "mark") {
      const t = unwrap(d[4]);
      if (d[1] === 1) m.log.push({ t, k: "hitN", slot: d[2], by: id, head: !!d[3] });
      else m.log.push({ t, k: d[1] === 2 ? "grab" : d[1] === 3 ? "cap" : "drop", who: id, team: d[2] });
    }
    m.roster.sort((a, b) => a.t - b.t);
    m.dirty = true;
  }

  // ------------------------------------------------------------------ NPC fighters: seeded schedule

  /** the fort-local (u, w) -> world for team t of this match */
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
    // start behind the wall, spread out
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

  /** where NPC fighter `slot` is at clock time t (on its plan; break / gather: at its fort) */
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

  /** opponents of `team` at t: player ids (> 0) and NPC slots (as -(slot + 1)) */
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

  // ------------------------------------------------------------------ replay: the score from the event log

  private isOut(m: Match, key: string, t: number): boolean {
    return (m.out.get(key) ?? -1) > t;
  }

  /** recompute score / outs / flags from the log + the NPC schedule up to now */
  replay(m: Match, now: number): void {
    m.score = [0, 0];
    m.hits.clear();
    m.out.clear();
    m.outFrom.clear();
    m.flag = [0, 0];
    const evs: { t: number; f: () => void }[] = [];
    const setOut = (key: string, t: number) => {
      m.out.set(key, t + OUT_S * 1000);
      m.outFrom.set(key, t);
    };
    const live = (t: number) => this.roundAt(m, t) >= 0;
    for (const e of m.log) {
      if (e.t > now) continue;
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
            for (let f = 0; f < 2; f++) if (m.flag[f] === e.victim) m.flag[f] = 0; // the flag goes home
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
    // NPC throws at NPCs: a seeded coin decides
    for (let r = 0; r < m.rounds; r++) {
      const rs = this.roundStart(m, r);
      if (rs > now) break;
      for (let slot = 0; slot < SIDE * 2; slot++) {
        const pl = this.plan(m, slot, r);
        pl.forEach((sg, k) => {
          if (sg.tw < 0) return;
          const tw = rs + sg.tw * 1000;
          if (tw > now || tw - rs >= m.roundS * 1000) return;
          evs.push({
            t: tw,
            f: () => {
              if (!this.active(m, slot, tw) || this.isOut(m, "n" + slot, tw)) return;
              const team = slot < SIDE ? 0 : 1;
              const opp = this.opponents(m, team, tw);
              if (!opp.length) return;
              const tgt = opp[Math.floor(hash01(m.seed, slot * 977 + r * 131 + k * 7, 23) * opp.length)];
              if (tgt > 0) return; // at a player: the player's own client decides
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
    // the round's end clears outs and sends carried flags home
    for (let r = 0; r < m.rounds; r++) {
      const re = this.roundStart(m, r) + m.roundS * 1000;
      if (re <= now)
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

  /** chance an NPC's throw at another NPC hits: worse at range and against one in cover */
  private npcHitP(m: Match, slot: number, ts: number, t: number): number {
    const a = [0, 0],
      b = [0, 0];
    this.planPos(m, slot, t, a);
    const tp = this.planPos(m, ts, t, b);
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    return Math.max(0.06, 0.42 - d * 0.009 - (tp.seg?.cover && !tp.walking ? 0.18 : 0));
  }

  // ------------------------------------------------------------------ per frame

  /** NPC throws due now become balls (aimed to hit or to miss as the coin says) */
  private spawnThrows(m: Match, now: number): void {
    const r = this.roundAt(m, now);
    if (r < 0) return;
    const rs = this.roundStart(m, r);
    const meId = this.o.selfId();
    for (let slot = 0; slot < SIDE * 2; slot++) {
      if (!this.active(m, slot, now)) continue;
      const pl = this.plan(m, slot, r);
      pl.forEach((sg, k) => {
        if (sg.tw < 0) return;
        const tw = rs + sg.tw * 1000;
        const key = `${slot}:${r}:${k}`;
        if (tw > now || now - tw > 1200 || m.spawned.has(key)) return;
        m.spawned.add(key);
        if (this.isOut(m, "n" + slot, tw)) return;
        const team = slot < SIDE ? 0 : 1;
        const opp = this.opponents(m, team, tw);
        if (!opp.length) return;
        const tgt = opp[Math.floor(hash01(m.seed, slot * 977 + r * 131 + k * 7, 23) * opp.length)];
        const from = [0, 0];
        this.planPos(m, slot, tw, from);
        const fy = this.o.world.heightAt(from[0], from[1]) + 1.55;
        let tx: number,
          ty: number,
          tz: number,
          lob = false,
          aim = -1;
        if (tgt > 0) {
          const p = tgt === meId ? this.o.me() : this.o.other(tgt);
          if (!p || this.isOut(m, "p" + tgt, tw)) return;
          // players: no lead, so a moving target is hard to hit; about half are aimed off on purpose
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
          if (this.isOut(m, "n" + ts, tw)) return;
          const hit = hash01(m.seed, slot * 977 + r * 131 + k * 7, 29) < this.npcHitP(m, slot, ts, tw);
          const b = [0, 0];
          // where the target will be when it arrives (its plan is known)
          this.planPos(m, ts, tw, b);
          const d0 = Math.hypot(b[0] - from[0], b[1] - from[1]);
          this.planPos(m, ts, tw + (d0 / 14 + 0.15) * 1000, b);
          const off = hit ? 0 : 1.4 + hash01(m.seed, slot, k * 17) * 1.5;
          const side = hash01(m.seed, k, slot * 5) < 0.5 ? -1 : 1;
          const dx = b[0] - from[0],
            dz = b[1] - from[1],
            d = Math.hypot(dx, dz) || 1;
          tx = b[0] + (-dz / d) * off * side;
          tz = b[1] + (dx / d) * off * side;
          ty = this.o.world.heightAt(b[0], b[1]) + 1.1;
          // a decided miss at someone behind their fort: into the wall in front of them (chunks fly)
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
      });
    }
  }

  update(dt: number): void {
    const now = this.o.now();
    for (const [key, m] of this.matches) {
      const ph = this.phase(m, now);
      if (ph === "gone") {
        this.walkOff(m); // (lumifix) walk off instead of vanishing
        this.matches.delete(key);
        if (this.joined === key) this.joined = 0;
        continue;
      }
      if (m.dirty || now - m.replayT > 250) this.replay(m, now);
      this.spawnThrows(m, now);
      if (ph === "result" && !m.ended) {
        m.ended = true;
        this.replay(m, now);
        this.stats.ended++;
        const [a, b] = m.score;
        const line =
          a === b
            ? `Lumisota at ${m.spot.name}: a ${a}–${b} draw. Everybody is wet.`
            : `Lumisota at ${m.spot.name}: Team ${TEAM_NAMES[a > b ? 0 : 1]} wins ${Math.max(a, b)}–${Math.min(a, b)}!`;
        const me = this.o.me();
        const close = !!me && Math.hypot(me.x - m.spot.x, me.z - m.spot.z) < 80;
        const myTeam = this.teamOf(m, this.o.selfId(), now);
        if (myTeam >= 0) this.onResult?.(m, a !== b && (a > b ? 0 : 1) === myTeam, a === b, m.hits.get(this.o.selfId()) ?? 0);
        else if (close) this.onLine?.(`🏆 ${line}`, "info");
      }
    }
    void dt;
  }

  /** forts follow the match that is on nearest to the camera */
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

  // ------------------------------------------------------------------ fighters: drawing + hits

  /** where fighter `slot` is drawn now (out: sitting where the hit caught it) */
  fighterPos(m: Match, slot: number, now: number, out: number[]): { walking: boolean; cover: boolean; outT: number; rt: number; seg: Seg | null } {
    const key = "n" + slot;
    const o = this.isOut(m, key, now);
    const res = this.planPos(m, slot, now, out);
    let outT = -1;
    if (o) {
      const from = m.outFrom.get(key) ?? now;
      this.planPos(m, slot, from, out);
      outT = (now - from) / 1000;
    } else {
      // just back in: blend from where it sat
      const lp = m.lastPos[slot];
      if (Number.isFinite(lp[0])) {
        const d = Math.hypot(lp[0] - out[0], lp[1] - out[1]);
        if (d > 0.05 && d < 8) {
          const k = Math.min(1, (3.5 * (1 / 60)) / Math.max(0.05, d));
          out[0] = lp[0] + (out[0] - lp[0]) * Math.max(k, 0.06);
          out[1] = lp[1] + (out[1] - lp[1]) * Math.max(k, 0.06);
        }
      }
    }
    // gather: walk in from the side
    if (now < m.key) {
      const a = m.arrive[slot];
      if (a) {
        const u = Math.max(0, Math.min(1, 1 - (m.key - now) / 1000 / (GATHER_S * 0.8)));
        out[0] = a[0] + (out[0] - a[0]) * u;
        out[1] = a[1] + (out[1] - a[1]) * u;
        return { walking: u < 1, cover: false, outT: -1, rt: 0, seg: null };
      }
    }
    return { walking: res.walking, cover: !!res.seg?.cover && !res.walking, outT, rt: res.rt, seg: res.seg };
  }

  /** ball vs fighters of the match near (x, z): slot or -1. only >= 0: just that fighter; -2: none */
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

  /** NpcSystem.extras: the fighters of every match near the camera */
  /** (lumifix) a finished match's fighters start walking away from the arena */
  private walkOff(m: Match): void {
    const [a, b] = m.score;
    for (let slot = 0; slot < SIDE * 2; slot++) {
      const lp = m.lastPos[slot];
      if (!Number.isFinite(lp[0])) continue; // never drawn here
      const body = m.bodies[slot];
      // away from the arena centre, fanned out a little per fighter
      let dx = body.x - m.spot.x,
        dz = body.z - m.spot.z;
      const l = Math.hypot(dx, dz) || 1;
      const turn = (hash01(m.seed, slot, 91) - 0.5) * 1.2;
      dx /= l;
      dz /= l;
      const c = Math.cos(turn),
        s = Math.sin(turn);
      const team = slot < SIDE ? 0 : 1;
      this.leavers.push({
        b: body,
        dx: dx * c - dz * s,
        dz: dx * s + dz * c,
        look: m.looks[slot],
        pose: m.poses[slot],
        t: -hash01(m.seed, slot, 92) * 1.5,
        won: a === b ? 0 : (a > b ? 0 : 1) === team ? 1 : -1,
      });
    }
  }

  /** (lumifix) draw / walk the leavers; drop each once it is out of view (or > 160 m away) */
  private drawLeavers(c: Ctx): void {
    for (let i = this.leavers.length - 1; i >= 0; i--) {
      const L = this.leavers[i],
        b = L.b;
      L.t += c.dt;
      const walking = L.t > 0;
      if (walking) {
        b.x += L.dx * 1.35 * c.dt;
        b.z += L.dz * 1.35 * c.dt;
        b.y = c.world.heightAt(b.x, b.z);
        b.yaw = Math.atan2(-L.dx, -L.dz);
      }
      const far = Math.hypot(b.x - c.cam.x, b.z - c.cam.z);
      if ((L.t > 0.5 && unseen(c, b.x, b.y, b.z)) || far > 160) {
        this.leavers.splice(i, 1);
        continue;
      }
      c.bodies.push(b);
      const lod = lodFor(c, b.x, b.y, b.z);
      if (lod < 0) continue;
      const p = L.pose,
        t = c.time + b.slot * 1.7;
      if (walking) walkPose(p, stridePhase(t * 3.2, 1.35), 1.35);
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
    if (this.leavers.length) this.drawLeavers(c); // (lumifix)
    for (const m of this.matches.values()) {
      if (Math.hypot(m.spot.x - c.cam.x, m.spot.z - c.cam.z) > 260) continue;
      const ph = this.phase(m, now);
      for (let slot = 0; slot < SIDE * 2; slot++) {
        const playing = this.active(m, slot, now);
        const b = m.bodies[slot];
        const team = slot < SIDE ? 0 : 1;
        if (!playing) {
          // benched: watches from the side line (or isn't there yet)
          this.P(m, team, -4.5, 6.5 + (slot % SIDE) * 0.9, pos);
        } else {
          if (ph === "gather" && !m.arrive[slot]) {
            // walk in from out of sight: behind the camera, beyond the arena
            const dx = m.spot.x - c.cam.x,
              dz = m.spot.z - c.cam.z,
              d = Math.hypot(dx, dz) || 1;
            const side = (slot % 2 ? 1 : -1) * (6 + (slot % SIDE) * 2);
            m.arrive[slot] = [c.cam.x - (dx / d) * 18 + (-dz / d) * side, c.cam.z - (dz / d) * 18 + (dx / d) * side];
          }
        }
        const st = playing ? this.fighterPos(m, slot, now, pos) : { walking: false, cover: false, outT: -1, rt: 0, seg: null };
        const lp = m.lastPos[slot];
        const moved = Number.isFinite(lp[0]) ? Math.hypot(pos[0] - lp[0], pos[1] - lp[1]) : 0;
        const dirX = moved > 0.002 ? pos[0] - lp[0] : 0,
          dirZ = moved > 0.002 ? pos[1] - lp[1] : 0;
        lp[0] = pos[0];
        lp[1] = pos[1];
        b.x = pos[0];
        b.z = pos[1];
        b.y = c.world.heightAt(b.x, b.z);
        // face: the way it walks, else the other fort
        const ex = m.spot.x + m.spot.ax * FORT_D * (team === 0 ? 1 : -1),
          ez = m.spot.z + m.spot.az * FORT_D * (team === 0 ? 1 : -1);
        b.yaw = moved > 0.002 ? Math.atan2(-dirX, -dirZ) : Math.atan2(-(ex - b.x), -(ez - b.z));
        (b as Body & { crouchH?: number }).crouchH = st.cover ? 1.15 : b.h;
        c.bodies.push(b);
        const lod = lodFor(c, b.x, b.y, b.z);
        if (lod < 0) continue;
        const p = m.poses[slot];
        const t = c.time + slot * 1.7;
        if (st.outT >= 0) {
          crashPose(p, 2, t, 0);
        } else if (ph === "result") {
          idlePose(p, t, 1, slot);
          const won = m.score[team] > m.score[1 - team];
          if (won) {
            p.shL = p.shR = 2.9 + Math.sin(t * 6) * 0.2;
            p.elbowL = p.elbowR = 0.3;
            p.expr = 2;
          } else p.headPitch = 0.35;
        } else if (st.walking) {
          const sp = moved / Math.max(1e-3, c.dt);
          walkPose(p, stridePhase(t * 3.2, Math.min(3.5, sp || 3)), Math.min(3.5, sp || 3));
        } else {
          idlePose(p, t, slot % 4, slot);
          if (st.cover) {
            p.crouch = 0.32;
            p.hipL = p.hipR = 1.0;
            p.kneeL = p.kneeR = 1.6;
            p.torsoPitch = 0.35;
            p.footPitch = -0.2;
          }
        }
        // throwing: wind up and throw around the throw time, a crouch to scoop right after
        if (playing && st.seg && st.seg.tw >= 0 && st.outT < 0 && ph === "round") {
          const dtw = st.rt - st.seg.tw;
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

  /** local view of a fighter got hit: a line (cheap, no state) */
  fighterSays(m: Match, slot: number): void {
    const b = m.bodies[slot];
    if (hash01(slot, Math.floor(this.o.now() / 997), 3) < 0.5)
      this.o.say(LINES_HIT[Math.floor(hash01(slot, Math.floor(this.o.now() / 13), 4) * LINES_HIT.length)], b.x, b.y + 2, b.z);
  }

  /** is player id out right now in match m */
  playerOut(m: Match, id: number, now = this.o.now()): number {
    const u = m.out.get("p" + id) ?? -1;
    return u > now ? (u - now) / 1000 : 0;
  }
}

const _b = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
/** launch velocity (low arc, no wind, small ball) from (x, y, z) to (tx, ty, tz) at `speed` */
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
