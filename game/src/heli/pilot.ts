import { clamp } from "../math.ts";

/** seconds for the rotors to reach flying speed from a standstill, and to stop again */
export const SPOOL_S = 5;
export const SPOOL_DOWN_S = 7;
/** rotor speed (0..1) the helicopter needs before it lifts off */
export const LIFT_RPM = 0.95;
/** metres per second: top speed forward (about 200 km/h) and backwards, climbing and sinking */
export const MAX_FWD = 55;
export const MAX_BACK = 8;
export const CLIMB = 7;
export const SINK = 6;
/** radians per second at full stick */
export const TURN = 0.9;
/** metres above the ground it will not climb past */
export const CEILING = 500;
/** metres per second at touch-down beyond which the landing is a crash: down, and along the ground */
export const CRASH_DOWN = 6;
export const CRASH_ALONG = 12;
/** radians: the most the body pitches and rolls */
export const MAX_TILT = 0.35;

/** how quickly speeds follow the stick, per second */
const ACCEL_K = 0.55;
const VERT_K = 1.6;
const TURN_K = 3;
const TILT_K = 2.5;
/** how quickly skids on snow stop a landed helicopter sliding, per second */
const SKID_K = 4;

export interface Flight {
  x: number;
  /** the skids' height */
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  yawRate: number;
  /** nose down is negative */
  pitch: number;
  /** right side down is positive */
  roll: number;
  rpm: number;
  landed: boolean;
}

/** what the pilot asks for, each -1..1: forward, turn right, climb */
export interface Stick {
  fwd: number;
  turn: number;
  lift: number;
}

export interface Probes {
  heightAt(x: number, z: number): number;
  blocked(x: number, y: number, z: number): boolean;
  /** moves a circle at height y out of house walls, trees and pylons */
  offWalls?(at: { x: number; z: number }, y: number, r: number): boolean;
  edge: number;
}

export type StepResult = "flying" | "landed" | "touchdown" | "crash" | "bump";

export function newFlight(x: number, y: number, z: number, yaw: number): Flight {
  return { x, y, z, yaw, vx: 0, vy: 0, vz: 0, yawRate: 0, pitch: 0, roll: 0, rpm: 0, landed: true };
}

const ease = (k: number, dt: number): number => 1 - Math.exp(-k * dt);

/** forward speed along the heading (negative when backing), metres per second */
export const forwardSpeed = (f: Flight): number => -Math.sin(f.yaw) * f.vx - Math.cos(f.yaw) * f.vz;

export const ROTOR_R = 5.2;
const RIM = 1.3;
const RIM_GAP = 0.6;
/** Circles round the rotor's rim, and one for the tail rotor: metres right of the mast, behind it, up, and radius. */
const SPINNING: readonly (readonly [number, number, number, number])[] = [
  ...Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2,
      r = i % 2 ? RIM_GAP : RIM;
    return [Math.cos(a) * (ROTOR_R - r), Math.sin(a) * (ROTOR_R - r), 3.3, r] as const;
  }),
  [0, 6.2, 1.9, 0.9],
];
const WALL_SLIDE = 3;
const SQUEEZE_M = 0.05;
const clearAt = { x: 0, z: 0 };

let x0 = 0,
  x1 = 0,
  z0 = 0,
  z1 = 0;

/** Finds how far the houses on each side push the rotors, and answers by how much the gap between them is too narrow. */
function pushRotors(f: Flight, y: number, p: Probes): number {
  x0 = x1 = z0 = z1 = 0;
  if (!p.offWalls) return 0;
  const s = Math.sin(f.yaw),
    c = Math.cos(f.yaw);
  for (const [right, back, up, r] of SPINNING) {
    const x = f.x + c * right + s * back,
      z = f.z - s * right + c * back;
    clearAt.x = x;
    clearAt.z = z;
    if (!p.offWalls(clearAt, y + up, r)) continue;
    x0 = Math.min(x0, clearAt.x - x);
    x1 = Math.max(x1, clearAt.x - x);
    z0 = Math.min(z0, clearAt.z - z);
    z1 = Math.max(z1, clearAt.z - z);
  }
  return Math.max(Math.min(-x0, x1), Math.min(-z0, z1));
}

/** Pushed from both sides it goes to the middle, where the full push would swing it to and fro. */
const netPush = (low: number, high: number): number => (low + high) * (low < 0 && high > 0 ? 0.5 : 1);

