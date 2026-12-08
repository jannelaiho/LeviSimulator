/**
 * Falling over (player mode "crashed", and brawl knockdowns on foot): the body keeps its momentum and
 * slides / tumbles down the slope with snow friction, settles, lies there for a moment, then gets up.
 * How long all that takes depends on how hard the fall was. Plain TS, deterministic (rand(s) only).
 *
 * The renderer (src/npc/ragdoll.ts via src/player/avatar.ts) turns PlayerState.fall + the velocity into
 * the tumble / lie / get-up animation; p.yaw is kept on the "lying frame" (the way the body will face
 * once it is up), so remote players can pose the fall from the wire state alone.
 */
import { clamp, rand } from "./state";
import { CK, type ClimbShape, onStairs, STAIR_ID, surfaceAt } from "./climbShape";
import { skisAway } from "./skiStash";
import type { SimState, SimWorld, Vec3 } from "./types";
import { bankAt, bankSupport } from "./snowBank"; // (banks)

const G = 9.81;
/** a step down the stairs a sliding body follows in one tick (m), as the climb's step */
const STAIR_STEP = 0.45;
const STAIRS: ClimbShape[] = [];
const N: Vec3 = { x: 0, y: 1, z: 0 };
const POS: Vec3 = { x: 0, y: 0, z: 0 };
const MINOR_LIE_S = 0.25;
const MAJOR_LIE_S = 1.1;
const MINOR_GET_UP_S = 0.75;
const MAJOR_GET_UP_S = 0.65;

function wearingSkis(s: SimState): boolean {
  return s.stats.hasSkis && (s.player.fallWearingSkis ?? !skisAway(s));
}

export interface FallState {
  /** seconds since the fall started */
  t: number;
  /** 0..1 how bad it was */
  sev: number;
  /** 0 sliding / tumbling, 1 lying still, 2 getting up */
  phase: 0 | 1 | 2;
  /** seconds in the current phase */
  pt: number;
  /** seconds to lie still once stopped, seconds the get-up takes */
  lie: number;
  up: number;
  /** ends up on the back (else face down) */
  back: boolean;
  /** slides feet first (else head first) */
  feet: boolean;
  /** fast enough to tumble */
  roll: boolean;
  /** heading of the slide (yaw convention) */
  h: number;
  /** crashT as last written (someone raising it = a new impact) */
  ct: number;
}

/** Yaw of the lying frame: the direction the body faces once it gets up. */
export function lieYaw(h: number, back: boolean, feet: boolean): number {
  return h + (feet === back ? 0 : Math.PI);
}

/** Seconds of a brawl knockdown spent getting up (the end of BrawlState.downT). */
export function downGetUp(total: number): number {
  return Math.min(1.5, Math.max(0.7, total * 0.45));
}

/** Recovery time scales with impact severity, so a toe-catch does not turn into a long animation. */
export function fallRecovery(severity: number, drunk: number, skis: boolean): { lie: number; up: number } {
  const sev = clamp(severity, 0, 1);
  const intox = clamp(drunk, 0, 1);
  return {
    lie: MINOR_LIE_S + MAJOR_LIE_S * sev + 0.55 * intox,
    up: MINOR_GET_UP_S + MAJOR_GET_UP_S * sev + 0.35 * intox + (skis ? 0.15 : 0),
  };
}

/**
 * One tick of a body sliding on the snow (no skis): slope gravity, snow friction (packed piste slides,
 * deep snow stops you), digging in after a moment, buildings. Mutates the player; returns the speed.
 * t = seconds since the fall started.
 */
export function slideBody(s: SimState, w: SimWorld, dt: number, t: number, tumbling: boolean): number {
  const p = s.player;
  w.normalAt(p.x, p.z, N);
  const piste = !!w.pisteAt(p.x, p.z);
  const road = !piste && w.isOnRoad(p.x, p.z);
  // clothes on snow: groomed / icy piste slides, roads are rough, off-piste powder swallows you
  let mu = piste ? 0.28 : road ? 0.5 : 0.5;
  let sink = piste ? 0.04 : road ? 0.15 : 0.75; // ploughing through deep snow, per (m/s)
  sink += 2.5 * bankAt(w, p.x, p.z); // (banks) head first into a snowbank: it stops you
  if (s.ice?.lakeId) {
    mu = 0.09;
    sink = 0.02;
  } // (fight2) lake ice: a body slides a long way
  mu += 0.38 * clamp((t - 1.2) / 2, 0, 1); // hands and boots dig in
  if (tumbling) mu += 0.15;
  const ny = Math.max(0.2, N.y);
  let vx = p.vx + G * ny * N.x * dt;
  let vz = p.vz + G * ny * N.z * dt;
  let v = Math.hypot(vx, vz);
  if (v > 1e-5) {
    const nv = Math.max(0, v - (mu * G * ny + sink * v + 0.012 * v * v) * dt);
    const k = Math.min(nv, 25) / v;
    vx *= k;
    vz *= k;
    v = Math.min(nv, 25);
  }
  if (!Number.isFinite(vx + vz)) vx = vz = v = 0;
  const bx = p.x,
    bz = p.z;
  const stairsY = onStairs(p) ? p.y : Number.NEGATIVE_INFINITY;
  p.x += vx * dt;
  p.z += vz * dt;
  POS.x = p.x;
  POS.y = p.y;
  POS.z = p.z;
  if (w.collide(POS, 0.4, onStairs(p) ? p.y : undefined)) {
    p.x = POS.x;
    p.z = POS.z;
    // slid into a wall: lose the speed going into it (a little bounce)
    const nx = p.x - (bx + vx * dt),
      nz = p.z - (bz + vz * dt);
    const nl = Math.hypot(nx, nz);
    if (nl > 1e-6) {
      const into = -(vx * nx + vz * nz) / nl;
      if (into > 0) {
        vx += (nx / nl) * into * 1.2;
        vz += (nz / nl) * into * 1.2;
        vx *= 0.5;
        vz *= 0.5;
      }
    }
    v = Math.hypot(vx, vz);
  }
  p.vx = vx;
  p.vz = vz;
  p.vy = 0;
  p.y = w.heightAt(p.x, p.z) + bankSupport(bankAt(w, p.x, p.z)); // (banks) lying in a snowbank, not under it
  // down on a roof stair: the treads or the landing are the floor, a step lower at most as you slide down the flight
  if (stairsY > p.y) p.y = Math.max(p.y, stairFloor(w, p.x, p.z, stairsY + STAIR_STEP));
  p.grounded = true;
  return v;
}

