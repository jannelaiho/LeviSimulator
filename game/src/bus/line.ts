/**
 * (join) Board the buses: the village ski bus line and the tour coach from Kittilä airport.
 *
 * Ski bus ("Skibussi 1", src/bus/route.ts): three coaches run the line a third of a cycle apart (the
 * cycle is about 23 minutes, so one comes every 8 or so). Where each one is comes
 * from the timetable and the clock: online the server clock (RemotePlayers.serverNow), offline Date.now(), so
 * every client has them at the same place at the same moment. They are scripted traffic vehicles
 * (Vehicles.props, like the tour coach): drawn with the traffic bus model, solid, climbable (src/player/climb.ts),
 * traffic queues behind them. They brake for people / cars in their lane; a coach held up falls behind the
 * timetable and makes the time up (up to 25 % faster, never through a stop: a late coach still stands 6 s).
 * At every stop it stands DWELL s with hazard lights on. Shelter waiters (src/npc/sitters.ts) see it via
 * Vehicles.busNear: a coach flagged `willStop` only counts once it stands, so they board instead of shouting.
 *
 * Passenger (local player): stand or sit by the stop while a coach stands there -> E "Get on" (free with a lift
 * pass, else €4) -> pinned to a seat inside (mode "walk", seated pose lifted onto the coach floor), the camera
 * lifted above the roof. Stops are announced by the driver (subtitle). E "Get off at the next stop" (again: never
 * mind); at a stop E "Get off here". Drunk passengers may sleep through their stop. Anything that takes the player
 * (police, a punch, a blackout, a teleport) ends the ride beside the coach.
 *
 * Tour coach (src/events/bus.ts): while it stands at the kerb with the door open, E "Step aboard the tour coach":
 * the driver has a line, you ride along out of the village and get put off at the roadside ("Wrong day").
 *
 * Multiplayer: no messages; the coaches are the timetable's. A passenger sends JOIN_TAG kind bus/coach in vcol
 * (src/bus/wire.ts): other clients draw them seated at coach-floor height where their position says (src/events/
 * joinView.ts), i.e. inside the coach their own copy of the timetable has at the same spot.
 */
import * as THREE from "three";
import type { SimInput, SimState } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { PropVehicle } from "../npc/vehicles";
import type { Net } from "../net";
import { registerAction, PRIORITY } from "../player/actions";
import { seatsNear } from "../world/seats";
import { AXLE_F, AXLE_R, buildLine, DOOR_Z, DWELL, pathAt, timetable, type BusLineRoute, type StopSpot } from "./route";
import { isVirtualStop, stopKerb } from "../world/busStopKerb";
import { joinFromWire, JK, JOIN_TAG, JOIN_TAG_MASK } from "./wire";
import { remoteSeat } from "../net/remotes";
import { stopShown } from "./stopNames";

export const FARE = 4;
/** coach floor above the road (low-floor ski bus / tour coach) and seat height above the floor */
export const BUS_FLOOR = 0.42;
export const COACH_FLOOR = 0.95;
const COLOR = new THREE.Color("#2f8f4e");
const REACH = 6;
/** coaches on the line, evenly spread over the timetable */
const COACHES = 3;
const yawOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
const o4 = [0, 0, 0, 0];

const BOARD_LINES = [
  "The driver nods at your lift pass like it personally owes him money.",
  '"Sit down, hold on, no singing."',
  "The bus smells of wet wool and ambition.",
  "Someone's ski pole is in your seat. You sit carefully.",
];
const PAY_LINES = ["You pay €4 in coins, slowly. The queue behind you ages visibly.", "€4. The driver gives change in Finnish."];
const BROKE_LINE = '"No money? Sit down. Don\'t tell anyone."';
const OFF_LINES = ['"Kiitos!" The doors hiss shut behind you.', "You step off the bus like a returning astronaut."];
const SLEEP_LINES = ["Zzz… you wake up as the doors close. That WAS your stop.", "You nod off against the window and dream of glögi. Your stop waves goodbye."];
const COACH_LINES = [
  'Driver: "This coach goes back to the airport. You have no suitcase. Sit down, I\'ll put you off at the edge of town."',
  "Driver: \"Group 'Santa Experience Deluxe'? No? Sit at the back.\"",
];
const COACH_OFF = [
  'Driver: "Wrong day. Out you get." The coach rolls on to the airport without you.',
  'The coach stops at the roadside. "Holiday not over yet. Walk."',
];

