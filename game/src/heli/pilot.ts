/**
 * Flying the helicopter yourself: a pure, arcade-leaning flight model the glue (fly.feature.ts) steps every tick.
 * It knows the ground and what is solid only through the probes it is given, so a unit test can fly it.
 * It does not draw, charge or talk to the network.
 */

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
  /** rotor speed 0..1 */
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
  /** true when the body at x, z with its skids at y would be inside something solid */
  blocked(x: number, y: number, z: number): boolean;
  /** metres from the centre of the world to its edge */
  edge: number;
}

export type StepResult = "flying" | "landed" | "touchdown" | "crash" | "bump";

export function newFlight(x: number, y: number, z: number, yaw: number): Flight {
  return { x, y, z, yaw, vx: 0, vy: 0, vz: 0, yawRate: 0, pitch: 0, roll: 0, rpm: 0, landed: true };
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const ease = (k: number, dt: number): number => 1 - Math.exp(-k * dt);

/** forward speed along the heading (negative when backing), metres per second */
export const forwardSpeed = (f: Flight): number => -Math.sin(f.yaw) * f.vx - Math.cos(f.yaw) * f.vz;

/**
 * One fixed step. `engine` false winds the rotors down (the pilot has switched off). Returns what happened:
 * "touchdown" the step the skids met the ground gently, "crash" too hard, "bump" it hit something solid in the air.
 */
export function stepFlight(f: Flight, stick: Stick, p: Probes, dt: number, engine = true): StepResult {
  f.rpm = engine ? Math.min(1, f.rpm + dt / SPOOL_S) : Math.max(0, f.rpm - dt / SPOOL_DOWN_S);
  const power = f.rpm >= LIFT_RPM ? 1 : 0;
  const fwd = clamp(stick.fwd, -1, 1) * power;
  const turn = clamp(stick.turn, -1, 1) * power;
  let lift = clamp(stick.lift, -1, 1) * power;
  const ground0 = p.heightAt(f.x, f.z);
  if (f.y - ground0 >= CEILING) lift = Math.min(lift, 0);

  if (f.landed) {
    // skids on the snow: it sits until the pilot climbs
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
  if (p.blocked(f.x, ny, f.z)) {
    f.x = ox;
    f.z = oz;
    f.vx = f.vz = 0;
    // sinking onto a roof or the treetops stops it there, rather than settling it inside them
    if (!p.blocked(ox, ny, oz)) f.y = Math.max(ny, p.heightAt(ox, oz));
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
