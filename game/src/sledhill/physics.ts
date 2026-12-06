/**
 * (sled) Sled physics, shared by the player (through the stepSki hook, src/sledhill/simHook.ts), the NPC sledders,
 * empty sleds sliding on by themselves and the remote predictor. Render-free: plain numbers, the world through a
 * small structural interface (SimWorld and World both fit).
 *
 * Toboggan (kind 0): a plastic pulkka. Speed from the gradient, little friction on packed snow, more in powder and a
 * lot in the soft run-out. It has a heading: the hull grips sideways only weakly (it slides when you turn), steers a
 * little when you lean and drag a hand (that hand also brakes), heels dug in brake (weakly). A big sideways slide at
 * speed, or a landing / a hit at an angle, spills you.
 * Snow tube (kind 1): no grip, no steering; it goes where the hill goes, spins, and bounces off banks, fences and other
 * tubes. Only big hits or hard landings throw you out.
 */
import { Vector3 } from "three";
import { bumpAt, onLanes, runoutAt, sOf, uOf, BANK_S, RUNOUT_U0, RUNOUT_U1 } from "./site";
import { SLED_R } from "./proto";

export type SledKind = 0 | 1;
export const TOBOGGAN: SledKind = 0;
export const TUBE: SledKind = 1;
export { SLED_R };

export interface V3 {
  x: number;
  y: number;
  z: number;
}
export interface SledWorld {
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: V3): V3;
  collide(pos: V3, r: number): boolean;
  pisteAt(x: number, z: number): unknown;
  isOnRoad(x: number, z: number): boolean;
}

export interface Sled {
  kind: SledKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** where the hull points (sim yaw: forward = (-sin, -cos)); tubes: the travel direction (camera / wire) */
  heading: number;
  /** tubes: visual spin angle (rad, unbounded) and rate (rad/s) */
  spin: number;
  spinRate: number;
  grounded: boolean;
  /** seconds in the air */
  air: number;
}

export interface SledCtl {
  /** -1..1, + = lean / drag right */
  lean: number;
  /** 0..1 heels in */
  brake: number;
  /** 0..1 scooting with the hands (only does anything when slow) */
  push: number;
  /** lying back flat: less drag, less steering */
  flat: boolean;
  /** riders' weight relative to one adult (kid 0.45, two adults 2) */
  load: number;
}

/** What happened this step. spill > 0 = the rider comes off (m/s, how hard); hit = worst impact speed into something solid. */
export interface SledEvents {
  spill: number;
  spillWhy: "" | "slide" | "landing" | "hit" | "bank";
  hit: number;
  hitNx: number;
  hitNz: number;
  took: boolean;
  landed: number;
}

const G = 9.81;
// Vector3s: the render World's normalAt / collide write through .set() (plain math, no rendering)
const N = new Vector3(0, 1, 0);
const P = new Vector3();
export const angDiff = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function newSled(kind: SledKind, x: number, y: number, z: number, heading: number): Sled {
  return { kind, x, y, z, vx: 0, vy: 0, vz: 0, heading, spin: heading, spinRate: 0, grounded: true, air: 0 };
}

/** Ground under a sled: terrain + the kicker. */
export const groundAt = (w: SledWorld, x: number, z: number): number => w.heightAt(x, z) + bumpAt(x, z);

/**
 * Sliding friction coefficient here: groomed sled lanes and pistes are fast, the soft run-out and the bank brake hard,
 * roads are gravel, powder off-piste is slow (and you sink).
 */
export function surfaceMu(w: SledWorld, x: number, z: number, kind: SledKind): number {
  const s = sOf(x, z),
    u = uOf(x, z);
  if (onLanes(s, u)) return kind === TUBE ? 0.05 : 0.06;
  const ro = runoutAt(s, u);
  if (ro > 0) return (kind === TUBE ? 0.05 : 0.06) + ro * (s > BANK_S - 1 && u > RUNOUT_U0 && u < RUNOUT_U1 ? 0.9 : 0.24);
  if (w.pisteAt(x, z)) return kind === TUBE ? 0.06 : 0.07; // (freeze) groomed piste first: a summer track under it (OSM road) made it gravel (stuck at 0 m/s)
  if (w.isOnRoad(x, z)) return 0.45;
  return kind === TUBE ? 0.17 : 0.2; // powder: the hull ploughs
}