interface Coach {
  prop: PropVehicle;
  /** unwrapped distance along the route (cycles * total + s) */
  s: number;
  v: number;
  init: boolean;
  /** standing at a stop after arriving late (s) */
  hold: number;
  /** stuck after hitting someone (s) */
  hit: number;
  /** stop index it stands at with the doors open (-1 = none) */
  door: number;
  /** following the timetable exactly (false = held up / catching up) */
  onTime: boolean;
  blockedT: number;
  /** the first stop it went past while a gap in the updates was skipped, for a rider who wanted off there (-1 = none) */
  skipped: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface Ride {
  /** coach index, -1 = the tour coach */
  ci: number;
  seat: number;
  want: boolean;
  slept: boolean;
  /** stop the coach stood at last frame (-1 = moving) */
  lastDoor: number;
  /** where the tour coach was boarded */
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
  /** the events tour bus (src/events/bus.ts TourBus) */
  tour: unknown;
}

/** what we read of the tour bus (src/events/bus.ts keeps its runs private; read-only here) */
type TourCoach = { phase: string; door: number; x: number; y: number; z: number; yaw: number; v: number };

/** seat i inside the coach, written to `out`: [along (forward +), across (right +)] */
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
/** a remote passenger this close to one of our coaches (m) is drawn on its seat: a late sender trails the coach */
const SEAT_SNAP = 25;
/** a gap between updates longer than this (s of the shared clock: a stalled tab, a pause) is skipped, not driven */
const GAP = 1;

export class BusLine {
  route: BusLineRoute | null = null;
  private built = false;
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
      };
      o.npcs.traffic.props.push(prop);
      this.coaches.push({ prop, s: 0, v: 0, init: false, hold: 0, hit: 0, door: -1, onTime: true, blockedT: 0, skipped: -1, x: 0, y: 0, z: 0, yaw: 0 });
    }
    this.actions();
    remoteSeat.at = (id, s) => this.seatRemote(id, s);
  }

  /** Another player riding the ski bus: on a seat of our coach nearest where they are (src/net/remotes.ts remoteSeat). */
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

  /**
   * The seat of rider `id` on coach c. Every player riding it (the other players near it, and us when we ride it)
   * takes the seat their id points at, in id order, or the next free one after it: every client sees the same
   * riders and so seats them alike, and nobody is drawn in someone's lap.
   */
  private seatOf(id: number, c: Coach): number {
    const ids = this._ids;
    ids.length = 0;
    ids.push(id);
    const self = this.o.net?.selfId ?? 0;
    if (self !== id && this.ride && this.coaches[this.ride.ci] === c) ids.push(self);
    for (const r of this.o.net?.remotes.map.values() ?? []) {
      const q = r.cur;
      if (r.id === id || !q || (q.vcol & JOIN_TAG_MASK) !== JOIN_TAG || (q.vcol & 15) !== JK.bus) continue;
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

  // ------------------------------------------------------------------ line
  private build(): void {
    if (this.built) return;
    this.built = true;
    try {
      const f = this.o.npcs.traffic.kindFootprint("bus", "#ffffff");
      this.box[0] = f[0];
      this.box[1] = f[1];
      this.box[2] = f[2];
    } catch {
      /* defaults */
    }
    const roads = this.o.world.features.roads;
    const benches = seatsNear(-1650, -1900, 1500).filter((st) => st.key.startsWith("bus:"));
    const stops: StopSpot[] = [];
    for (const b of this.o.world.features.busStops ?? []) {
      if (isVirtualStop(b.name)) continue;
      const kerb = stopKerb(roads, b.x, b.z);
      if (!kerb) continue;
      // people wait on the shelter bench where there is one, else by the sign
      let wx = kerb.signX,
        wz = kerb.signZ;
      for (const st of benches) if (Math.hypot(st.x - b.x, st.z - b.z) < 14) (wx = st.x), (wz = st.z);
      stops.push({ name: b.name, x: b.x, z: b.z, nx: kerb.nx, nz: kerb.nz, wx, wz });
    }
    try {
      this.route = buildLine(roads, stops);
    } catch (e) {
      console.warn("[join] bus line", e);
      this.route = null;
    }
  }

  /** shared clock at the last update that ran (-1 = none yet) */
  private lastClock = -1;
  /** tests only: seconds added to the clock (set the same on every client to keep them together) */
  offset = 0;
  /** the shared clock (seconds) */
  clock(): number {
    const n = this.o.net;
    return (n && n.client.isOnline ? n.remotes.serverNow() : Date.now()) / 1000 + this.offset;
  }

  /** timetable time of coach i */
  private ttOf(i: number): number {
    const L = this.route!;
    return this.clock() + i * (L.cycle / COACHES);
  }

  private stopName(j: number): string {
    const L = this.route;
    return L ? stopShown(L.stops[((j % L.stops.length) + L.stops.length) % L.stops.length].name) : "";
  }

  /** index of the next stop at / after unwrapped s */
  private nextStop(s: number): { j: number; at: number } {
    const L = this.route!;
    const cyc = Math.floor(s / L.total),
      w = s - cyc * L.total;
    for (let j = 0; j < L.stops.length; j++) if (L.stops[j].s >= w - 0.3) return { j, at: cyc * L.total + L.stops[j].s };
    return { j: 0, at: (cyc + 1) * L.total + L.stops[0].s };
  }

  private pose(c: Coach): void {
    const L = this.route!,
      w = this.o.world;
    const sw = ((c.s % L.total) + L.total) % L.total; // the timetable's wrap (the polyline is up to DS longer)
    pathAt(L.pts, L.cum, sw + AXLE_F, o4);
    const fx = o4[0],
      fz = o4[1];
    pathAt(L.pts, L.cum, sw - AXLE_R, o4);
    const rx = o4[0],
      rz = o4[1];
    let dx = fx - rx,
      dz = fz - rz;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const k = AXLE_R / (AXLE_F + AXLE_R);
    c.x = rx + (fx - rx) * k;
    c.z = rz + (fz - rz) * k;
    c.yaw = yawOf(dx, dz);
    const hf = w.heightAt(c.x + dx * AXLE_F, c.z + dz * AXLE_F),
      hr = w.heightAt(c.x - dx * AXLE_R, c.z - dz * AXLE_R);
    c.y = hr + (hf - hr) * k;
    c.prop.pitch = Math.atan2(hf - hr, AXLE_F + AXLE_R);
  }

  /** free road ahead of the nose (m): the player (not riding), other players (not passengers), NPCs, cars */
  private freeAhead(c: Coach, s: SimState): number {
    const fx = -Math.sin(c.yaw),
      fz = -Math.cos(c.yaw);
    const hw = this.box[0],
      nose = this.box[1];
    let free = 60;
    const check = (x: number, z: number, r: number) => {
      const dx = x - c.x,
        dz = z - c.z;
      const along = dx * fx + dz * fz - nose;
      if (along < -1.2 || along > 40) return;
      if (Math.abs(dx * -fz + dz * fx) > hw + r + 0.1 + Math.max(0, along - 15) * 0.05) return;
      free = Math.min(free, along - r);
    };
    const p = s.player;
    if (!this.ride && !s.interior && p.mode !== "inside" && p.mode !== "lift" && !p.perch) check(p.x, p.z, p.mode === "drive" ? 1.2 : 0.45);
    for (const r of this.o.net?.remotes.map.values() ?? []) {
      const q = r.cur;
      if (!q || q.interior) continue;
      const jw = joinFromWire(q.vcol);
      if (jw && (jw.kind === JK.bus || jw.kind === JK.coach)) continue;
      check(q.x, q.z, q.mode === "drive" ? 1.2 : 0.45);
    }
    for (const b of this.o.npcs.bodies) {
      if (Math.abs(b.x - c.x) > 50 || Math.abs(b.z - c.z) > 50) continue;
      if (b.r > 1.2 || b.role === "driver") {
        const bv = (b as { v?: number }).v ?? 0;
        if (bv > 0.3 && Math.abs(Math.atan2(Math.sin(b.yaw - c.yaw), Math.cos(b.yaw - c.yaw))) > 2.2) continue;
        check(b.x, b.z, 2.4);
      } else check(b.x, b.z, 0.3);
    }
    for (const q of this.o.npcs.traffic.solids) check(q.x, q.z, 1.2);
    for (const q of this.coaches) if (q !== c && q.prop.active) check(q.x, q.z, 6.2);
    return free;
  }

  // ------------------------------------------------------------------ per frame
  /** Every frame (dt = 0 while paused). */
  update(dt: number, s: SimState): void {
    this.build();
    const L = this.route;
    if (!L) return;
    // the coaches move by the shared clock, not by the frame time (capped in main.ts): a slow frame or a stalled tab
    // must not leave them behind the timetable the other clients run. Paused (dt 0) they stand; the time missed is
    // made up when the game runs again.
    const now = this.clock();
    let el = 0,
      jump = false;
    if (dt > 0) {
      const d = this.lastClock < 0 ? dt : now - this.lastClock;
      this.lastClock = now;
      jump = Math.abs(d) > GAP;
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
      if (jump || Math.abs(target - c.s) > 400) this.skip(c, target, r.v, s);
      else if (el > 0) {
        // run someone over (src/drive/impacts.ts zeroes the prop's speed): stop, hazards, a look from the driver
        if (prop.active && prop.v === 0 && c.v > 1.2) {
          c.hit = 4;
          c.v = 0;
          c.onTime = false;
          this.stats.hits++;
          this.say("The driver looks at you over his glasses. For a long time.", c);
          if (this.ride?.ci === i) this.o.toast("The driver stands on the brakes. Your face meets the seat in front. Ow.", "bad");
        }
        const free = this.freeAhead(c, s);
        const diff = target - c.s;
        if (c.hit > 0) {
          c.hit -= el;
          c.v = 0;
        } else if (c.onTime && free > 12 + r.v * 1.2 && Math.abs(diff) < 3 + r.v * el) {
          // on the timetable: exactly where it says (same on every client)
          c.s = target;
          c.v = r.v;
          c.blockedT = 0;
        } else {
          c.onTime = false;
          if (c.hold > 0) {
            c.hold -= el;
            c.v = 0;
            // done: just past the stop, so the next one is ahead (standing on it, it arrived there again and again)
            if (c.hold <= 0) c.s += 0.4;
          } else {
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
              // arrived (late): stand the rest of the dwell, at least 6 s
              c.s = ns.at;
              c.v = 0;
              const tw = ((tt % L.cycle) + L.cycle) % L.cycle;
              const [a, b] = L.times[ns.j];
              c.hold = tw >= a && tw < b ? b - tw : 6;
              this.stats.lateHolds++;
              c.door = ns.j;
            }
          }
          // caught up again
          if (Math.abs(target - c.s) < 0.6 && c.hold <= 0 && free > 15) c.onTime = true;
        }
      }
      // doors: standing at a stop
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
      // (join) Vehicles.busNear: shelter waiters wait for it to stand instead of shouting it went past
      const ns = this.nextStop(c.s);
      (prop as PropVehicle & { willStop?: boolean }).willStop = door >= 0 || ns.at - c.s < 50;
      if (prop.honkT > 0) prop.honkT = Math.max(0, prop.honkT - dt);
    }
  }

  /**
   * A gap in the updates: the coach goes straight to where the timetable has it, as on every other client, and
   * carries its rider there. It never jumps through a player standing in its lane (us, or another player on foot or
   * in a car): it stops short of the first one and then drives on as a held-up coach would.
   */
  private skip(c: Coach, target: number, v: number, s: SimState): void {
    const from = c.s;
    c.skipped = -1;
    c.hit = 0;
    c.hold = 0;
    c.blockedT = 0;
    if (target < from - 0.6) {
      c.onTime = from - target > 30;
      if (c.onTime) {
        // the clock stepped back a long way (a test, a clock correction): back where the timetable has it
        c.s = target;
        c.v = v;
      } else c.v = 0; // a little ahead of the timetable: wait for it
      return;
    }
    if (target <= from) {
      // standing at a stop through the gap
      c.s = target;
      c.v = v;
      c.onTime = true;
      return;
    }
    let to = target;
    const L = this.route!;
    const hw = this.box[0] + 0.8,
      nose = this.box[1] + 2.5;
    const p = s.player;
    const me = !this.ride && !s.interior && p.mode !== "inside" && p.mode !== "lift" && !p.perch;
    for (let q = from + nose; q < target + nose; q += 2) {
      pathAt(L.pts, L.cum, ((q % L.total) + L.total) % L.total, o4);
      let hit = me && Math.hypot(p.x - o4[0], p.z - o4[1]) < hw;
      if (!hit)
        for (const rp of this.o.net?.remotes.map.values() ?? []) {
          const o = rp.cur;
          if (!o || o.interior) continue;
          const jw = joinFromWire(o.vcol);
          if (jw && (jw.kind === JK.bus || jw.kind === JK.coach)) continue;
          if (Math.hypot(o.x - o4[0], o.z - o4[1]) < hw) {
            hit = true;
            break;
          }
        }
      if (hit) {
        to = Math.max(from, q - nose);
        break;
      }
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

  // ------------------------------------------------------------------ the tour coach
  private tourCoach(): TourCoach | null {
    const runs = (this.o.tour as { runs?: Map<string, { coach: TourCoach | null }> } | null)?.runs;
    if (!runs) return null;
    for (const r of runs.values()) if (r.coach) return r.coach;
    return null;
  }

  /** world door point of a coach pose (kerb side = right), `out` m out from the body */
  private doorAt(x: number, z: number, yaw: number, out: number, tour: boolean): [number, number] {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw),
      rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    const along = tour ? DOOR_Z : DOOR_Z;
    return [x + fx * along + rx * (this.box[0] + out), z + fz * along + rz * (this.box[0] + out)];
  }

  // ------------------------------------------------------------------ boarding / riding
  /** a coach standing with its doors open that the player can reach: index, or -1 = the tour coach, null = none */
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
      priority: PRIORITY.seat + 10, // above "Stand up" on the shelter bench
      focus: "static",
      label: (s) => {
        const i = this.boardable(s);
        if (i === null) return null;
        if (i < 0) return "Step aboard the tour coach";
        const pass = s.stats.hasLiftPass;
        return `Get on the ski bus${s.player.mode === "ski" ? ", skis off" : ""} (${pass ? "free with your lift pass" : `€${FARE}`})`;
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
        // (prompt2) the door: big radius, so a bench in the shelter right beside you does not out-rank the bus
        const [x, z] = this.doorAt(c.x, c.z, c.yaw, 0.5, i < 0);
        return { x, z, r: 7 };
      },
    });
    registerAction({
      id: "join:bus-off",
      priority: PRIORITY.seat + 10,
      focus: "static",
      label: (s) => {
        const r = this.ride;
        if (!r || s.interior) return null;
        if (r.ci < 0) return "Ask the driver to stop";
        const c = this.coaches[r.ci];
        if (c.door >= 0) return `Get off here (${this.stopName(c.door)})`;
        const ns = this.nextStop(c.s + 0.7);
        return r.want ? `Getting off at ${this.stopName(ns.j)} (stay on)` : `Get off at the next stop (${this.stopName(ns.j)})`;
      },
      run: (s) => {
        const r = this.ride;
        if (!r) return false;
        if (r.ci < 0) {
          const t = this.tourCoach();
          if (t && t.v < 0.5) this.alight(s, "You climb back out. The driver did not even look up.");
          else this.o.toast('Driver: "Next stop: the airport. Or the roadside. Sit."', "info");
          return;
        }
        const c = this.coaches[r.ci];
        if (c.door >= 0) this.alight(s, pick(OFF_LINES));
        else r.want = !r.want;
      },
    });
  }

  /** Before step(): no walking while riding. */
  steer(input: SimInput): void {
    if (!this.ride) return;
    input.forward = 0;
    input.right = 0;
    input.run = false;
    input.jump = false;
    input.jumpHeld = false;
  }

  /** After step(): board, pin to the seat, stops, interruptions. */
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
    // something else took the player: off the bus where it is
    if (s.blackout || p.mode !== "walk" || s.interior || (s.brawl?.downT ?? 0) > 0 || p.bench) {
      this.alight(s, s.blackout ? "" : "You're off the bus. Not how you planned it.");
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
      // another rider who boarded can move us along by a seat: the same on every client
      r.seat = this.seatOf(this.o.net?.selfId ?? 0, c);
      // the coach went past the stop we wanted while a gap was skipped: we got off there, as the timetable has it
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
      // arriving at / leaving a stop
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
      const jw = joinFromWire(q.vcol);
      if (!jw || (jw.kind !== JK.bus && jw.kind !== JK.coach) || Math.hypot(q.x - x, q.z - z) > 9) continue;
      out.add(Math.floor(Math.random() * SEATS)); // close enough: we just avoid sitting in a lap
    }
    return out;
  }

  private board(s: SimState, ci: number): void {
    const p = s.player;
    const t = ci < 0 ? this.tourCoach() : null;
    if (ci >= 0 ? this.coaches[ci].door < 0 : !t) return void this.o.toast("The doors close in your face. Next one.", "info");
    const c = ci >= 0 ? this.coaches[ci] : t!;
    let seat: number;
    if (ci >= 0) {
      this.coaches[ci].skipped = -1;
      seat = this.seatOf(this.o.net?.selfId ?? 0, this.coaches[ci]);
    } else {
      const taken = this.takenSeats(c.x, c.z);
      seat = Math.floor(Math.random() * SEATS);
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

  /** off the bus: on the kerb beside the door */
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

  /** tests / debug */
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
