import * as THREE from "three";
import type { SimInput, SimState } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { PropVehicle } from "../npc/vehicles";
import type { Body } from "../npc/common";
import type { Net } from "../net";
import { PEOPLE, registerAction, PRIORITY } from "../player/actions";
import { seatsNear } from "../world/seats";
import { DetourPlanner, noDetour, PERSON, RAMP_MIN, rampFor, STAND_OFF_M, STANDS, type Detour, type Foot, type Zone } from "./detour";
import { AXLE_F, AXLE_R, buildLine, DOOR_Z, DWELL, pathAt, timetable, type BusLineRoute, type StopSpot } from "./route";
import { isVirtualStop, stopKerb } from "../world/busStopKerb";
import { aboardBus, joinKindOf, JK, JOIN_TAG, JOIN_TAG_MASK } from "./wire";
import { remoteSeat } from "../net/remotes";
import { stopShown } from "./stopNames";
import { clamp, pick } from "../math.ts";

export const FARE = 4;
export const BUS_FLOOR = 0.42;
export const COACH_FLOOR = 0.95;
const COLOR = new THREE.Color("#2f8f4e");
const REACH = 6;
const COACHES = 3;
const yawOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const o4 = [0, 0, 0, 0];

const BOARD_LINES = [
  "Your lift pass gets a nod.",
  '"Sit down, hold on, no singing."',
  "The bus smells of wet wool and ambition.",
  "Someone's ski pole is in your seat.",
];
const PAY_LINES = ["€4 in coins. The queue behind you ages visibly.", "€4. The driver counts it twice."];
const BROKE_LINE = '"No money? Don\'t tell anyone."';
const OFF_LINES = ['"Kiitos!"', "You step off the bus like a returning astronaut."];
const SLEEP_LINES = ["You wake up as the doors close. That WAS your stop.", "You nod off. Your stop waves goodbye."];
const COACH_LINES = [
  'Driver: "You have no suitcase. I\'ll put you off at the edge of town."',
  "Driver: \"Group 'Santa Experience Deluxe'? No? Sit at the back.\"",
];
const COACH_OFF = ['Driver: "Wrong day. Out you get."', 'Driver: "Holiday not over yet. Walk."'];

interface Coach {
  prop: PropVehicle;
  s: number;
  v: number;
  init: boolean;
  hold: number;
  hit: number;
  door: number;
  onTime: boolean;
  blockedT: number;
  skipped: number;
  /** The coach it waits for, when nothing else is nearer. */
  waitsFor: Coach | null;
  detour: Detour;
  zone: Zone;
  /** Metres to what stands in its way, Infinity for none. */
  standing: number;
  planT: number;
  backT: number;
  /** How far along the line it backs up to, NaN when it does not. */
  backTo: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface Ride {
  ci: number;
  seat: number;
  want: boolean;
  slept: boolean;
  lastDoor: number;
  bx: number;
  bz: number;
  t: number;
}

export interface BusLineOpts {
  world: World;
  npcs: NpcSystem;
  net: Net | null;
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  tour: unknown;
}

type TourCoach = { phase: string; door: number; x: number; y: number; z: number; yaw: number; v: number };

function seatLocal(i: number, coach: boolean, out: number[]): number[] {
  const row = Math.floor(i / 2),
    side = i % 2 ? 1 : -1;
  out[0] = (coach ? 2.8 : 3.4) - row * 1.15;
  out[1] = side * 0.72;
  return out;
}
const _seat = [0, 0];
const byId = (a: number, b: number) => a - b;
const SEATS = 14;
const SEAT_SNAP = 25;
const GAP = 1;
const LATE_M = 400;
/** What is this near stops a coach that stands from pulling away. */
const HELD_M = 6;
const STUCK_S = 90;
const NEAR_M = 250;
/** It does not swing round anything while a runaway husky team is this near, unless it has waited long. */
const TEAM_NEAR_M = 120;
const TEAM_WAIT_S = 20;
const MIN_JUMP_M = 100;
const SHORT_GAP_S = 30;
const COACH_LOOK_M = 80;
const DEER_LOOK_M = 96;
const DEER_STEP_M = 8;
const DEER_SIDE_M = 2;
const DEER_DETOUR_M = 3;

const LOOK_M = 60;
const NOTE_M = LOOK_M + 20;
const PEOPLE_LOOK_M = 50;
const ROOM_M = STAND_OFF_M - 2.2;
const PLAN_S = 0.5;
export const CAR_STANDS_S = 15;
const ONCOMING_M = 50;
const OVERTAKE_S = 6;
const BACK_AFTER_S = 3;
const BACK_V = 1.2;
const PERSON_FOOT: Foot = [0.3, 0.3, 0.3];
const CAR_FOOT: Foot = [0.93, 2.38, 2.35];
const bodyFoot: [number, number, number] = [0, 0, 0];
const LYING_FOOT: Foot = [0.8, 0.8, 0.8];

interface RoadBody extends Body {
  v?: number;
  stopT?: number;
  wreck?: { vx: number; vz: number } | null;
  dead?: boolean;
  crash?: { phase: string } | null;
}
const lies = (b: RoadBody) => !!b.dead || b.crash?.phase === "stun";
const standsCar = (b: RoadBody) => (b.wreck ? Math.hypot(b.wreck.vx, b.wreck.vz) < 0.3 : (b.stopT ?? 0) > CAR_STANDS_S);

const mod = (a: number, n: number) => ((a % n) + n) % n;
const oncoming = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) > 2.2;