/** Eases the helicopter sideways until its rotors are clear of the houses beside it, and stops it before a gap too narrow for them. */
function rotorsOffWalls(f: Flight, ox: number, oz: number, y: number, p: Probes, dt: number): void {
  const squeeze = pushRotors(f, y, p);
  if (squeeze > SQUEEZE_M) {
    const nx = f.x,
      nz = f.z;
    f.x = ox;
    f.z = oz;
    if (pushRotors(f, y, p) < squeeze) {
      f.vx = f.vz = 0;
      return;
    }
    f.x = nx;
    f.z = nz;
    pushRotors(f, y, p);
  }
  const dx = netPush(x0, x1),
    dz = netPush(z0, z1),
    far = Math.hypot(dx, dz);
  if (far < 1e-4) return;
  const k = Math.min(1, ((Math.hypot(f.vx, f.vz) + WALL_SLIDE) * dt) / far);
  f.x += dx * k;
  f.z += dz * k;
  const into = (f.vx * dx + f.vz * dz) / far;
  if (into >= 0) return;
  f.vx -= (dx / far) * into;
  f.vz -= (dz / far) * into;
}

export function stepFlight(f: Flight, stick: Stick, p: Probes, dt: number, engine = true): StepResult {
  f.rpm = engine ? Math.min(1, f.rpm + dt / SPOOL_S) : Math.max(0, f.rpm - dt / SPOOL_DOWN_S);
  const power = f.rpm >= LIFT_RPM ? 1 : 0;
  const fwd = clamp(stick.fwd, -1, 1) * power;
  const turn = clamp(stick.turn, -1, 1) * power;
  let lift = clamp(stick.lift, -1, 1) * power;
  const ground0 = p.heightAt(f.x, f.z);
  if (f.y - ground0 >= CEILING) lift = Math.min(lift, 0);

  if (f.landed) {
    const k = ease(SKID_K, dt);
    f.vx -= f.vx * k;
    f.vz -= f.vz * k;
    f.vy = 0;
    f.yawRate = 0;
    f.y = ground0;
    tilt(f, 0, 0, dt);
    if (lift <= 0.05) return "landed";
    f.landed = false;
  }

  // the game's yaw turns left as it grows, so a right stick lowers it
  f.yawRate += (-turn * TURN - f.yawRate) * ease(TURN_K, dt);
  f.yaw += f.yawRate * dt;
  const want = fwd >= 0 ? fwd * MAX_FWD : fwd * MAX_BACK;
  const hx = -Math.sin(f.yaw);
  const hz = -Math.cos(f.yaw);
  const ka = ease(ACCEL_K, dt);
  f.vx += (hx * want - f.vx) * ka;
  f.vz += (hz * want - f.vz) * ka;
  const wantV = lift >= 0 ? lift * CLIMB : lift * SINK;
  // with no power the rotors still slow the fall, but not enough for a soft landing
  f.vy += ((power ? wantV : -(CRASH_DOWN + 2)) - f.vy) * ease(VERT_K, dt);

  const along = forwardSpeed(f);
  tilt(
    f,
    -clamp(fwd * 0.2 + (along / MAX_FWD) * 0.12, -MAX_TILT, MAX_TILT),
    clamp(-f.yawRate * Math.min(1, Math.abs(along) / 15) * 0.4, -MAX_TILT, MAX_TILT),
    dt,
  );

  const ox = f.x;
  const oz = f.z;
  f.x = clamp(f.x + f.vx * dt, -p.edge, p.edge);
  f.z = clamp(f.z + f.vz * dt, -p.edge, p.edge);
  if (Math.abs(f.x) === p.edge) f.vx = 0;
  if (Math.abs(f.z) === p.edge) f.vz = 0;
  let ny = f.y + f.vy * dt;
  const top = p.heightAt(f.x, f.z) + CEILING;
  if (ny > top) {
    ny = Math.max(f.y, top);
    f.vy = Math.min(f.vy, 0);
  }
  rotorsOffWalls(f, ox, oz, ny, p, dt);
  if (p.blocked(f.x, ny, f.z)) {
    const nx = f.x;
    const nz = f.z;
    f.x = ox;
    f.z = oz;
    if (nx !== ox && !p.blocked(nx, ny, oz)) {
      f.x = nx;
      f.vz = 0;
    } else if (nz !== oz && !p.blocked(ox, ny, nz)) {
      f.z = nz;
      f.vx = 0;
    } else f.vx = f.vz = 0;
    // sinking onto a roof or the treetops stops it there, rather than settling it inside them
    if (!p.blocked(f.x, ny, f.z)) f.y = Math.max(ny, p.heightAt(f.x, f.z));
    // a climb always goes up, so one set down inside something can still leave it
    else if (f.vy > 0) f.y = ny;
    else f.vy = 0;
    return "bump";
  }
  const g = p.heightAt(f.x, f.z);
  if (ny > g) {
    f.y = ny;
    return "flying";
  }
  const down = -f.vy;
  const flat = Math.hypot(f.vx, f.vz);
  f.y = g;
  f.vy = 0;
  f.landed = true;
  return down > CRASH_DOWN || flat > CRASH_ALONG ? "crash" : "touchdown";
}

function tilt(f: Flight, pitch: number, roll: number, dt: number): void {
  const k = ease(TILT_K, dt);
  f.pitch += (pitch - f.pitch) * k;
  f.roll += (roll - f.roll) * k;
}