/** One fixed step. */
export function stepSled(b: Sled, c: SledCtl, w: SledWorld, dt: number, ev: SledEvents, rand: () => number = Math.random): void {
  ev.spill = 0;
  ev.spillWhy = "";
  ev.hit = 0;
  ev.hitNx = ev.hitNz = 0;
  ev.took = false;
  ev.landed = 0;
  const tube = b.kind === TUBE;
  let v = Math.hypot(b.vx, b.vz);
  if (b.grounded) {
    w.normalAt(b.x, b.z, N);
    // gravity along the slope (horizontal part, as the ski code)
    b.vx += G * N.x * N.y * dt;
    b.vz += G * N.z * N.y * dt;
    v = Math.hypot(b.vx, b.vz);
    if (!tube) {
      // ---- toboggan: heading, weak sideways grip, steering by leaning / dragging a hand
      const fx = -Math.sin(b.heading),
        fz = -Math.cos(b.heading);
      const rx = Math.cos(b.heading),
        rz = -Math.sin(b.heading);
      let along = b.vx * fx + b.vz * fz;
      let lat = b.vx * rx + b.vz * rz;
      // the moulded runners bite a little: part of the sideways speed is scraped off, a bit redirected along the hull
      const cut = Math.min(Math.abs(lat), (0.5 * G * N.y + 1.1 * Math.abs(lat)) * dt);
      lat -= Math.sign(lat) * cut;
      along += Math.sign(along || 1) * cut * 0.45;
      b.vx = fx * along + rx * lat;
      b.vz = fz * along + rz * lat;
      // steering: works best at moderate speed, worse lying flat; at a standstill you can shuffle round a bit
      const auth = (c.flat ? 0.45 : 1) * (v < 0.6 ? 0.6 : Math.min(1, 0.35 + v / 6) * (v > 12 ? 12 / v : 1));
      b.heading -= c.lean * 0.6 * auth * dt;
      // the tail swings round behind the motion (weathervane): a sled ends up pointing where it goes
      if (v > 0.8) {
        const velYaw = Math.atan2(-b.vx, -b.vz);
        const d = angDiff(b.heading, velYaw);
        if (Math.abs(d) < Math.PI * 0.75) b.heading += d * Math.min(1, dt * (0.5 + v * 0.07));
        else b.heading += angDiff(b.heading, velYaw + Math.PI) * Math.min(1, dt * 0.3); // going backwards: it stays backwards
      }
      // sliding sideways fast catches the edge: over you go
      const slip = Math.abs(lat);
      if (slip > 4.6 && v > 5 && rand() < dt * (slip - 4.2) * 2.2) {
        ev.spill = slip;
        ev.spillWhy = "slide";
      }
    } else {
      // ---- tube: no grip at all; spin decays slowly, bumps and speed wobble it a little
      b.spinRate *= Math.exp(-0.28 * dt);
      b.spinRate += (rand() - 0.5) * Math.min(1, v / 8) * 1.4 * dt;
      b.spinRate += c.lean * 0.6 * dt; // leaning / paddling only turns it round
      if (v > 0.8) b.heading += angDiff(b.heading, Math.atan2(-b.vx, -b.vz)) * Math.min(1, dt * 3);
    }
    // ---- friction + air drag on the speed
    v = Math.hypot(b.vx, b.vz);
    if (v > 1e-4) {
      let mu = surfaceMu(w, b.x, b.z, b.kind);
      if (!tube) mu += c.brake * 0.11 + Math.abs(c.lean) * 0.025;
      else mu += c.brake * 0.06;
      const drag = (tube ? 0.0062 : c.flat ? 0.0036 : 0.0052) / Math.max(0.45, Math.min(2, c.load)) ** 0.33;
      let nv = v - (mu * G * N.y + drag * v * v) * dt;
      // too slow to keep going: it stops, unless the slope is steep enough to beat the friction
      if (nv < 0.04 && G * N.y * Math.sqrt(Math.max(0, 1 - N.y * N.y)) <= mu * G * N.y * 1.05) nv = 0;
      else if (nv < 0) nv = 0;
      b.vx *= nv / v;
      b.vz *= nv / v;
      v = nv;
    }
    // ---- scooting with the hands when slow (a few metres to the edge of the hill)
    if (c.push > 0 && v < 2.2) {
      const fx = tube ? -Math.sin(b.heading) : -Math.sin(b.heading),
        fz = -Math.cos(b.heading);
      b.vx += fx * 1.6 * c.push * dt;
      b.vz += fz * 1.6 * c.push * dt;
      v = Math.hypot(b.vx, b.vz);
    }
  } else {
    b.vy -= G * dt;
    b.air += dt;
    b.vx *= 1 - 0.002 * v * dt;
    b.vz *= 1 - 0.002 * v * dt;
  }
  b.spin += b.spinRate * dt;

  // ---- move, follow the ground or fly off a lip
  const ox = b.x,
    oz = b.z;
  const h0 = groundAt(w, ox, oz);
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  const h1 = groundAt(w, b.x, b.z);
  if (b.grounded) {
    const vyG = (h1 - h0) / dt;
    // the ground falls away faster than gravity can follow (over a lip / the kicker): airborne
    if (v > 4.5 && (b.vy - vyG) / dt > G * 1.05 && b.vy > vyG + 0.6) {
      b.grounded = false;
      b.air = 0;
      b.y = h0 + b.vy * dt;
    } else {
      b.vy = vyG;
      b.y = h1;
    }
  } else {
    b.y += b.vy * dt;
    if (b.y <= h1) {
      // landing: the speed into the slope decides how bad it is
      w.normalAt(b.x, b.z, N);
      const vn = b.vx * N.x + b.vy * N.y + b.vz * N.z;
      ev.landed = -vn;
      b.y = h1;
      b.grounded = true;
      b.vy = (h1 - h0) / dt;
      b.air = 0;
      if (!tube) {
        const velYaw = Math.atan2(-b.vx, -b.vz);
        const off = Math.abs(Math.sin(angDiff(b.heading, velYaw)));
        // flat landings are survivable; crooked or hard ones are not
        const bad = -vn * (0.55 + off * 1.6);
        if (bad > 2.3 && rand() < Math.min(0.95, (bad - 2.3) * 0.45)) {
          ev.spill = Math.max(2.5, -vn + v * 0.2);
          ev.spillWhy = "landing";
        }
      } else if (-vn > 5.5 && rand() < (-vn - 5.5) * 0.3) {
        ev.spill = -vn;
        ev.spillWhy = "landing";
      } else if (-vn > 2) b.spinRate += (rand() - 0.5) * 3;
    }
  }

  // ---- walls: fences, straw bales, huts, trees registered as solids
  P.x = b.x;
  P.y = b.y;
  P.z = b.z;
  const r = SLED_R[b.kind];
  if (w.collide(P, r)) {
    let nx = P.x - b.x,
      nz = P.z - b.z;
    const nl = Math.hypot(nx, nz);
    b.x = P.x;
    b.z = P.z;
    if (nl > 1e-6) {
      nx /= nl;
      nz /= nl;
      const vin = -(b.vx * nx + b.vz * nz);
      if (vin > 0) {
        ev.hit = vin;
        ev.hitNx = nx;
        ev.hitNz = nz;
        const sp = Math.hypot(b.vx, b.vz) || 1;
        const headOn = vin / sp;
        if (tube) {
          // rubber: bounces back, the glancing part sets it spinning
          const tx = -nz,
            tz = nx;
          const vt = b.vx * tx + b.vz * tz;
          const e = vin > 0.8 ? 1.45 : 1; // resting against it: no jitter
          b.vx += nx * vin * e;
          b.vz += nz * vin * e;
          const keep = 1 - Math.min(0.12, vin * 0.04);
          b.vx *= keep;
          b.vz *= keep;
          if (vin > 0.8) b.spinRate += vt * 0.9 + (rand() - 0.5) * vin;
          if (vin > 7.5 && rand() < (vin - 7.5) * 0.35) {
            ev.spill = vin;
            ev.spillWhy = "hit";
          }
        } else {
          b.vx += nx * vin;
          b.vz += nz * vin;
          const keep = 1 - Math.min(0.5, vin * 0.06);
          b.vx *= keep;
          b.vz *= keep;
          // the nose hit and the hull swings round; head-on at speed throws you over the front
          b.heading += (rand() - 0.5) * Math.min(1.2, vin * 0.25);
          if (vin > 5 && headOn > 0.6) {
            ev.spill = vin;
            ev.spillWhy = "hit";
          } else if (vin > 6.5) {
            ev.spill = vin * 0.8;
            ev.spillWhy = "hit";
          }
        }
      }
    }
  }
  // the soft snow bank behind the bales swallows whatever gets past them
  const s = sOf(b.x, b.z),
    u = uOf(b.x, b.z);
  if (s > BANK_S - 0.5 && s < BANK_S + 6 && u > RUNOUT_U0 - 1 && u < RUNOUT_U1 + 1) {
    const sp = Math.hypot(b.vx, b.vz);
    if (sp > 5 && !ev.spill && rand() < dt * 6) {
      ev.spill = sp;
      ev.spillWhy = "bank";
    }
  }
  if (!Number.isFinite(b.x + b.z + b.vx + b.vz + b.y + b.vy + b.heading + b.spin)) {
    b.x = ox;
    b.z = oz;
    b.y = h0;
    b.vx = b.vz = b.vy = 0;
    b.heading = Number.isFinite(b.heading) ? b.heading : 0;
    b.spin = Number.isFinite(b.spin) ? b.spin : 0;
    b.spinRate = 0;
    b.grounded = true;
  }
}