const ahead = { fx: 0, fz: 0, hw: 0, nose: 0, x: 0, z: 0, v: 0, free: 0 };

function aheadCheck(x: number, z: number, r: number): void {
  const dx = x - ahead.x,
    dz = z - ahead.z;
  const along = dx * ahead.fx + dz * ahead.fz - ahead.nose;
  if (along < -1.2 || along > 40) return;
  if (Math.abs(dx * -ahead.fz + dz * ahead.fx) > ahead.hw + r + 0.1 + Math.max(0, along - 15) * 0.05) return;
  if (along - r < ahead.free) ahead.free = along - r;
}

export class BusLine {
  route: BusLineRoute | null = null;
  private built = false;
  private planner: DetourPlanner | null = null;
  private readonly trial = noDetour();
  private readonly around: RoadBody[] = [];
  readonly coaches: Coach[] = [];
  ride: Ride | null = null;
  private pendingBoard: { ci: number } | null = null;
  readonly stats = { boarded: 0, alighted: 0, slept: 0, hits: 0, coachRides: 0, lateHolds: 0 };
  private box: [number, number, number] = [1.28, 6.5, 6.1];

  constructor(private o: BusLineOpts) {
    for (let i = 0; i < COACHES; i++) {
      const prop: PropVehicle = {
        active: false,
        type: 2,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: 0,
        v: 0,
        r: 2.5,
        color: COLOR,
        honkT: 0,
        fixed: true,
        box: this.box,
        heldBy: { x: 0, z: 0, for: 0 },
        wayAt: (metres, out) => this.wayAt(coach, metres, out),
      };
      const coach: Coach = {
        prop,
        s: 0,
        v: 0,
        init: false,
        hold: 0,
        hit: 0,
        door: -1,
        onTime: true,
        blockedT: 0,
        skipped: -1,
        waitsFor: null,
        detour: noDetour(),
        zone: { x: 0, z: 0, yaw: 0, box: [0, 0, 0] },
        standing: Infinity,
        planT: 0,
        backT: 0,
        backTo: NaN,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
      };
      this.coaches.push(coach);
      o.npcs.traffic.props.push(prop);
    }
    this.actions();
    remoteSeat.at = (id, s) => this.seatRemote(id, s);
  }

  private canGetOff(): boolean {
    const r = this.ride;
    return !!r && r.ci >= 0 && (this.coaches[r.ci].door >= 0 || !r.want);
  }

