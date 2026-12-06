/**
 * (busfix) The tour bus from Kittilä airport (happening kind "bus").
 *
 * Before: the coach and its tourists were pure functions of the game clock. The clock runs one game minute per
 * real second, and the script treated it as game minutes at one metre a game second: the tourists crossed the
 * village at 60 m/s (the coach did 290 m in 8 s), in straight lines through buildings, and the coach was an
 * instanced prop with no collision at all.
 *
 * Now the happening only says WHEN (h.start); everything that moves is simulated here in real seconds:
 *
 *   coach       a scripted traffic vehicle (src/npc/vehicles.ts PropVehicle): drawn with the traffic coach model,
 *               solid for walkers / skiers / the player's car, runs people over like other traffic, traffic queues
 *               behind it. It drives the route in src/events/busRoute.ts on a speed profile (40-50 km/h, slower
 *               in bends, braking to the stop), brakes for people and vehicles in its lane, opens the door on the
 *               kerb side, lets everyone off, and drives on out of the village.
 *   passengers  step off one at a time, then walk (1.1-1.4 m/s, towing a suitcase) along the road edge to a hotel
 *               or a place in the village centre and go in through the door.
 *
 * The clock is only used to place things that nobody saw arrive: joining mid-event, coming back from far away or
 * after a time skip, the coach and the walkers are put where the timetable has them, but only out of sight (or
 * right after a camera cut). In view nothing ever jumps: a clock step just means they are late or early.
 * Time skips, the shared online clock stepping, a hidden tab (the game then runs 10 Hz frames) are all the same case.
 */
import * as THREE from "three";
import type { SimState } from "../sim";
import type { NpcSystem } from "../npc";
import type { PropVehicle } from "../npc/vehicles";
import type { Pt, World } from "../types";
import { hash01 } from "../npc/rng";
import type { Actor, Actors } from "./actors";
import { walkRoutes } from "./busRoute";
import { Path, type Places } from "./places";
import type { EventProps } from "./props";
import { seedT, type Happening } from "./schedule";

/** passengers per coach */
const N = 14;
/** seconds from the happening's start until the coach stands at the stop */
export const BUS_ARRIVE_T = 60;
/** doors open this long after it stops; one passenger every GAP_T s; it leaves LEAVE_T s after the last one */
const DOORS_T = 2.5;
const GAP_T = 2.4;
const LEAVE_T = 5;
/** seconds from the start until it pulls away (the happening's nominal end: src/events/schedule.ts) */
export const BUS_DEPART_T = BUS_ARRIVE_T + DOORS_T + N * GAP_T + LEAVE_T;
/** passengers may still be walking this long after the start */
const TAIL_T = 520;
/** speed-profile sample spacing (m) */
const DS = 2;
/** axle offsets from the model origin (src/drive/vehicleLook.ts busShape), door centre (forward of the origin) */
const AXLE_F = 3.9;
const AXLE_R = 3.4;
const DOOR_Z = 5.15;
const COACH = new THREE.Color("#b3261e");
const CASE = ["#e0302a", "#2a62e0", "#ffd21a", "#29a84a", "#ff5ad8", "#202020"].map((h) => new THREE.Color(h));
const LINES = ["Where is Santa?", "It's so DARK", "My wheels don't work on snow!", "Is this Rovaniemi?", "Why is the sun broken?"];
/** which destination each passenger heads for (index into the list: nearest hotels first, then two places in the centre) */
const DEST_OF = [0, 1, 0, 2, 1, 3, 0, 1, 2, 0, 4, 1, 0, 2];

const yawOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const angDiff = (a: number, b: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
/** half lengths of the traffic types (src/npc/vehicles.ts LEN): how far their tails stick out behind their centres */
const HALF_LEN = [2.2, 2.3, 6, 1.45, 4, 3.25, 2.6];
const o4 = [0, 0, 0, 0];
const p4 = [0, 0, 0, 0];

/** Structural view of src/net (remote players the coach brakes for). */
export interface BusNet {
  readonly remotes: { readonly map: Map<number, { cur: { x: number; z: number; interior: string; mode: string } | null }> };
}

export interface TourBusOptions {
  world: World;
  npcs: NpcSystem;
  P: Places;
  actors: Actors;
  props: EventProps;
  net?: BusNet | null;
  /** a line every `every` s from whoever has the key (EventSystem.chant) */
  chant: (key: string, lines: readonly string[], x: number, y: number, z: number, every: number) => void;
  say: (text: string, x: number, y: number, z: number) => void;
}

interface Dest {
  name: string;
  path: Path;
  /** goes in through a door at the end (else: wanders off, removed out of sight) */
  enter: boolean;
}

interface Coach {
  /** path distance of the model origin */
  s: number;
  v: number;
  phase: "in" | "stand" | "out";
  /** seconds standing at the stop */
  standT: number;
  /** 0..1 */
  door: number;
  /** seconds it stays put after knocking someone over */
  hold: number;
  /** seconds stopped behind something */
  blockedT: number;
  /** what it last stopped for: a person / the player ("p") or a vehicle ("v") */
  blocker: "p" | "v" | "";
  /** free road ahead last frame and where the nearest thing in the way was (tests) */
  free?: number;
  bx?: number;
  bz?: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

interface Walker {
  i: number;
  key: string;
  dest: Dest;
  /** walking speed (m/s) */
  v: number;
  /** personal sideways offset from the walking line (m) */
  lat: number;
  /** 0 stepping off the coach, 1 walking */
  phase: 0 | 1;
  /** distance along dest.path */
  prog: number;
  x: number;
  z: number;
  yaw: number;
  /** where it steps down to (phase 0) */
  tx: number;
  tz: number;
  /** suitcase */
  cx: number;
  cz: number;
  cyaw: number;
  best: number;
  stall: number;
  /** current speed (eases in and out) */
  sp: number;
  /** when it stepped off (run.T): its own timetable runs from here */
  t0: number;
}

/** 0 on the coach, 1 walking, 2 arrived, 3 off the coach but not in the world yet (waiting for a moment nobody is looking) */
type Seat = 0 | 1 | 2 | 3;

interface Run {
  h: Happening;
  /** seconds since h.start on this client: follows the game clock forwards, never runs backwards */
  T: number;
  coach: Coach | null;
  /** the coach has been and gone (or was never seen) */
  coachDone: boolean;
  seat: Seat[];
  walkers: (Walker | null)[];
  lastOff: number;
  honked: boolean;
  /**
   * The clock stepped (a time skip, a long pause, a resync of the shared online clock): until this moment (run.T)
   * the coach and the walkers may be moved to where the timetable now has them, if nobody can see either place.
   * Otherwise they are never moved: a coach held up in traffic is simply late.
   */
  resyncUntil: number;
}

export class TourBus {
  private runs = new Map<string, Run>();
  private prop: PropVehicle;
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private sph = new THREE.Sphere();
  private cam = new THREE.Vector3();
  private lastCam = new THREE.Vector3(1e9, 0, 1e9);
  private cutUntil = 0;
  private wasIndoors = false;
  private indoors = false;
  private mine = new Set<Actor>();
  // ---- the drive (built on first use)
  private built = false;
  private path!: Path;
  private stop = 0;
  private laneW: number[] = [];
  /** speed profile + time-to-go tables on a DS grid: in[k] at stop - k*DS, out[k] at stop + k*DS */
  private vIn: number[] = [];
  private tIn: number[] = [];
  private vOut: number[] = [];
  private tOut: number[] = [];
  private dests: Dest[] = [];
  /** body box [half width, front, rear] */
  private box: [number, number, number] = [1.28, 6.5, 6.1];
  /** frame counters for tests */
  readonly stats = { released: 0, arrived: 0, placed: 0, snaps: 0, hits: 0, honks: 0 };

  constructor(private o: TourBusOptions) {
    this.prop = { active: false, type: 2, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, v: 0, r: 2.5, color: COACH, honkT: 0, fixed: true, box: this.box };
    o.npcs.traffic.props.push(this.prop);
  }

  // ------------------------------------------------------------------ the drive
  private build(): void {
    if (this.built) return;
    this.built = true;
    const B = this.o.P.bus;
    this.path = B.path;
    this.stop = clamp(B.stop, AXLE_R + 1, B.path.total - AXLE_F - 1);
    this.laneW = B.wid;
    try {
      const f = this.o.npcs.traffic.kindFootprint("bus", "#ffffff");
      this.box[0] = f[0];
      this.box[1] = f[1];
      this.box[2] = f[2];
    } catch {
      /* keep the defaults */
    }
    const path = this.path;
    // speed limit at s: 50 km/h on the way in / out, 36 km/h in the village, slower where the road bends
    const limit = (s: number): number => {
      const far = Math.abs(s - this.stop) > 420;
      path.at(Math.max(0, s - 3), o4);
      const a0 = Math.atan2(o4[2], o4[3]);
      path.at(Math.min(path.total, s + 3), o4);
      const k = Math.abs(angDiff(a0, Math.atan2(o4[2], o4[3]))) / 6;
      return clamp(Math.sqrt(1.3 / Math.max(k, 1e-4)), 3, far ? 14 : 10);
    };
    const nIn = Math.floor((this.stop - AXLE_R) / DS),
      nOut = Math.floor((path.total - AXLE_F - this.stop) / DS);
    const ACC = 0.9,
      DEC = 1.5;
    // way in: stop - k*DS. Brake towards the stop (k = 0), accelerate from wherever it is slower
    this.vIn = [0];
    for (let k = 1; k <= nIn; k++) this.vIn.push(Math.min(limit(this.stop - k * DS), Math.sqrt(this.vIn[k - 1] ** 2 + 2 * DEC * DS)));
    for (let k = nIn - 1; k >= 0; k--) this.vIn[k] = Math.min(this.vIn[k], Math.sqrt(this.vIn[k + 1] ** 2 + 2 * ACC * DS));
    this.tIn = [0];
    for (let k = 1; k <= nIn; k++) this.tIn.push(this.tIn[k - 1] + DS / Math.max(0.6, (this.vIn[k] + this.vIn[k - 1]) / 2));
    // way out: stop + k*DS, from standing, to a standstill at the end of the road
    this.vOut = [0];
    for (let k = 1; k <= nOut; k++) this.vOut.push(Math.min(limit(this.stop + k * DS), Math.sqrt(this.vOut[k - 1] ** 2 + 2 * ACC * DS)));
    this.vOut[nOut] = 0;
    for (let k = nOut - 1; k >= 0; k--) this.vOut[k] = Math.min(this.vOut[k], Math.sqrt(this.vOut[k + 1] ** 2 + 2 * DEC * DS));
    this.tOut = [0];
    for (let k = 1; k <= nOut; k++) this.tOut.push(this.tOut[k - 1] + DS / Math.max(0.6, (this.vOut[k] + this.vOut[k - 1]) / 2));
    this.buildDests();
  }

  /** Walks from the coach door to the nearest hotels and a couple of places in the centre. */
  private buildDests(): void {
    const w = this.o.world,
      f = w.features;
    const c: Coach = { s: this.stop, v: 0, phase: "stand", standT: 0, door: 0, hold: 0, blockedT: 0, blocker: "", x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    this.pose(c);
    this.path.at(this.stop, o4);
    const from: Pt = [o4[0], o4[1]],
      fwd: Pt = [o4[2], o4[3]];
    const cands = f.venues
      .map((v) => ({ v, d: Math.hypot(v.door[0] - from[0], v.door[1] - from[1]) }))
      .filter((q) => q.d < 330 && q.d > 25)
      .sort((a, b) => a.d - b.d);
    const hotels = cands.filter((q) => q.v.kind === "hotel").slice(0, 5);
    const others = cands.filter((q) => q.v.kind === "cafe" || q.v.kind === "restaurant" || q.v.kind === "rental" || q.v.kind === "shop").slice(0, 8);
    const front = (v: { x: number; z: number; door: Pt }): Pt => {
      const ox = v.door[0] - v.x,
        oz = v.door[1] - v.z,
        l = Math.hypot(ox, oz) || 1;
      return [v.door[0] + (ox / l) * 1.6, v.door[1] + (oz / l) * 1.6];
    };
    const all = [...hotels, ...others];
    const routes = walkRoutes(
      f.roads,
      from,
      fwd,
      all.map((q) => ({ front: front(q.v), door: q.v.door })),
      380,
    );
    const made = all
      .map((q, i) => ({ q, r: routes[i] }))
      .filter((m) => m.r && m.r.pts.length >= 2)
      .sort((a, b) => a.r!.length - b.r!.length);
    const pick = (hotel: boolean, n: number) => made.filter((m) => (m.q.v.kind === "hotel") === hotel).slice(0, n);
    for (const m of [...pick(true, 3), ...pick(false, 2)]) this.dests.push({ name: m.q.v.name, path: new Path(m.r!.pts), enter: true });
    if (!this.dests.length) {
      // no door within reach (another world): they set off along the kerb and wander off
      const rx = -fwd[1],
        rz = fwd[0];
      const a: Pt = [from[0] + rx * 3.3, from[1] + rz * 3.3];
      this.dests.push({ name: "", path: new Path([a, [a[0] + fwd[0] * 140, a[1] + fwd[1] * 140]]), enter: false });
    }
  }

  /** lane offset (m right of the centreline) at path distance s: its own lane, a little towards the middle so walkers on the edge have room */
  private lane(s: number): number {
    const cum = this.path.cum;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const w = this.laneW[i] ?? 7.5;
    return clamp(w / 4 - 0.4, 1.4, 2.1);
  }

  /** World pose of the coach at c.s: both axles on the lane line, so it swings through bends like a long vehicle. */
  private pose(c: Coach): void {
    const path = this.path,
      w = this.o.world;
    const sf = clamp(c.s + AXLE_F, 0.1, path.total),
      sr = clamp(c.s - AXLE_R, 0, path.total - 0.1);
    path.at(sf, o4);
    const lf = this.lane(sf);
    const fx = o4[0] - o4[3] * lf,
      fz = o4[1] + o4[2] * lf;
    path.at(sr, o4);
    const lr = this.lane(sr);
    const rx = o4[0] - o4[3] * lr,
      rz = o4[1] + o4[2] * lr;
    let dx = fx - rx,
      dz = fz - rz;
    const L = Math.hypot(dx, dz);
    if (L < 0.5) {
      dx = o4[2];
      dz = o4[3];
    } else {
      dx /= L;
      dz /= L;
    }
    const k = AXLE_R / (AXLE_F + AXLE_R);
    c.x = rx + (fx - rx) * k;
    c.z = rz + (fz - rz) * k;
    c.yaw = yawOf(dx, dz);
    const hf = w.heightAt(c.x + dx * AXLE_F, c.z + dz * AXLE_F),
      hr = w.heightAt(c.x - dx * AXLE_R, c.z - dz * AXLE_R);
    c.y = hr + (hf - hr) * k;
    c.pitch = Math.atan2(hf - hr, AXLE_F + AXLE_R);
  }

  /** speed the profile allows at s */
  private profile(c: Coach): number {
    const tab = c.phase === "out" ? this.vOut : this.vIn;
    const u = Math.abs(c.s - this.stop) / DS;
    const k = Math.min(tab.length - 1, Math.floor(u));
    const k1 = Math.min(tab.length - 1, k + 1);
    return tab[k] + (tab[k1] - tab[k]) * (u - k);
  }

  /** Where the timetable has the coach T seconds after the start: path distance + phase, or null (not there yet / gone). */
  private timetable(T: number): { s: number; phase: Coach["phase"]; v: number } | null {
    if (T < 0) return null;
    const inv = (t: number[], v: number[], want: number): [number, number] | null => {
      if (want > t[t.length - 1]) return null;
      let lo = 0,
        hi = t.length - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (t[m] <= want) lo = m;
        else hi = m;
      }
      const u = (want - t[lo]) / Math.max(1e-6, t[hi] - t[lo]);
      return [(lo + u) * DS, v[lo] + (v[hi] - v[lo]) * u];
    };
    if (T < BUS_ARRIVE_T) {
      const r = inv(this.tIn, this.vIn, BUS_ARRIVE_T - T);
      // the road in is shorter than the timetable allows: it waits at the far end
      return r ? { s: this.stop - r[0], phase: "in", v: r[1] } : { s: this.stop - (this.tIn.length - 1) * DS, phase: "in", v: 0 };
    }
    if (T < BUS_DEPART_T) return { s: this.stop, phase: "stand", v: 0 };
    const r = inv(this.tOut, this.vOut, T - BUS_DEPART_T);
    return r ? { s: this.stop + r[0], phase: "out", v: r[1] } : null;
  }

  // ------------------------------------------------------------------ visibility
  private unseen(x: number, y: number, z: number, far: number, r: number): boolean {
    if (this.indoors) return true; // inside a venue: the street is not drawn
    const c = this.cam;
    if ((x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2 > (far + r) ** 2) return true;
    this.sph.center.set(x, y + 1.5, z);
    this.sph.radius = r;
    return !this.frustum.intersectsSphere(this.sph);
  }

  // ------------------------------------------------------------------ per frame
  /**
   * Call once per frame from EventSystem.update (before npcs.update). dt = 0 while paused. `list` = the happenings
   * around now (Rules.around); the bus ones run from their start until everyone has arrived.
   */
  update(dt: number, now: number, s: SimState, camera: THREE.Camera, list: readonly Happening[]): void {
    this.build();
    dt = Math.min(dt, 0.1);
    camera.updateMatrixWorld();
    this.cam.setFromMatrixPosition(camera.matrixWorld);
    this.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.indoors = !!s.interior;
    // a camera cut (first frame, teleport, respawn, stepping out of a venue): for a moment things may be placed in view
    if (Math.hypot(this.cam.x - this.lastCam.x, this.cam.z - this.lastCam.z) > 60 || (this.wasIndoors && !this.indoors))
      this.cutUntil = performance.now() + 600;
    this.lastCam.copy(this.cam);
    this.wasIndoors = this.indoors;
    const cut = performance.now() < this.cutUntil;

    for (const h of list) {
      if (h.kind !== "bus" || this.runs.has(h.id)) continue;
      const T = now - h.start;
      if (T >= 0 && T < TAIL_T)
        this.runs.set(h.id, {
          h,
          T,
          coach: null,
          coachDone: false,
          seat: new Array<Seat>(N).fill(0),
          walkers: new Array<Walker | null>(N).fill(null),
          lastOff: -1e9,
          honked: false,
          resyncUntil: -1,
        });
    }
    this.prop.active = false;
    this.mine.clear();
    for (const [id, run] of this.runs) {
      const T = now - run.h.start;
      // follow the clock forwards; if it steps back (online resync, debug) keep our own time
      if (T - run.T > 3 + dt) run.resyncUntil = T + 20;
      run.T = T >= run.T ? T : run.T + dt;
      this.stepCoach(run, dt, s, cut);
      this.stepWalkers(run, dt, s, cut);
      // over: forget it once the clock has left its window (a finished run stays listed until then, so it can't start again)
      if (!run.coach && !run.walkers.some(Boolean) && (T < -5 || T >= TAIL_T)) this.runs.delete(id);
    }
    if (this.prop.active) this.shove();
    if (this.prop.honkT > 0) this.prop.honkT = Math.max(0, this.prop.honkT - dt);
  }

  // ------------------------------------------------------------------ the coach
  private stepCoach(run: Run, dt: number, s: SimState, cut: boolean): void {
    const tt = this.timetable(run.T);
    let c = run.coach;
    if (!c) {
      if (run.coachDone) return;
      if (!tt) {
        if (run.T >= BUS_DEPART_T) {
          // it came and went without anyone seeing it: whoever was on it is in the village somewhere
          run.coachDone = true;
          for (let i = 0; i < N; i++) if (run.seat[i] === 0) run.seat[i] = 3;
        }
        return;
      }
      // put it on the road where the timetable has it, but never in plain view: if that spot is on screen, further
      // back down the road in (it then runs late, and its passengers with it)
      const n: Coach = {
        s: tt.s,
        v: tt.v,
        phase: tt.phase,
        standT: tt.phase === "stand" ? run.T - BUS_ARRIVE_T : 0,
        door: tt.phase === "stand" && run.T - BUS_ARRIVE_T > DOORS_T ? 1 : 0,
        hold: 0,
        blockedT: 0,
        blocker: "",
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: 0,
      };
      const p = s.player;
      const hidden = (): boolean => {
        this.pose(n);
        if (!s.interior && Math.hypot(p.x - n.x, p.z - n.z) < 9) return false; // never on top of the player
        return cut || this.unseen(n.x, n.y, n.z, 600, 9);
      };
      let ok = hidden();
      for (let back = 60; !ok && tt.phase !== "out" && tt.s - back > AXLE_R + 1; back += 60) {
        n.s = tt.s - back;
        n.phase = "in";
        n.standT = 0;
        n.door = 0;
        n.v = this.profile(n);
        ok = !cut && hidden();
      }
      if (!ok) return;
      c = run.coach = n;
      this.stats.placed++;
      // everyone the timetable has off the coach already is out there (placed as they come out of sight)
      if (c.phase !== "in") for (let i = 0; i < N; i++) if (run.seat[i] === 0 && (c.phase === "out" || run.T > this.offTime(i) + 1)) run.seat[i] = 3;
      if (c.phase !== "in") run.honked = true;
    }
    const prop = this.prop;
    // run someone over (src/drive/impacts.ts zeroes the speed of whatever hit the player): stop, hazards on
    if (prop.v === 0 && c.v > 1.2 && dt > 0 && this.propOf === run) {
      c.v = 0;
      c.hold = 4;
      this.stats.hits++;
      this.o.say("The coach driver looks at you over his glasses. For a long time.", c.x, c.y + 3.4, c.z);
    }
    this.propOf = run;
    if (dt > 0) {
      if (c.phase === "stand") {
        c.v = 0;
        c.standT += dt;
        c.door = clamp(c.door + (c.standT > DOORS_T - 1 ? dt : -dt), 0, 1);
        const allOff = run.seat.every((q) => q !== 0);
        if (allOff && run.T >= BUS_DEPART_T - 1 && run.T - run.lastOff > LEAVE_T - 1) {
          // doors closed, mirror, signal, away
          c.door = Math.max(0, c.door - dt * 2);
          if (c.door <= 0) c.phase = "out";
        }
      } else {
        const free = this.freeAhead(c, s);
        let want = Math.max(this.profile(c), 0.25);
        // behind the timetable (held up, a slow frame, it could only be put on the road late): make a little time up
        if (c.phase === "in" ? !tt || tt.phase !== "in" || tt.s - c.s > 6 : !tt || tt.s - c.s > 6) want *= 1.12;
        want = Math.min(want, Math.max(0, (free - 2.2) * 0.9));
        if (c.hold > 0) {
          c.hold -= dt;
          want = 0;
        }
        const stopped = c.v < 0.3 && want < 0.3;
        if (stopped && c.hold <= 0) {
          c.blockedT += dt;
          if (c.blockedT > 3 && prop.honkT <= 0) {
            prop.honkT = 12;
            this.stats.honks++;
            if (c.blocker === "p") this.o.say(c.blockedT > 9 ? "TÖÖT! (He points at his timetable.)" : "*honk*", c.x, c.y + 3.4, c.z);
          }
          // nobody moves: edge forward at walking pace, people and cars get nudged aside (vehicles sort themselves out)
          if (c.blockedT > 14 && c.blocker === "p") want = 0.9;
        } else if (c.v > 1) c.blockedT = 0;
        const acc = want < c.v ? (free < 14 ? 6 : 2.2) : 1;
        prop.braking = want < c.v - 0.3 || stopped;
        c.v = clamp(c.v + clamp(want - c.v, -acc * dt, acc * dt), 0, 16);
        c.s += c.v * dt;
        if (c.phase === "in" && c.s >= this.stop - 0.03) {
          c.s = this.stop;
          c.v = 0;
          c.phase = "stand";
          c.standT = 0;
        }
        const end = this.stop + (this.vOut.length - 1) * DS;
        if (c.phase === "out" && c.s >= end) {
          c.s = end;
          c.v = 0;
        }
      }
      // the clock stepped, it is far off the timetable and nobody can see either place: jump to it
      if (run.T < run.resyncUntil && (c.phase !== "stand" || run.seat.every((q) => q !== 0))) {
        const far = !tt || tt.phase !== c.phase || Math.abs(tt.s - c.s) > 60;
        // (not from right behind our back either: we would turn round to an empty road)
        if (far && this.unseen(c.x, c.y, c.z, 600, 9) && (this.indoors || Math.hypot(c.x - this.cam.x, c.z - this.cam.z) > 80)) {
          if (!tt) {
            run.coach = null;
            run.coachDone = true;
            for (let i = 0; i < N; i++) if (run.seat[i] === 0) run.seat[i] = 3;
            return;
          }
          const n: Coach = { ...c, s: tt.s, v: tt.v, phase: tt.phase, standT: Math.max(0, run.T - BUS_ARRIVE_T), door: 0, hold: 0, blockedT: 0 };
          this.pose(n);
          if (this.unseen(n.x, n.y, n.z, 600, 9) && (s.interior || Math.hypot(s.player.x - n.x, s.player.z - n.z) > 30)) {
            Object.assign(c, n);
            this.stats.snaps++;
            if (tt.phase !== "in") for (let i = 0; i < N; i++) if (run.seat[i] === 0 && (tt.phase === "out" || run.T > this.offTime(i) + 1)) run.seat[i] = 3;
          }
        }
      }
    }
    this.pose(c);
    // gone: at the end of the road, or well on its way and out of sight
    if (
      c.phase === "out" &&
      (c.s > this.stop + 220 || c.s >= this.stop + (this.vOut.length - 1) * DS - 1) &&
      this.unseen(c.x, c.y, c.z, 600, 9) &&
      Math.hypot(c.x - this.cam.x, c.z - this.cam.z) > 150
    ) {
      run.coach = null;
      run.coachDone = true;
      return;
    }
    prop.active = true;
    prop.x = c.x;
    prop.y = c.y;
    prop.z = c.z;
    prop.yaw = c.yaw;
    prop.pitch = c.pitch;
    prop.v = c.v;
    prop.hazard = c.hold > 0 || (c.phase !== "stand" && c.blockedT > 9);
    if (c.phase === "stand") prop.braking = true;
    // arriving: a short blast of the horn
    if (c.phase === "stand" && !run.honked) {
      run.honked = true;
      prop.honkT = 12;
    }
    // doors: the open doorway + folded leaves (the model's door is a closed pane)
    if (c.door > 0.5) this.o.props.bus.add(c.x, c.y, c.z, c.yaw, 1, 1, 1, c.pitch);
  }
  private propOf: Run | null = null;

  /** when passenger i steps off (seconds after the start) */
  private offTime(i: number): number {
    return BUS_ARRIVE_T + DOORS_T + i * GAP_T;
  }

  /** Free road (m) ahead of the coach's nose in its lane: people, the player(s), vehicles. Sets c.blocker. */
  private freeAhead(c: Coach, s: SimState): number {
    const fx = -Math.sin(c.yaw),
      fz = -Math.cos(c.yaw);
    const hw = this.box[0],
      nose = this.box[1];
    let free = 60;
    let who: Coach["blocker"] = "";
    const check = (x: number, z: number, r: number, margin: number, kind: "p" | "v") => {
      const dx = x - c.x,
        dz = z - c.z;
      const along = dx * fx + dz * fz - nose;
      if (along < -1.2 || along > 45) return;
      // the corridor follows the heading: only trust it as far as the road is straight
      if (Math.abs(dx * -fz + dz * fx) > hw + r + margin + Math.max(0, along - 18) * 0.05) return;
      if (along - r < free) {
        free = along - r;
        who = kind;
        c.bx = x;
        c.bz = z;
      }
    };
    const p = s.player;
    if (!s.interior && p.mode !== "inside" && p.mode !== "lift") check(p.x, p.z, p.mode === "drive" ? 1.2 : 0.45, p.mode === "drive" ? 0.3 : 0.1, "p");
    for (const r of this.o.net?.remotes.map.values() ?? [])
      if (r.cur && !r.cur.interior) check(r.cur.x, r.cur.z, r.cur.mode === "drive" ? 1.2 : 0.45, 0.1, "p");
    for (const b of this.o.npcs.bodies) {
      if (Math.abs(b.x - c.x) > 60 || Math.abs(b.z - c.z) > 60) continue;
      if (b.r > 1.2 || b.role === "driver") {
        // traffic: the one ahead of us in our lane; oncoming traffic has its own
        const bv = (b as { v?: number }).v ?? 0;
        if (bv > 0.3 && Math.abs(angDiff(c.yaw, b.yaw)) > 2.2) continue;
        check(b.x, b.z, (HALF_LEN[(b as { type?: number }).type ?? 0] ?? 2.3) + 0.3, 0.2, "v");
      } else check(b.x, b.z, 0.3, -0.25, "p"); // people walking along the edge of the road are not in the way (see shove)
    }
    // parked / drivable cars (the one the player is in was checked above: that one it will nudge)
    for (const q of this.o.npcs.traffic.solids) check(q.x, q.z, 1.2, 0.2, "v");
    c.blocker = who;
    c.free = free;
    return free;
  }

  /** NPCs on foot don't stand inside the coach: sideways out of its body (its own passengers come out through the door). */
  private shove(): void {
    const q = this.prop;
    const fx = -Math.sin(q.yaw),
      fz = -Math.cos(q.yaw),
      rx = Math.cos(q.yaw),
      rz = -Math.sin(q.yaw);
    const off = (this.box[1] - this.box[2]) / 2,
      hl = (this.box[1] + this.box[2]) / 2;
    for (const b of this.o.npcs.bodies) {
      if (b.r > 1.2 || b.role === "driver" || b.fight || this.mine.has(b as Actor)) continue;
      const dx = b.x - q.x,
        dz = b.z - q.z;
      if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue;
      const lf = dx * fx + dz * fz - off,
        lr = dx * rx + dz * rz;
      const hw = this.box[0] + Math.min(0.4, b.r);
      if (Math.abs(lf) >= hl + 0.3 || Math.abs(lr) >= hw) continue;
      const k = (hw - Math.abs(lr)) * Math.sign(lr || 1);
      b.x += rx * k;
      b.z += rz * k;
    }
  }

  // ------------------------------------------------------------------ the passengers
  private destOf(i: number): Dest {
    return this.dests[DEST_OF[i % DEST_OF.length] % this.dests.length];
  }
  private speedOf(run: Run, i: number): number {
    return 1.1 + 0.3 * hash01(i * 7 + 3, seedT(run.h) | 0, 91); // same for everyone online
  }

  private stepWalkers(run: Run, dt: number, s: SimState, cut: boolean): void {
    const w = this.o.world,
      A = this.o.actors,
      c = run.coach;
    const fxB = c ? -Math.sin(c.yaw) : 0,
      fzB = c ? -Math.cos(c.yaw) : 0,
      rxB = c ? Math.cos(c.yaw) : 0,
      rzB = c ? -Math.sin(c.yaw) : 0;
    // ---- next one off: the coach stands with its door open, one at a time
    if (c && c.phase === "stand" && c.door >= 1 && dt > 0) {
      const i = run.seat.indexOf(0);
      if (i >= 0 && run.T >= this.offTime(i) && run.T - run.lastOff >= GAP_T) {
        const hw = this.box[0];
        // from just inside the door down to the road beside it
        const x = c.x + fxB * DOOR_Z + rxB * (hw - 0.5),
          z = c.z + fzB * DOOR_Z + rzB * (hw - 0.5);
        const wk = this.walker(run, i, x, z, yawOf(rxB, rzB), 0);
        wk.phase = 0;
        wk.tx = c.x + fxB * DOOR_Z + rxB * (hw + 0.85);
        wk.tz = c.z + fzB * DOOR_Z + rzB * (hw + 0.85);
        wk.t0 = run.T;
        run.lastOff = run.T;
        this.stats.released++;
      }
    }
    // ---- off the coach but not in the world yet (we joined late, or were away): where the timetable has them,
    // once that spot is out of sight
    for (let i = 0; i < N; i++) {
      if (run.seat[i] !== 3) continue;
      const d = this.destOf(i);
      const prog = (run.T - this.offTime(i) - 1.5) * this.speedOf(run, i) * 0.97;
      if (prog >= d.path.total - 1) {
        run.seat[i] = 2; // inside long ago
        continue;
      }
      d.path.at(Math.max(0, prog), p4);
      const lat = this.latOf(i);
      const x = p4[0] - p4[3] * lat,
        z = p4[1] + p4[2] * lat;
      if (!cut && !this.unseen(x, w.heightAt(x, z), z, 380, 3)) continue;
      if (!s.interior && Math.hypot(s.player.x - x, s.player.z - z) < 2) continue;
      const wk = this.walker(run, i, x, z, yawOf(p4[2], p4[3]), Math.max(0, prog));
      wk.sp = wk.v;
      this.stats.placed++;
    }
    // ---- walk
    for (let i = 0; i < N; i++) {
      const wk = run.walkers[i];
      if (!wk) continue;
      const a = A.get(wk.key, "street", "tourist");
      this.mine.add(a);
      if (a.fight) {
        // in a scuffle (src/npc/fight.ts moves it): carry on from wherever that ends; the suitcase stays where it was dropped
        wk.x = a.x;
        wk.z = a.z;
        wk.yaw = a.yaw;
        wk.sp = 0;
        this.o.props.cases.add(wk.cx, w.heightAt(wk.cx, wk.cz), wk.cz, wk.cyaw);
        this.o.props.tint(this.o.props.cases, CASE[i % CASE.length]);
        continue;
      }
      // the actor may have been pushed out of a wall / shoved since last frame: that is where it is
      if (wk.phase === 1 && Math.hypot(a.x - wk.x, a.z - wk.z) < 3) {
        wk.x = a.x;
        wk.z = a.z;
      }
      if (dt > 0) {
        if (wk.phase === 0) {
          // down the steps: straight out of the door
          const dx = wk.tx - wk.x,
            dz = wk.tz - wk.z,
            d = Math.hypot(dx, dz);
          wk.sp = 0.8;
          const m = Math.min(d, wk.sp * dt);
          if (d > 1e-3) {
            wk.x += (dx / d) * m;
            wk.z += (dz / d) * m;
            wk.yaw = yawOf(dx, dz);
          }
          if (d < 0.08) wk.phase = 1;
        } else if (this.walk(run, wk, dt, s)) {
          // through the door (or, with no door to go to, off on their own)
          run.walkers[i] = null;
          run.seat[i] = 2;
          this.stats.arrived++;
          if (wk.dest.enter) A.remove(wk.key);
          continue;
        }
        // the clock stepped and it is far off its timetable, out of sight both here and there: jump
        if (wk.phase === 1 && run.T < run.resyncUntil) {
          const prog = (run.T - wk.t0 - 1.5) * wk.v * 0.97;
          if (
            Math.abs(prog - wk.prog) > 12 &&
            this.unseen(wk.x, a.y, wk.z, 380, 3) &&
            (this.indoors || Math.hypot(wk.x - this.cam.x, wk.z - this.cam.z) > 30)
          ) {
            if (prog >= wk.dest.path.total - 1) {
              run.walkers[i] = null;
              run.seat[i] = 2;
              A.remove(wk.key);
              continue;
            }
            wk.dest.path.at(Math.max(0, prog), p4);
            const x = p4[0] - p4[3] * wk.lat,
              z = p4[1] + p4[2] * wk.lat;
            if (this.unseen(x, w.heightAt(x, z), z, 380, 3)) {
              wk.x = x;
              wk.z = z;
              wk.prog = wk.best = Math.max(0, prog);
              wk.yaw = yawOf(p4[2], p4[3]);
              this.stats.snaps++;
            }
          }
        }
      }
      const y = w.heightAt(wk.x, wk.z);
      A.set(a, wk.x, y, wk.z, wk.yaw, wk.sp > 0.15 ? "walk" : "idle", wk.sp);
      // suitcase towed behind on the right: it follows, it doesn't snap round when they turn
      const fx = -Math.sin(wk.yaw),
        fz = -Math.cos(wk.yaw),
        rx = Math.cos(wk.yaw),
        rz = -Math.sin(wk.yaw);
      const tx = wk.x - fx * 0.55 + rx * 0.3,
        tz = wk.z - fz * 0.55 + rz * 0.3;
      const k = dt > 0 ? 1 - Math.exp(-dt * 9) : 0;
      if (Math.hypot(tx - wk.cx, tz - wk.cz) > 2.5) {
        wk.cx = tx;
        wk.cz = tz;
      } else {
        wk.cx += (tx - wk.cx) * k;
        wk.cz += (tz - wk.cz) * k;
      }
      wk.cyaw = wk.yaw;
      this.o.props.cases.add(wk.cx, w.heightAt(wk.cx, wk.cz), wk.cz, wk.yaw, 1, 1, 1, wk.sp > 0.15 ? -0.5 : 0);
      this.o.props.tint(this.o.props.cases, CASE[i % CASE.length]);
      if (i % 4 === 0 && wk.phase === 1) this.o.chant(wk.key, LINES, wk.x, y + 2.2, wk.z, 6);
    }
  }

  private latOf(i: number): number {
    return (hash01(i, 17, 5) - 0.5) * 0.7;
  }

  private walker(run: Run, i: number, x: number, z: number, yaw: number, prog: number): Walker {
    const key = `${run.h.id}:t${i}`;
    const wk: Walker = {
      i,
      key,
      dest: this.destOf(i),
      v: this.speedOf(run, i),
      lat: this.latOf(i),
      phase: 1,
      prog,
      x,
      z,
      yaw,
      tx: x,
      tz: z,
      cx: x,
      cz: z,
      cyaw: yaw,
      best: prog,
      stall: 0,
      sp: 0,
      t0: Math.min(run.T, this.offTime(i)),
    };
    run.walkers[i] = wk;
    run.seat[i] = 1;
    const a = this.o.actors.get(key, "street", "tourist");
    a.fight = null;
    this.o.actors.set(a, x, this.o.world.heightAt(x, z), z, yaw, "idle", 0);
    // fresh on its feet: no walk-cycle carry-over from wherever this actor stood last
    a.lx = x;
    a.lz = z;
    a.gsp = 0;
    return wk;
  }

  /** One step along the route. Returns true on arrival. */
  private walk(run: Run, wk: Walker, dt: number, s: SimState): boolean {
    const path = wk.dest.path;
    // how far along: the route point nearest us, searched forwards from last time
    for (let n = 0; n < 12 && wk.prog < path.total; n++) {
      path.at(wk.prog, p4);
      const d0 = (p4[0] - wk.x) ** 2 + (p4[1] - wk.z) ** 2;
      path.at(wk.prog + 0.3, p4);
      if ((p4[0] - wk.x) ** 2 + (p4[1] - wk.z) ** 2 >= d0) break;
      wk.prog += 0.3;
    }
    path.at(path.total, p4);
    const de = Math.hypot(p4[0] - wk.x, p4[1] - wk.z);
    if (wk.prog >= path.total - 0.7 || (wk.prog > path.total - 4 && de < 0.9)) return true;
    // stuck against something for a while: aim further along
    if (wk.prog > wk.best + 0.05) {
      wk.best = wk.prog;
      wk.stall = 0;
    } else if ((wk.stall += dt) > 5) {
      wk.prog = Math.min(path.total, wk.prog + 1.5);
      wk.best = wk.prog;
      wk.stall = 2.5;
    }
    // the carrot: a little ahead on the line, at our own offset (none on the last steps to the door)
    const ahead = Math.min(path.total, wk.prog + 1.8);
    path.at(ahead, p4);
    const lat = wk.lat * clamp((path.total - ahead) / 6, 0, 1);
    let tx = p4[0] - p4[3] * lat,
      tz = p4[1] + p4[2] * lat;
    let sp = wk.v;
    const fx = -Math.sin(wk.yaw),
      fz = -Math.cos(wk.yaw);
    // someone right in front (another passenger, the player): step round them, don't walk through them
    const dodge = (ox: number, oz: number, slow: number) => {
      const dx = ox - wk.x,
        dz = oz - wk.z,
        d = Math.hypot(dx, dz);
      if (d > 1.3 || d < 1e-3) return;
      const along = (dx * fx + dz * fz) / d;
      if (along < 0.25) return;
      const side = dx * -fz + dz * fx; // > 0: they are on our right
      const k = (1.3 - d) / 1.3;
      tx += -fz * (side > 0 ? -1 : 1) * 1.2 * k;
      tz += fx * (side > 0 ? -1 : 1) * 1.2 * k;
      if (d < 0.75) sp = Math.min(sp, slow);
    };
    for (const o of run.walkers) if (o && o !== wk) dodge(o.x, o.z, Math.max(0.5, o.sp * 0.9));
    const p = s.player;
    if (!s.interior && (p.mode === "walk" || p.mode === "ski" || p.mode === "crashed")) dodge(p.x, p.z, 0.4);
    const want = yawOf(tx - wk.x, tz - wk.z);
    const da = angDiff(wk.yaw, want);
    wk.yaw += clamp(da, -3.6 * dt, 3.6 * dt);
    if (Math.abs(da) > 1.1) sp *= 0.45; // turning round: nearly on the spot
    wk.sp += clamp(sp - wk.sp, -3 * dt, 1.6 * dt);
    wk.x += -Math.sin(wk.yaw) * wk.sp * dt;
    wk.z += -Math.cos(wk.yaw) * wk.sp * dt;
    return false;
  }

  // ------------------------------------------------------------------ tests / debug
  /** State for tests (window.__levi.events.tour.debug()). */
  debug(): unknown {
    const out: unknown[] = [];
    for (const run of this.runs.values()) {
      const c = run.coach;
      out.push({
        id: run.h.id,
        T: run.T,
        coachDone: run.coachDone,
        seat: run.seat.join(""),
        coach: c
          ? {
              s: c.s,
              v: c.v,
              phase: c.phase,
              door: c.door,
              x: c.x,
              y: c.y,
              z: c.z,
              yaw: c.yaw,
              pitch: c.pitch,
              hold: c.hold,
              blockedT: c.blockedT,
              blocker: c.blocker,
              free: c.free,
              bx: c.bx,
              bz: c.bz,
              want: this.profile(c),
            }
          : null,
        walkers: run.walkers.filter(Boolean).map((q) => ({
          i: q!.i,
          x: q!.x,
          z: q!.z,
          yaw: q!.yaw,
          v: q!.v,
          sp: q!.sp,
          prog: q!.prog,
          phase: q!.phase,
          total: q!.dest.path.total,
          dest: q!.dest.name,
        })),
      });
    }
    return {
      runs: out,
      stop: this.stop,
      total: this.path?.total,
      box: this.box,
      tIn: this.tIn[this.tIn.length - 1],
      tOut: this.tOut[this.tOut.length - 1],
      dests: this.dests.map((d) => ({ name: d.name, len: d.path.total, pts: d.path.pts })),
      stats: this.stats,
      depart: BUS_DEPART_T,
    };
  }
  /** the drive's pose at path distance s (tests) */
  poseAt(s: number): { x: number; y: number; z: number; yaw: number } {
    this.build();
    const c: Coach = { s, v: 0, phase: "in", standT: 0, door: 0, hold: 0, blockedT: 0, blocker: "", x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    this.pose(c);
    return { x: c.x, y: c.y, z: c.z, yaw: c.yaw };
  }
}
