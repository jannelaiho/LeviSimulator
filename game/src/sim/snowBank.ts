/**
 * Ploughed roadside snowbanks and wall drifts as physical ground (data: SimWorld.snowBankAt, built from
 * the bank meshes in src/world/snowBanks.ts). Plain TS, deterministic (rand(s) only).
 *
 *  - On foot: plough snow is packed but not solid, so boots sink in part of the way (bankSink) and you stand on
 *    the rest (bankSupport). Wading is slow in proportion to how deep you sink; a low bank you just step up
 *    onto; a face that rises more than a step (~0.5 m) within half a metre (banks over ~1 m) has to be climbed
 *    (slow, PlayerState.climb render hint) or jumped. Running into a bank can trip you face-first into it.
 *  - Skis / butt: ride up and over (skis spread the load), lose speed climbing, get kicked into the air off
 *    the crest at speed; a big face at speed is a face plant.
 *  - Vehicles: carCrash.ts groundFollow rides on vehicleBankRide; vehicle.ts drags with vehicleBankDrag.
 *
 * The renderer uses the same functions (remote players, NPCs) so everyone stands at the same height.
 */
import type { SimInput, SimState, SimWorld } from "./types";
import { clamp, rand } from "./state";

export function bankAt(w: SimWorld, x: number, z: number): number {
  return w.snowBankAt ? w.snowBankAt(x, z) : 0;
}

export function bankSink(h: number): number {
  return h <= 0.01 ? 0 : Math.min(h * 0.62, 0.1 + 0.26 * h);
}

export function bankSupport(h: number): number {
  return h <= 0.01 ? 0 : h - bankSink(h);
}

export function skiBankSupport(h: number): number {
  return h <= 0.01 ? 0 : h * 0.86;
}

export function wadeMul(sink: number): number {
  return 1 / (1 + 2.4 * sink);
}

const STEP = 0.72;
const LOOK = 0.5;
const CLIMB_RATE = 0.5;
const STEP_RATE = 2.2;

export function bankWalk(s: SimState, inp: SimInput, w: SimWorld, dt: number, ox: number, oz: number, prevB: number): number {
  const p = s.player;
  if (!w.snowBankAt) {
    p.wade = 0;
    p.climb = 0;
    return 0;
  }
  let h = w.snowBankAt(p.x, p.z);
  const mx = p.x - ox,
    mz = p.z - oz;
  const md = Math.hypot(mx, mz);
  if (p.climb) p.climb = Math.max(0, p.climb - dt * 2.5);
  let ahead = 0;
  if (md > 1e-4 && (h > 0.01 || prevB > 0.01 || w.snowBankAt(p.x + (mx / md) * LOOK, p.z + (mz / md) * LOOK) > 0.01)) {
    const ux = mx / md,
      uz = mz / md;
    // how high the foot must lift to post-hole into the bank ahead (its surface above the feet)
    ahead = w.snowBankAt(p.x + ux * LOOK, p.z + uz * LOOK) - prevB;
    const sp = md / dt;
    if (p.grounded && inp.run && sp > 5.2 && prevB < 0.12 && ahead > 0.55 && !p.trip && (p.bankHit ?? 0) <= 0) {
      p.bankHit = 1.5;
      if (rand(s) < clamp((sp - 5.2) * 0.12 + (ahead - 0.55) * 0.65, 0, 0.62)) return -1;
    }
    if (p.grounded && ahead > STEP) {
      const dS = Math.max(ahead, 0.01);
      const vmax = (CLIMB_RATE * LOOK) / dS;
      if (sp > vmax) {
        const k = vmax / sp;
        p.x = ox + mx * k;
        p.z = oz + mz * k;
        p.vx *= 0.85;
        p.vz *= 0.85;
        h = w.snowBankAt(p.x, p.z);
      }
      p.climb = 1;
      s.stats.energy = clamp(s.stats.energy - dt * 0.4, 0, 100);
    }
  }
  if (!p.grounded && md > 1e-4) {
    const rel = p.y - w.heightAt(p.x, p.z);
    if (bankSupport(h) - rel > 0.3) {
      p.x = ox;
      p.z = oz;
      p.vx *= -0.1;
      p.vz *= -0.1;
      h = w.snowBankAt(ox, oz);
    }
  }
  if ((p.bankHit ?? 0) > 0) p.bankHit = (p.bankHit ?? 0) - dt * (h > 0.05 ? 0 : 1);
  const sup = bankSupport(h);
  let b = sup;
  if (p.grounded && sup > prevB) b = Math.min(sup, prevB + (p.climb ? Math.max(CLIMB_RATE, STEP_RATE * 0.35) : STEP_RATE) * dt);
  p.wade = clamp(bankSink(h) / 0.45, 0, 1);
  return b;
}