  private seatRemote(id: number, s: { x: number; z: number; yaw: number; vcol: number }): void {
    if ((s.vcol & JOIN_TAG_MASK) !== JOIN_TAG || (s.vcol & 15) !== JK.bus || !this.route) return;
    let best: Coach | null = null,
      bd = SEAT_SNAP;
    for (const c of this.coaches) {
      const d = c.prop.active ? Math.hypot(c.x - s.x, c.z - s.z) : Infinity;
      if (d < bd) (bd = d), (best = c);
    }
    if (!best) return;
    seatLocal(this.seatOf(id, best), false, _seat);
    const a = _seat[0],
      b = _seat[1],
      yaw = best.yaw;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw),
      rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    s.x = best.x + fx * a + rx * b;
    s.z = best.z + fz * a + rz * b;
    s.yaw = yaw;
  }

  private seatOf(id: number, c: Coach): number {
    const ids = this._ids;
    ids.length = 0;
    ids.push(id);
    const self = this.o.net?.selfId ?? 0;
    if (self !== id && this.ride && this.coaches[this.ride.ci] === c) ids.push(self);
    for (const r of this.o.net?.remotes.map.values() ?? []) {
      const q = r.cur;
      if (r.id === id || !q || joinKindOf(q) !== JK.bus) continue;
      if (Math.hypot(q.x - c.x, q.z - c.z) < SEAT_SNAP) ids.push(r.id);
    }
    ids.sort(byId);
    let used = 0;
    for (const k of ids) {
      let seat = k % SEATS;
      for (let n = 0; n < SEATS && used & (1 << seat); n++) seat = (seat + 1) % SEATS;
      used |= 1 << seat;
      if (k === id) return seat;
    }
    return id % SEATS;
  }
  private readonly _ids: number[] = [];

  private build(): void {
    if (this.built) return;
    this.built = true;
    try {
      const f = this.o.npcs.traffic.kindFootprint("bus", "#ffffff");
      this.box[0] = f[0];
      this.box[1] = f[1];
      this.box[2] = f[2];
    } catch {}
    const roads = this.o.world.features.roads;
    const benches = seatsNear(-1650, -1900, 1500).filter((st) => st.key.startsWith("bus:"));
    const stops: StopSpot[] = [];
    for (const b of this.o.world.features.busStops ?? []) {
      if (isVirtualStop(b.name)) continue;
      const kerb = stopKerb(roads, b.x, b.z);
      if (!kerb) continue;
      let wx = kerb.signX,
        wz = kerb.signZ;
      for (const st of benches) if (Math.hypot(st.x - b.x, st.z - b.z) < 14) (wx = st.x), (wz = st.z);
      stops.push({ name: b.name, x: b.x, z: b.z, nx: kerb.nx, nz: kerb.nz, wx, wz });
    }
    try {
      this.route = buildLine(roads, stops);
      const w = this.o.world;
      if (this.route) this.planner = new DetourPlanner(this.route, this.box, (x, z) => w.isOnRoad(x, z) && !w.isOnPath?.(x, z));
    } catch (e) {
      console.warn("[join] bus line", e);
      this.route = null;
    }
  }

  private lastClock = -1;
  /** tests only: seconds added to the clock (set the same on every client to keep them together) */
  offset = 0;
  clock(): number {
    const n = this.o.net;
    return (n && n.client.isOnline ? n.remotes.serverNow() : Date.now()) / 1000 + this.offset;
  }

  private ttOf(i: number): number {
    const L = this.route!;
    return this.clock() + i * (L.cycle / COACHES);
  }

  private stopName(j: number): string {
    const L = this.route;
    return L ? stopShown(L.stops[((j % L.stops.length) + L.stops.length) % L.stops.length].name) : "";
  }

  private nextStop(s: number): { j: number; at: number } {
    const L = this.route!;
    const cyc = Math.floor(s / L.total),
      w = s - cyc * L.total;
    for (let j = 0; j < L.stops.length; j++) if (L.stops[j].s >= w - 0.3) return { j, at: cyc * L.total + L.stops[j].s };
    return { j: 0, at: (cyc + 1) * L.total + L.stops[0].s };
  }

  private at(s: number): void {
    const L = this.route!;
    pathAt(L.pts, L.cum, ((s % L.total) + L.total) % L.total, o4);
  }

  private wayAt(c: Coach, metres: number, out: { x: number; z: number; yaw: number }): void {
    const p = this.planner?.pose(c.s + metres, c.detour);
    if (!p) return;
    out.x = p.x;
    out.z = p.z;
    out.yaw = yawOf(p.fx, p.fz);
  }

  private pose(c: Coach): void {
    const w = this.o.world,
      p = this.planner!.pose(c.s, c.detour);
    const dx = p.fx,
      dz = p.fz,
      k = AXLE_R / (AXLE_F + AXLE_R);
    c.x = p.x;
    c.z = p.z;
    c.yaw = yawOf(dx, dz);
    const hf = w.heightAt(c.x + dx * AXLE_F, c.z + dz * AXLE_F),
      hr = w.heightAt(c.x - dx * AXLE_R, c.z - dz * AXLE_R);
    c.y = hr + (hf - hr) * k;
    c.prop.pitch = Math.atan2(hf - hr, AXLE_F + AXLE_R);
  }

  /** Reindeer are not shared between players: one that held the bus up would put it in two places. */
  private shooDeer(c: Coach): void {
    const deer = this.o.npcs.rideDeer;
    if (!deer.anyNear(c.x, c.z, DEER_LOOK_M + 16)) return;
    const half = this.box[0] + DEER_SIDE_M + (c.detour.off || c.standing < Infinity ? DEER_DETOUR_M : 0),
      nose = this.box[1];
    const fx = -Math.sin(c.yaw),
      fz = -Math.cos(c.yaw);
    let noticed = deer.makeWay(c.x - fx * nose, c.z - fz * nose, fx, fz, nose * 2 + 40, half);
    for (let q = nose; q < DEER_LOOK_M; q += DEER_STEP_M) {
      this.at(c.s + q);
      if (deer.makeWay(o4[0], o4[1], o4[2], o4[3], DEER_STEP_M, half)) noticed = true;
    }
    if (!noticed || c.prop.honkT > 0) return;
    c.prop.honkT = 12;
    this.say("*honk*", c);
  }

  /** The route crosses itself: where two coaches wait for each other there, the first in the list goes. */
  private givesWay(c: Coach, q: Coach): boolean {
    const total = this.route!.total;
    if (mod(q.s - c.s, total) < COACH_LOOK_M) return true;
    if (mod(c.s - q.s, total) < COACH_LOOK_M || oncoming(q.yaw, c.yaw)) return false;
    return q.blockedT < 1 || q.waitsFor !== c || this.coaches.indexOf(c) > this.coaches.indexOf(q);
  }

  private peopleAhead(c: Coach, s: SimState): void {
    const p = s.player;
    if (!this.ride && !s.interior && p.mode !== "inside" && p.mode !== "lift" && !p.perch) aheadCheck(p.x, p.z, p.mode === "drive" ? 1.2 : 0.45);
    for (let i = 0, rl = this.o.net?.remotes.list; rl && i < rl.length; i++) {
      const q = rl[i].cur;
      if (!q || q.interior) continue;
      if (aboardBus(q)) continue;
      aheadCheck(q.x, q.z, q.mode === "drive" ? 1.2 : 0.45);
    }
    for (const b of this.around) {
      if (Math.abs(b.x - c.x) > PEOPLE_LOOK_M || Math.abs(b.z - c.z) > PEOPLE_LOOK_M || lies(b) || this.o.npcs.traffic.carFoot(b)) continue;
      if (b.r > 1.2 || b.role === "driver") {
        if ((b.v ?? 0) > 0.3 && oncoming(b.yaw, c.yaw)) continue;
        aheadCheck(b.x, b.z, 2.4);
      } else aheadCheck(b.x, b.z, 0.3);
    }
    const herd = this.o.npcs.traffic.herd;
    for (let i = 0; i < herd.length; i += 2) aheadCheck(herd[i], herd[i + 1], 0.3);
  }

  private freeAhead(c: Coach, s: SimState, el = 0): number {
    ahead.fx = -Math.sin(c.yaw);
    ahead.fz = -Math.cos(c.yaw);
    ahead.hw = this.box[0];
    ahead.nose = this.box[1];
    ahead.x = c.x;
    ahead.z = c.z;
    ahead.v = c.v;
    ahead.free = 60;
    this.o.npcs.bodiesNear(c.x, c.z, NOTE_M, this.around);
    if (!c.detour.off) this.peopleAhead(c, s);
    ahead.free = Math.min(ahead.free, this.laneFree(c, s, el));
    c.waitsFor = null;
    for (const q of this.coaches) {
      if (q === c || !q.prop.active || !this.givesWay(c, q)) continue;
      const before = ahead.free;
      aheadCheck(q.x, q.z, 6.2);
      if (ahead.free < before) c.waitsFor = q;
    }
    return ahead.free;
  }

  private note(x: number, z: number, yaw: number, foot: Foot, flags: number, v = 0): void {
    if (Math.abs(x - ahead.x) > NOTE_M || Math.abs(z - ahead.z) > NOTE_M) return;
    this.planner!.add(x, z, yaw, foot, flags, (x - ahead.x) * ahead.fx + (z - ahead.z) * ahead.fz - ahead.nose < -1.2, v / Math.max(1, ahead.v));
  }

  /** Tells the planner of everything the coach could touch. Vehicles go first: its list can fill up. */
  private lookAround(c: Coach, s: SimState): void {
    const T = this.o.npcs.traffic,
      p = s.player,
      bodies = this.around,
      swerving = c.detour.off !== 0;
    this.planner!.clear();
    for (const b of bodies) {
      const foot = T.carFoot(b);
      if (foot) {
        if (!swerving && (b.v ?? 0) > 0.3 && oncoming(b.yaw, c.yaw)) continue;
        this.note(b.x, b.z, b.yaw, foot, standsCar(b) ? STANDS : 0, b.v);
      } else if (lies(b)) this.note(b.x, b.z, b.yaw, LYING_FOOT, STANDS);
    }
    for (const q of T.solids) {
      if (Math.abs(q.x - ahead.x) > NOTE_M || Math.abs(q.z - ahead.z) > NOTE_M) continue;
      const mine = p.mode === "drive" && Math.hypot(q.x - p.x, q.z - p.z) < 2;
      this.note(q.x, q.z, q.yaw, T.kindFootprint(q.kind, q.color), !mine && Math.abs(q.speed ?? 0) < 0.1 ? STANDS : 0, q.speed);
    }
    for (const q of this.coaches) {
      if (q === c || !q.prop.active) continue;
      if (q.detour.off && oncoming(q.zone.yaw, c.yaw)) this.note(q.zone.x, q.zone.z, q.zone.yaw, q.zone.box, 0);
    }
    for (const q of this.coaches) if (q !== c && q.prop.active) this.note(q.x, q.z, q.yaw, this.box, PERSON);
    if (!s.interior && !this.ride && p.mode !== "inside" && p.mode !== "lift" && !p.perch) this.note(p.x, p.z, 0, PERSON_FOOT, PERSON);
    for (let i = 0, rl = this.o.net?.remotes.list; rl && i < rl.length; i++) {
      const q = rl[i].cur;
      if (q && !q.interior && !aboardBus(q)) this.note(q.x, q.z, q.yaw, q.mode === "drive" ? CAR_FOOT : PERSON_FOOT, PERSON, q.mode === "drive" ? q.speed : 0);
    }
    for (let i = 0; i < T.fixed.length; i += 2) this.note(T.fixed[i], T.fixed[i + 1], 0, LYING_FOOT, PERSON);
    for (let i = 0; i < T.herd.length; i += 2) this.note(T.herd[i], T.herd[i + 1], 0, PERSON_FOOT, PERSON);
    for (const b of bodies) {
      if (lies(b) || T.carFoot(b)) continue;
      bodyFoot.fill(Math.max(0.3, b.r > 1.2 ? b.r : 0));
      this.note(b.x, b.z, b.yaw, bodyFoot, PERSON);
    }
  }

  private meets(c: Coach, x: number, z: number, yaw: number, v: number, reach: number): boolean {
    return Math.abs(v) >= 0.3 && this.planner!.meets(c.s + ahead.nose, x, z, yaw, reach);
  }

  /** Somebody drives up beside the coach to overtake it. */
  private overtakes(c: Coach, x: number, z: number, v: number): boolean {
    const dx = x - ahead.x,
      dz = z - ahead.z,
      along = dx * ahead.fx + dz * ahead.fz,
      out = Math.abs(dz * ahead.fx - dx * ahead.fz);
    return v > 0.3 && out > 1.5 && out < 7 && along < ahead.nose + 8 && along > -12 - Math.max(0, v - c.v) * OVERTAKE_S;
  }

  private roadTaken(c: Coach, s: SimState, reach: number): boolean {
    const T = this.o.npcs.traffic,
      p = s.player;
    if (c.blockedT < TEAM_WAIT_S && T.team && !T.team.empty && T.team.near(ahead.x, ahead.z, TEAM_NEAR_M) < Infinity) return true;
    for (const b of this.o.npcs.bodies as readonly RoadBody[]) if (T.carFoot(b) && this.meets(c, b.x, b.z, b.yaw, b.v ?? 0, reach)) return true;
    for (const q of this.coaches) if (q !== c && q.prop.active && this.meets(c, q.x, q.z, q.yaw, 1, reach)) return true;
    if (p.mode === "drive" && (this.meets(c, p.x, p.z, p.yaw, p.speed, reach) || this.overtakes(c, p.x, p.z, p.speed))) return true;
    for (let i = 0, rl = this.o.net?.remotes.list; rl && i < rl.length; i++) {
      const q = rl[i].cur;
      if (q?.mode === "drive" && !q.interior && (this.meets(c, q.x, q.z, q.yaw, q.speed, reach) || this.overtakes(c, q.x, q.z, q.speed))) return true;
    }
    return false;
  }

  /** Metres of clear road for the coach's own shape. Starts a detour when something stands in the lane and there is a way round. */
  private laneFree(c: Coach, s: SimState, el: number): number {
    const D = this.planner!;
    this.lookAround(c, s);
    if (c.detour.off && c.s - AXLE_R > c.detour.back + c.detour.rampOut) this.endDetour(c);
    const free = D.free(c.s, c.detour, LOOK_M);
    c.standing = D.metStanding ? free : Infinity;
    const held = c.prop.heldBy!;
    held.for = free < HELD_M && c.v < 0.3 && c.door < 0 ? held.for + el : 0;
    held.x = D.metX;
    held.z = D.metZ;
    c.planT -= el;
    if (!D.metStanding) return free;
    if (c.detour.off || free > rampFor(c.v) + c.v * 1.5 + ROOM_M) return free;
    if (free >= RAMP_MIN && c.planT <= 0) {
      c.planT = PLAN_S;
      if (!this.roadTaken(c, s, free + ONCOMING_M) && D.plan(c.s, free, c.v, c.detour)) {
        D.zone(c.detour, c.zone);
        c.prop.passing = c.zone;
        c.backTo = NaN;
        c.standing = Infinity;
        return D.free(c.s, c.detour, LOOK_M);
      }
    }
    return Math.max(0, free - ROOM_M);
  }

  private endDetour(c: Coach): void {
    c.detour.off = 0;
    c.prop.passing = null;
  }

  /** Something stands too close to steer round: back up to where there is room. True while the coach does. */
  private backsUp(c: Coach, el: number): boolean {
    const D = this.planner!;
    if (Number.isNaN(c.backTo)) {
      if (c.blockedT < BACK_AFTER_S || c.v > 0.05) return false;
      c.backT -= el;
      if (c.backT > 0) return false;
      c.backT = PLAN_S;
      const swerving = c.detour.off !== 0;
      if (c.standing > STAND_OFF_M - 0.5) return false;
      const to = swerving ? c.detour.from - AXLE_F - 0.5 : c.s + c.standing - STAND_OFF_M;
      if (to >= c.s || (!swerving && !D.plan(to, STAND_OFF_M, 0, this.trial))) return false;
      c.backTo = to;
    }
    if (c.standing === Infinity || c.s <= c.backTo) {
      if (c.s <= c.backTo && c.detour.off) this.endDetour(c);
      c.backTo = NaN;
      c.v = 0;
      return false;
    }
    c.v = D.freeBehind(c.s, c.detour) ? -BACK_V : 0;
    c.s = Math.max(c.backTo, c.s + c.v * el);
    return true;
  }

  update(dt: number, s: SimState): void {
    this.build();
    const L = this.route;
    if (!L) return;
    // the shared clock, not capped frame time: a stalled tab must not fall behind the timetable other clients use
    const now = this.clock();
    let el = 0,
      jump = false,
      short = false;
    if (dt > 0) {
      const d = this.lastClock < 0 ? dt : now - this.lastClock;
      this.lastClock = now;
      jump = Math.abs(d) > GAP;
      short = Math.abs(d) < SHORT_GAP_S;
      el = clamp(d, 0, GAP);
    }
    for (let i = 0; i < this.coaches.length; i++) {
      const c = this.coaches[i];
      const tt = this.ttOf(i);
      const cyc = Math.floor(tt / L.cycle);
      const r = timetable(L, tt);
      const target = cyc * L.total + r.s;
      if (!c.init) {
        c.s = target;
        c.v = r.v;
        c.init = true;
        c.onTime = true;
      }
      const prop = c.prop;
      const to = jump && (c.onTime || !short) ? this.clearTo(c.s, target, s) : jump || target - c.s > LATE_M ? this.landing(c, target, s) : c.s;
      if (to !== c.s || (jump && c.onTime)) {
        this.skip(c, target, to, r.v);
        if (c.s < c.detour.from - LOOK_M || c.s - AXLE_R > c.detour.back + c.detour.rampOut) this.endDetour(c);
      } else if (el > 0) {
        if (prop.active && prop.v === 0 && c.v > 1.2) {
          c.hit = 4;
          c.v = 0;
          c.onTime = false;
          this.stats.hits++;
          this.say("The driver looks at you. For a long time.", c);
          if (this.ride?.ci === i) this.o.toast("The driver brakes. Your face meets the seat in front.", "bad");
        }
        this.shooDeer(c);
        const free = this.freeAhead(c, s, el);
        const diff = target - c.s;
        if (c.hit > 0) {
          c.hit -= el;
          c.v = 0;
        } else if (c.onTime && free > 12 + r.v * 1.2 && Math.abs(diff) < 3 + r.v * el) {
          c.s = target;
          c.v = r.v;
          c.blockedT = 0;
        } else {
          c.onTime = false;
          if (c.hold > 0) {
            c.hold -= el;
            c.v = 0;
            if (c.hold <= 0) c.s += 0.4;
          } else if (this.backsUp(c, el)) c.blockedT += el;
          else {
            const ns = this.nextStop(c.s);
            const toStop = ns.at - c.s;
            const k = Math.floor((((c.s % L.total) + L.total) % L.total) / 2);
            let want = diff <= 0.05 ? 0 : Math.min((L.V[k] ?? 8) * 1.25 + 0.5, r.v + diff * 0.6 + 0.8);
            want = Math.min(want, Math.sqrt(2 * 1.4 * Math.max(0, toStop)) + 0.2, Math.max(0, (free - 2.2) * 0.9));
            const acc = want < c.v ? (free < 14 ? 6 : 2.4) : 1.1;
            c.v = clamp(c.v + clamp(want - c.v, -acc * el, acc * el), 0, 15);
            if (c.v < 0.3 && free < 8) {
              c.blockedT += el;
              if (c.blockedT > 3 && prop.honkT <= 0) {
                prop.honkT = 12;
                this.say(c.blockedT > 9 ? "TÖÖT! (He points at the timetable.)" : "*honk*", c);
              }
            } else if (c.v > 1) c.blockedT = 0;
            const step = Math.min(c.v * el, Math.max(0, toStop));
            c.s += step;
            if (toStop - step < 0.05 && toStop >= 0 && c.v * el >= toStop - 0.05) {
              c.s = ns.at;
              c.v = 0;
              const tw = ((tt % L.cycle) + L.cycle) % L.cycle;
              const [a, b] = L.times[ns.j];
              c.hold = tw >= a && tw < b ? b - tw : 6;
              this.stats.lateHolds++;
              c.door = ns.j;
            }
          }
          if (Math.abs(target - c.s) < 0.6 && c.hold <= 0 && free > 15) c.onTime = true;
        }
      }
      const w = ((c.s % L.total) + L.total) % L.total;
      let door = -1;
      if (c.v < 0.3) for (let j = 0; j < L.stops.length; j++) if (Math.abs(L.stops[j].s - w) < 0.6 && (c.onTime ? r.stop === j : c.hold > 0)) door = j;
      c.door = door;
      this.pose(c);
      prop.active = true;
      prop.x = c.x;
      prop.y = c.y;
      prop.z = c.z;
      prop.yaw = c.yaw;
      prop.v = c.v;
      prop.braking = c.v < 0.3 || (c.onTime && r.v < c.v);
      prop.hazard = door >= 0 || c.hit > 0;
      const ns = this.nextStop(c.s);
      (prop as PropVehicle & { willStop?: boolean }).willStop = door >= 0 || ns.at - c.s < 50;
      if (prop.honkT > 0) prop.honkT = Math.max(0, prop.honkT - dt);
    }
  }

  /**
   * Where a late coach may jump to: never near the player and never past them, so it still serves their stop.
   * Goes by where the player stands, not by where they look: friends at one stop must get the same bus.
   */
  private landing(c: Coach, target: number, s: SimState): number {
    if (target <= c.s) return c.s;
    if (s.interior) return this.clearTo(c.s, target, s);
    if (this.nearPlayer(c.s, s)) return c.blockedT > STUCK_S && !this.nearPlayer(target, s) ? this.clearTo(c.s, target, s) : c.s;
    let to = c.s;
    while (to < target && !this.nearPlayer(to + 4, s)) to += 4;
    to = this.clearTo(c.s, Math.min(to, target), s);
    return to < target && to - c.s < MIN_JUMP_M ? c.s : to;
  }

  private nearPlayer(at: number, s: SimState): boolean {
    this.at(at);
    return Math.hypot(s.player.x - o4[0], s.player.z - o4[1]) < NEAR_M;
  }

  /** How far along its route the coach can be moved before it would land on a player. */
  private clearTo(from: number, target: number, s: SimState): number {
    const hw = this.box[0] + 0.8,
      nose = this.box[1] + 2.5;
    const p = s.player;
    const me = !this.ride && !s.interior && p.mode !== "inside" && p.mode !== "lift" && !p.perch;
    const others = this.o.net?.remotes.list;
    for (let q = from + nose; q < target + nose; q += 2) {
      this.at(q);
      let hit = me && Math.hypot(p.x - o4[0], p.z - o4[1]) < hw;
      for (let i = 0; others && !hit && i < others.length; i++) {
        const o = others[i].cur;
        if (o && !o.interior && !aboardBus(o)) hit = Math.hypot(o.x - o4[0], o.z - o4[1]) < hw;
      }
      if (hit) return Math.max(from, q - nose);
    }
    return target;
  }

  private skip(c: Coach, target: number, to: number, v: number): void {
    const from = c.s;
    c.backTo = NaN;
    c.skipped = -1;
    c.hit = 0;
    c.hold = 0;
    c.blockedT = 0;
    if (target < from - 0.6) {
      c.onTime = from - target > 30;
      if (c.onTime) {
        c.s = target;
        c.v = v;
      } else c.v = 0;
      return;
    }
    if (target <= from) {
      c.s = target;
      c.v = v;
      c.onTime = true;
      return;
    }
    c.s = to;
    c.v = to === target ? v : 0;
    c.onTime = to === target;
    const ns = this.nextStop(from + 0.7);
    if (ns.at < to - 0.6) c.skipped = ns.j;
  }

  private say(text: string, c: { x: number; y: number; z: number }, who = "Bus driver"): void {
    this.o.npcs.bubbles.say(text, new THREE.Vector3(c.x, c.y + 2.6, c.z), { seconds: 3.2, who, prio: 2 });
  }

  private tourCoach(): TourCoach | null {
    const runs = (this.o.tour as { runs?: Map<string, { coach: TourCoach | null }> } | null)?.runs;
    if (!runs) return null;
    for (const r of runs.values()) if (r.coach) return r.coach;
    return null;
  }

  private doorAt(x: number, z: number, yaw: number, out: number, tour: boolean): [number, number] {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw),
      rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    const along = tour ? DOOR_Z : DOOR_Z;
    return [x + fx * along + rx * (this.box[0] + out), z + fz * along + rz * (this.box[0] + out)];
  }

  private boardable(s: SimState): number | null {
    const p = s.player;
    if (this.ride || s.interior || s.blackout || (p.mode !== "walk" && p.mode !== "ski")) return null;
    if ((s.brawl?.downT ?? 0) > 0 || p.pee || s.crime?.weapon) return null;
    for (let i = 0; i < this.coaches.length; i++) {
      const c = this.coaches[i];
      if (c.door < 0 || !c.prop.active) continue;
      const [dx, dz] = this.doorAt(c.x, c.z, c.yaw, 1, false);
      const st = this.route!.stops[c.door];
      if (Math.hypot(p.x - dx, p.z - dz) < REACH || Math.hypot(p.x - st.wx, p.z - st.wz) < 4) return i;
    }
    const t = this.tourCoach();
    if (t && t.phase === "stand" && t.door > 0.5) {
      const [dx, dz] = this.doorAt(t.x, t.z, t.yaw, 1, true);
      if (Math.hypot(p.x - dx, p.z - dz) < 5) return -1;
    }
    return null;
  }

  private actions(): void {
    registerAction({
      id: "join:bus-board",
      // the bus drives off again, the friend standing at the stop does not
      beats: PEOPLE,
      priority: PRIORITY.seat + 10,
      focus: "static",
      label: (s) => {
        const i = this.boardable(s);
        if (i === null) return null;
        if (i < 0) return "Step aboard the tour coach";
        const pass = s.stats.hasLiftPass;
        return `Get on the ski bus${s.player.mode === "ski" ? ", skis off" : ""} (${pass ? "free" : `€${FARE}`})`;
      },
      run: (s, commands) => {
        const i = this.boardable(s);
        if (i === null) return false;
        if (s.player.bench) commands.push({ type: "benchSit", seat: null });
        if (s.player.mode === "ski") commands.push({ type: "toggleSkis" });
        this.pendingBoard = { ci: i };
      },
      at: (s) => {
        const i = this.boardable(s);
        if (i === null) return null;
        const c = i >= 0 ? this.coaches[i] : this.tourCoach();
        if (!c) return null;
        const [x, z] = this.doorAt(c.x, c.z, c.yaw, 0.5, i < 0);
        return { x, z, r: 7 };
      },
    });
    registerAction({
      id: "join:bus-off",
      standing: () => this.canGetOff(),
      priority: PRIORITY.seat + 10,
      focus: "static",
      label: (s) => {
        const r = this.ride;
        if (!r || s.interior) return null;
        if (r.ci < 0) return "Ask the driver to stop";
        const c = this.coaches[r.ci];
        if (c.door >= 0) return `Get off here (${this.stopName(c.door)})`;
        const ns = this.nextStop(c.s + 0.7);
        return r.want ? "Stay on the bus" : `Get off at the next stop (${this.stopName(ns.j)})`;
      },
      run: (s) => {
        const r = this.ride;
        if (!r) return false;
        if (r.ci < 0) {
          const t = this.tourCoach();
          if (t && t.v < 0.5) this.alight(s, "The driver did not even look up.");
          else this.o.toast('Driver: "Next stop: the airport. Or the roadside. Sit."', "info");
          return;
        }
        const c = this.coaches[r.ci];
        if (c.door >= 0) this.alight(s, pick(OFF_LINES));
        else r.want = !r.want;
      },
    });
  }

  steer(input: SimInput): void {
    if (!this.ride) return;
    input.forward = 0;
    input.right = 0;
    input.run = false;
    input.jump = false;
    input.jumpHeld = false;
  }

  tick(s: SimState): void {
    const p = s.player;
    const pb = this.pendingBoard;
    if (pb && !p.bench && p.mode === "walk") {
      this.pendingBoard = null;
      this.board(s, pb.ci);
    } else if (pb && p.mode !== "walk" && p.mode !== "ski") this.pendingBoard = null;
    const r = this.ride;
    if (!r) return;
    r.t += 1 / 60;
    if (s.blackout || p.mode !== "walk" || s.interior || (s.brawl?.downT ?? 0) > 0 || p.bench) {
      this.alight(s, s.blackout ? "" : "You're off the bus.");
      return;
    }
    let cx: number, cy: number, cz: number, yaw: number;
    if (r.ci < 0) {
      const t = this.tourCoach();
      if (!t) return this.alight(s, pick(COACH_OFF));
      ({ x: cx, y: cy, z: cz, yaw } = t);
      if (t.phase === "out" && Math.hypot(t.x - r.bx, t.z - r.bz) > 260) return this.alight(s, pick(COACH_OFF));
    } else {
      const c = this.coaches[r.ci];
      ({ x: cx, y: cy, z: cz, yaw } = c);
      r.seat = this.seatOf(this.o.net?.selfId ?? 0, c);
      if (c.skipped >= 0) {
        const st = this.route!.stops[c.skipped];
        c.skipped = -1;
        if (r.want) {
          this.alight(s, pick(OFF_LINES));
          p.x = st.wx;
          p.z = st.wz;
          p.y = this.o.world.heightAt(st.wx, st.wz);
          return;
        }
      }
      if (c.door !== r.lastDoor) {
        if (c.door >= 0) {
          if (r.want) {
            if (s.stats.intox >= 60 && !r.slept && Math.random() < 0.5) {
              r.slept = true;
              this.stats.slept++;
              this.o.toast(pick(SLEEP_LINES), "info");
            } else {
              r.lastDoor = c.door;
              return this.alight(s, pick(OFF_LINES));
            }
          }
        } else if (r.lastDoor >= 0) {
          const ns = this.nextStop(c.s + 0.7);
          this.say(`Next stop: ${this.stopName(ns.j)}.`, c);
          if (r.slept) r.want = true;
        }
        r.lastDoor = c.door;
      }
    }
    void cy;
    this.pin(s, cx, cz, yaw, r.seat, r.ci < 0);
  }

  private pin(s: SimState, x: number, z: number, yaw: number, seat: number, coach: boolean): void {
    const p = s.player;
    seatLocal(seat, coach, _seat);
    const a = _seat[0],
      b = _seat[1];
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw),
      rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    p.x = x + fx * a + rx * b;
    p.z = z + fz * a + rz * b;
    p.y = this.o.world.heightAt(p.x, p.z);
    p.yaw = yaw;
    p.vx = p.vy = p.vz = 0;
    p.speed = 0;
    p.grounded = true;
  }

  private takenSeats(x: number, z: number): Set<number> {
    const out = new Set<number>();
    for (const r of this.o.net?.remotes.map.values() ?? []) {
      const q = r.cur;
      if (!q) continue;
      if (!aboardBus(q) || Math.hypot(q.x - x, q.z - z) > 9) continue;
      out.add(r.id % SEATS);
    }
    return out;
  }

  private board(s: SimState, ci: number): void {
    const p = s.player;
    const t = ci < 0 ? this.tourCoach() : null;
    if (ci >= 0 ? this.coaches[ci].door < 0 : !t) return void this.o.toast("The doors close in your face.", "info");
    const c = ci >= 0 ? this.coaches[ci] : t!;
    let seat: number;
    if (ci >= 0) {
      this.coaches[ci].skipped = -1;
      seat = this.seatOf(this.o.net?.selfId ?? 0, this.coaches[ci]);
    } else {
      const taken = this.takenSeats(c.x, c.z);
      seat = (this.o.net?.selfId ?? 0) % SEATS;
      for (let k = 0; k < SEATS && taken.has(seat); k++) seat = (seat + 1) % SEATS;
    }
    this.ride = { ci, seat, want: false, slept: false, lastDoor: ci >= 0 ? this.coaches[ci].door : -1, bx: c.x, bz: c.z, t: 0 };
    this.stats.boarded++;
    if (ci < 0) {
      this.stats.coachRides++;
      this.say(pick(COACH_LINES).replace(/^Driver: /, ""), c, "Coach driver");
    } else if (s.stats.hasLiftPass) this.o.toast(pick(BOARD_LINES), "info");
    else if (s.stats.money >= FARE) {
      s.stats.money -= FARE;
      this.o.toast(pick(PAY_LINES), "info");
    } else this.say(BROKE_LINE, c);
    s.stats.fun += 2;
    this.pin(s, c.x, c.z, c.yaw, seat, ci < 0);
    void p;
  }

  alight(s: SimState, line: string): void {
    const r = this.ride;
    if (!r) return;
    this.ride = null;
    this.stats.alighted++;
    const c = r.ci >= 0 ? this.coaches[r.ci] : this.tourCoach();
    const p = s.player;
    if (c) {
      const [x, z] = this.doorAt(c.x, c.z, c.yaw, 1.1, r.ci < 0);
      p.x = x;
      p.z = z;
      p.y = this.o.world.heightAt(x, z);
      p.yaw = c.yaw - Math.PI / 2;
    }
    if (line) this.o.toast(line, "info");
  }

  /** riding: the wire kind and the seat lift (m) */
  get riding(): { kind: number; lift: number } | null {
    const r = this.ride;
    if (!r) return null;
    return r.ci < 0 ? { kind: JK.coach, lift: COACH_FLOOR } : { kind: JK.bus, lift: BUS_FLOOR };
  }

  debug(): unknown {
    const L = this.route;
    return {
      cycle: L?.cycle,
      total: L?.total,
      stops: L?.stops.map((q, j) => ({ ...q, shown: stopShown(q.name), t: L.times[j] })),
      clock: this.clock(),
      coaches: this.coaches.map((c) => ({ s: c.s, v: c.v, x: c.x, z: c.z, yaw: c.yaw, door: c.door, onTime: c.onTime, hold: c.hold })),
      ride: this.ride,
      stats: this.stats,
      dwell: DWELL,
    };
  }
}