/** the stair treads, landings and walkways under (x, z) no higher than maxY: the highest of them, or -Infinity */
function stairFloor(w: SimWorld, x: number, z: number, maxY: number): number {
  const n = w.climbShapes ? w.climbShapes(x, z, 0.5, STAIRS) : 0;
  let y = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i++) {
    const sh = STAIRS[i];
    if (sh.id !== STAIR_ID || sh.ck !== CK.stair) continue;
    const t = surfaceAt(sh, x, z, 0.12);
    if (t <= maxY && t > y) y = t;
  }
  return y;
}

function startFall(s: SimState): FallState {
  const p = s.player;
  const st = s.stats;
  const drunk = st.intox / 100;
  const v = Math.hypot(p.vx, p.vz);
  // callers raise crashT above the 3.5 s default for harder hits (cars, bailing out of vehicles)
  const extra = clamp((p.crashT - 3.5) / 3, 0, 0.6);
  const sev = clamp((v - 1.5) / 14 + extra + Math.max(0, -p.vy) / 30, 0, 1);
  let back: boolean, feet: boolean;
  if (v < 3.5) {
    // slow: plant into the snow (pitch forward onto the face, or sit back), barely any slide
    back = rand(s) < 0.45;
    feet = back;
    p.vx *= 0.4;
    p.vz *= 0.4;
  } else {
    back = rand(s) < 0.55;
    feet = rand(s) < 0.65;
  }
  const h = v > 0.3 ? Math.atan2(-p.vx, -p.vz) : p.yaw + (back ? Math.PI : 0);
  const recovery = fallRecovery(sev, drunk, wearingSkis(s));
  return {
    t: 0,
    sev,
    phase: 0,
    pt: 0,
    lie: recovery.lie,
    up: recovery.up,
    back,
    feet,
    roll: v > 7.5,
    h,
    ct: p.crashT,
  };
}

/** Player mode "crashed". */
export function stepFall(s: SimState, w: SimWorld, dt: number): void {
  const p = s.player;
  const hasSkisOn = wearingSkis(s);
  let f = p.fall;
  if (!f || p.crashT > f.ct + 0.05) f = p.fall = startFall(s); // new fall, or hit again mid-fall
  f.t += dt;
  f.pt += dt;
  if (f.phase > 0 && Math.hypot(p.vx, p.vz) > 1) {
    // shoved / hit again while down: back to sliding
    f.phase = 0;
    f.pt = 0;
  }
  if (f.phase === 0) {
    const v = slideBody(s, w, dt, f.t, f.roll && Math.hypot(p.vx, p.vz) > 4.5);
    if (v > 0.5) f.h = Math.atan2(-p.vx, -p.vz);
    if ((v < 0.15 && f.t > 0.45) || f.t > 10) {
      f.phase = 1;
      f.pt = 0;
      p.vx = p.vz = 0;
    }
  } else {
    p.vx = p.vz = p.vy = 0;
    p.y = w.heightAt(p.x, p.z) + bankSupport(bankAt(w, p.x, p.z)); // (banks)
    p.grounded = true;
    if (f.phase === 1 && f.pt >= f.lie) {
      f.phase = 2;
      f.pt = 0;
      if (hasSkisOn) {
        // on skis you get up with the skis across the slope (or you'd just slide off again)
        w.normalAt(p.x, p.z, N);
        if (Math.hypot(N.x, N.z) > 0.05) {
          const down = Math.atan2(-N.x, -N.z);
          const cur = lieYaw(f.h, f.back, f.feet);
          const a = down + Math.PI / 2,
            b = down - Math.PI / 2;
          const da = Math.abs(Math.atan2(Math.sin(a - cur), Math.cos(a - cur)));
          const db = Math.abs(Math.atan2(Math.sin(b - cur), Math.cos(b - cur)));
          f.h = (da < db ? a : b) - (f.feet === f.back ? 0 : Math.PI);
        }
      }
    }
  }
  p.yaw = lieYaw(f.h, f.back, f.feet);
  p.crashT = f.phase === 0 ? f.lie + f.up + 0.5 : f.phase === 1 ? Math.max(0, f.lie - f.pt) + f.up : Math.max(0, f.up - f.pt);
  f.ct = p.crashT;
  p.speed = Math.hypot(p.vx, p.vz);
  if (f.phase === 2 && f.pt >= f.up) {
    p.mode = hasSkisOn ? "ski" : "walk";
    p.vx = p.vy = p.vz = 0;
    p.steer = 0;
    p.crashT = 0;
    p.fall = null;
    delete p.fallWearingSkis;
  }
}