export function bankTrip(s: SimState): void {
  const p = s.player;
  const sp = Math.hypot(p.vx, p.vz);
  const h = sp > 0.3 ? Math.atan2(-p.vx, -p.vz) : p.yaw;
  p.vx *= 0.45;
  p.vz *= 0.45;
  p.stumbleX = p.stumbleZ = 0;
  s.stats.fun += 2;
  p.fall = { t: 0, sev: 0.35, phase: 0, pt: 0, lie: 0.9, up: 1.3, back: false, feet: false, roll: false, h, ct: p.crashT };
}

export function bankSki(s: SimState, w: SimWorld, dt: number, ox: number, oz: number, nx: number, nz: number): number {
  const p = s.player;
  if (!w.snowBankAt) return 0;
  const hN = w.snowBankAt(nx, nz);
  const hO = w.snowBankAt(ox, oz);
  if (hN <= 0.01 && hO <= 0.01) {
    p.wade = 0;
    return 0;
  }
  const sN = skiBankSupport(hN),
    sO = skiBankSupport(hO);
  p.wade = clamp(hN / 1.2, 0, 1);
  if (!p.grounded) return sN;
  const md = Math.hypot(nx - ox, nz - oz);
  const v = Math.hypot(p.vx, p.vy, p.vz);
  if (md > 1e-4 && v > 0.1) {
    const ux = (nx - ox) / md,
      uz = (nz - oz) / md;
    const ahead = skiBankSupport(w.snowBankAt(nx + ux * LOOK, nz + uz * LOOK)) - sO;
    if (ahead > 0.62 && v > 6.5 && !p.butt) return NaN;
    const ds = sN - sO;
    let v2 = v * v;
    if (ds > 0) v2 -= 2 * 9.81 * ds * 0.6;
    else v2 += 2 * 9.81 * -ds * 0.5;
    let nv = Math.sqrt(Math.max(0, v2));
    nv *= Math.exp(-dt * (0.3 + 0.8 * hN));
    const k = v > 1e-4 ? nv / v : 0;
    p.vx *= k;
    p.vy *= k;
    p.vz *= k;
    if (ds < 0 && nv > 5) {
      const back = skiBankSupport(w.snowBankAt(ox - ux * 0.9, oz - uz * 0.9));
      const slope = (sO - back) / 0.9;
      if (slope > 0.3) {
        p.grounded = false;
        p.airTime = 0;
        p.vy = Math.max(p.vy, Math.min(5.5, nv * Math.min(slope, 1.5) * 0.35));
        return sO;
      }
    }
  }
  return sN;
}

export function vehicleBankRide(kind: string, h: number): number {
  if (h <= 0.01) return 0;
  const k = kind === "snowmobile" ? 0.82 : kind === "snowcat" ? 0.7 : kind === "kicksled" ? 0.6 : kind === "pickup" ? 0.5 : 0.42;
  return h * k;
}

/**
 * Vehicles: extra deceleration (m/s^2) ploughing through a bank of depth h at speed |vl|.
 * Small banks (< ~0.6 m) only shave a few km/h; big ones slow you more. The speed-independent part stays well
 * under what the tyres can push on loose snow (~2.2 m/s^2), so from a standstill (or in reverse) you can always
 * crawl through with throttle: never stuck.
 */
export function vehicleBankDrag(kind: string, h: number, vl: number): number {
  if (h <= 0.03 || kind === "snowcat") return 0;
  const eff = h * Math.min(1.4, h / 0.8);
  const v = Math.abs(vl);
  if (kind === "snowmobile") return eff * (0.15 + 0.05 * v);
  if (kind === "kicksled") return eff * (0.5 + 0.4 * v);
  const k = kind === "pickup" ? 0.75 : 1;
  return k * eff * (0.7 + 0.45 * v);
}