/**
 * Two sleds touching (circle radii from their kinds): an elastic-ish push apart by mass. Returns the closing speed
 * (m/s, 0 = not touching / moving apart). Tubes are bouncy (and pick up spin), toboggans clunk.
 */
export function bounceSleds(a: Sled, ma: number, b: Sled, mb: number): number {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  const min = SLED_R[a.kind] + SLED_R[b.kind];
  const d2 = dx * dx + dz * dz;
  if (d2 >= min * min || d2 < 1e-8) return 0;
  const d = Math.sqrt(d2);
  const nx = dx / d,
    nz = dz / d;
  // separate
  const over = min - d;
  const ka = mb / (ma + mb),
    kb = ma / (ma + mb);
  a.x -= nx * over * ka;
  a.z -= nz * over * ka;
  b.x += nx * over * kb;
  b.z += nz * over * kb;
  const vrel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (vrel <= 0) return 0;
  const e = a.kind === TUBE && b.kind === TUBE ? 0.75 : a.kind === TUBE || b.kind === TUBE ? 0.45 : 0.2;
  const j = ((1 + e) * vrel) / (1 / ma + 1 / mb);
  a.vx -= (j / ma) * nx;
  a.vz -= (j / ma) * nz;
  b.vx += (j / mb) * nx;
  b.vz += (j / mb) * nz;
  // glancing contact spins tubes
  const tx = -nz,
    tz = nx;
  const vt = (a.vx - b.vx) * tx + (a.vz - b.vz) * tz;
  if (a.kind === TUBE) a.spinRate += vt * 0.7;
  if (b.kind === TUBE) b.spinRate -= vt * 0.7;
  return vrel;
}

export const newEvents = (): SledEvents => ({ spill: 0, spillWhy: "", hit: 0, hitNx: 0, hitNz: 0, took: false, landed: 0 });
export const newCtl = (): SledCtl => ({ lean: 0, brake: 0, push: 0, flat: false, load: 1 });
