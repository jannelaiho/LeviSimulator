import * as THREE from "three";
import { hashStr } from "../seeded";
import type { World } from "../types";
import { iceField } from "../sim/iceField";
import type { DoorInfo } from "../world/townTypes";
import { heatSources } from "../world/heat";
import { hasTours, tourSites } from "../../../places/levi/content/tours/sites";
import { xcNet } from "../sim/xcTrack";
import { FIRE as SLED_FIRE, toWorld as sledAt } from "../sledhill/site";
import { CK, type ClimbShape } from "../sim/climbShape";
import pack from "../../../places/levi/loot.json" with { type: "json" };
import { CAT, WALLET_OWNERS, type LootKind, type SpotCat } from "./defs";

export interface LootSpot {
  i: number;
  cat: SpotCat;
  x: number;
  y: number;
  z: number;
  yaw: number;
  roof?: boolean;
  dead?: boolean;
}

export type PlannedSpot = Pick<LootSpot, "cat" | "x" | "z" | "yaw">;

export const MAX_SPOTS = 138;
const RANGE = 2400;

const pointIn = (x: number, z: number, poly: [number, number][]): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i],
      [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};

export const audit = { moved: 0, dead: 0 };

interface SpotCtx {
  world: World;
  f: World["features"];
  rnd: () => number;
  near: (x: number, z: number, r?: number) => boolean;
  add: (cat: SpotCat, x: number, z: number, yaw: number, cap: number) => void;
}

function addFireSpots({ f, near, add, rnd }: SpotCtx): void {
  const fires: [number, number][] = [];
  if (hasTours) {
    const t = tourSites(f);
    fires.push([t.reindeer.kota.x, t.reindeer.kota.z], [t.safari.fire[0], t.safari.fire[1]]);
  }
  const k = xcNet(f).kota;
  if (k) fires.push([k.x, k.z]);
  const q = sledAt(SLED_FIRE.s, SLED_FIRE.u);
  fires.push([q.x, q.z]);
  for (const h of heatSources()) if (h.kind === "basket" && near(h.x, h.z, 1600)) fires.push([h.x, h.z]);
  for (const [x, z] of fires) {
    const a = rnd() * 6.28;
    add("fire", x + Math.sin(a) * 2.4, z + Math.cos(a) * 2.4, a, 12);
  }
}

function addVenueSpots({ f, near, add }: SpotCtx): void {
  for (const v of f.venues) {
    if (!near(v.x, v.z)) continue;
    let ox = v.door[0] - v.x,
      oz = v.door[1] - v.z;
    const depth = Math.hypot(ox, oz) || 1;
    ox /= depth;
    oz /= depth;
    const sx = -oz,
      sz = ox;
    const yaw = Math.atan2(-ox, -oz);
    if (v.kind === "bar" || v.kind === "club") add("bar", v.x - ox * (depth + 2.5) + sx * 1.5, v.z - oz * (depth + 2.5) + sz * 1.5, yaw, 14);
    else if (v.kind === "rental") {
      add("rental", v.door[0] - sx * 3.4 + ox * 2, v.door[1] - sz * 3.4 + oz * 2, yaw, 6);
      add("rental", v.door[0] + sx * 3.6 + ox * 2.8, v.door[1] + sz * 3.6 + oz * 2.8, yaw, 6);
    } else if (v.kind === "cafe" || v.kind === "hotel" || v.kind === "shop")
      add("door", v.door[0] + sx * 3.8 + ox * 2.6, v.door[1] + sz * 3.8 + oz * 2.6, yaw, 12);
  }
}

function addLiftSpots({ f, near, add, rnd }: SpotCtx): void {
  for (const l of f.lifts) {
    const b = l.points[0],
      t = l.points[l.points.length - 1];
    if (!b || !t || !near(b[0], b[1], 3000)) continue;
    const n = l.points[1] ?? t;
    let dx = n[0] - b[0],
      dz = n[1] - b[1];
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    add("lift", b[0] - dx * 6 - dz * 4, b[1] - dz * 6 + dx * 4, Math.atan2(dx, dz), 20);
    const m = l.points[l.points.length - 2] ?? b;
    let ex = t[0] - m[0],
      ez = t[1] - m[1];
    const el = Math.hypot(ex, ez) || 1;
    ex /= el;
    ez /= el;
    if (l.points.length > 1 && rnd() < 0.7) add("top", t[0] + ex * 6 + ez * 3, t[1] + ez * 6 - ex * 3, Math.atan2(-ex, -ez), 10);
  }
}

function addLakeSpots({ f, add, rnd }: SpotCtx): void {
  for (const L of iceField(f).lakes) {
    const c = L.camp;
    if (c) {
      for (const a of [0.8, 2.6, 4.4]) add("ice", c.x + Math.sin(c.yaw + a) * 4, c.z + Math.cos(c.yaw + a) * 4, c.yaw + a, 12);
    }
  }
  for (const lk of f.lakes ?? []) {
    if (lk.kind !== "lake" || lk.area < 15000 || lk.outline.length < 3) continue;
    let cx = 0,
      cz = 0;
    for (const [x, z] of lk.outline) (cx += x), (cz += z);
    cx /= lk.outline.length;
    cz /= lk.outline.length;
    const v = lk.outline[Math.floor(rnd() * lk.outline.length)];
    const x = cx + (v[0] - cx) * 0.5,
      z = cz + (v[1] - cz) * 0.5;
    if (pointIn(x, z, lk.outline)) add("ice", x, z, rnd() * 6.28, 12);
  }
}

function addRoadSpots({ f, near, add, rnd }: SpotCtx): void {
  for (const r of f.roads) {
    if (r.kind !== "main" && r.kind !== "street") continue;
    let acc = 60 + rnd() * 100;
    for (let i = 1; i < r.points.length; i++) {
      const [ax, az] = r.points[i - 1],
        [bx, bz] = r.points[i];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-3) continue;
      acc -= L;
      if (acc > 0) continue;
      acc = 160 + rnd() * 200;
      const t = rnd() * 0.8 + 0.1,
        side = rnd() < 0.5 ? -1 : 1;
      const x = ax + (bx - ax) * t,
        z = az + (bz - az) * t;
      const px = (-(bz - az) / L) * side,
        pz = ((bx - ax) / L) * side;
      const off = r.width / 2 + 1.6;
      if (near(x, z, 2000)) add("road", x + px * off, z + pz * off, Math.atan2(bx - ax, bz - az), 18);
    }
  }
}

function addCabinSpots({ f, near, add, rnd }: SpotCtx): void {
  for (const b of f.buildings) {
    if (b.kind !== "cabin" && !b.logs) continue;
    if (b.points.length < 3 || rnd() > 0.3) continue;
    let cx = 0,
      cz = 0;
    for (const [x, z] of b.points) (cx += x), (cz += z);
    cx /= b.points.length;
    cz /= b.points.length;
    if (!near(cx, cz)) continue;
    const [ax, az] = b.points[0],
      [bx2, bz2] = b.points[1];
    const mx = (ax + bx2) / 2,
      mz = (az + bz2) / 2;
    let ox = mx - cx,
      oz = mz - cz;
    const ol = Math.hypot(ox, oz) || 1;
    ox /= ol;
    oz /= ol;
    add("cabin", mx + ox * 1.4, mz + oz * 1.4, Math.atan2(-ox, -oz), 20);
  }
}

function roofTop(world: World, x: number, z: number): number | null {
  const shapes: ClimbShape[] = [];
  const n = world.climbShapes?.(x, z, 1, shapes) ?? 0;
  let top = -Infinity;
  for (let k = 0; k < n; k++) {
    const s = shapes[k];
    if (s.ck !== CK.building || !s.poly) continue;
    const poly: [number, number][] = [];
    for (let q = 0; q + 1 < s.poly.length; q += 2) poly.push([s.poly[q], s.poly[q + 1]]);
    if (pointIn(x, z, poly)) top = Math.max(top, s.base + s.h + (s.rise ?? 0));
  }
  return Number.isFinite(top) ? top : null;
}

function addRoofSpots({ world, f, near, add, rnd }: SpotCtx): void {
  if (world.climbShapes) {
    for (const b of f.buildings) {
      if (b.height < 3 || b.height > 12 || b.points.length < 3 || rnd() > 0.12) continue;
      let cx = 0,
        cz = 0;
      for (const [x, z] of b.points) (cx += x), (cz += z);
      cx /= b.points.length;
      cz /= b.points.length;
      if (!near(cx, cz, 1300) || !pointIn(cx, cz, b.points)) continue;
      if (roofTop(world, cx, cz) !== null) add("roof", cx, cz, rnd() * 6.28, 14);
    }
  }
}

function addForestSpots({ world, f, near, add, rnd }: SpotCtx): void {
  for (const l of f.lifts) {
    if (l.points.length < 2 || rnd() > 0.6) continue;
    const a = l.points[0],
      b = l.points[l.points.length - 1];
    const t = 0.3 + rnd() * 0.4,
      side = rnd() < 0.5 ? -1 : 1;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const off = 40 + rnd() * 35;
    const x = a[0] + (b[0] - a[0]) * t + (-(b[1] - a[1]) / L) * side * off,
      z = a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / L) * side * off;
    if (!near(x, z, 3200) || world.isOnRoad(x, z) || world.pisteAt(x, z)) continue;
    add("forest", x, z, rnd() * 6.28, 16);
  }
}

function clearSpot(world: World, x: number, z: number): [number, number] | null {
  const probe = new THREE.Vector3();
  const clear = (cx: number, cz: number): boolean => {
    probe.set(cx, 0, cz);
    world.collide(probe, 0.6);
    return Math.hypot(probe.x - cx, probe.z - cz) < 0.02;
  };
  if (clear(x, z)) return [x, z];
  for (const d of [0.8, 1.6, 2.4, 3.2])
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const cx = x + Math.sin(a) * d,
        cz = z + Math.cos(a) * d;
      if (clear(cx, cz)) return [cx, cz];
    }
  return null;
}

/** Steps up from a cabin's door cover what lies this near it: metres to each side, and out from the wall. */
const STEP_HALF_M = 1.45;
const STEP_OUT_M = 2.4;
/** A door's place is this far out from its wall. */
const DOOR_OUT_M = 0.4;

/** In front of the steps, for a place that would be inside them. */
function offSteps(world: World & { doors?: readonly DoorInfo[] }, x: number, z: number): [number, number] {
  for (const d of world.doors ?? []) {
    if (d.venue || (d.kind !== "cabin" && d.kind !== "house")) continue;
    const dx = x - d.x,
      dz = z - d.z;
    const out = dx * d.nx + dz * d.nz + DOOR_OUT_M,
      side = dx * d.nz - dz * d.nx;
    if (out < 0 || out > STEP_OUT_M || Math.abs(side) > STEP_HALF_M) continue;
    return [x + d.nx * (STEP_OUT_M - out), z + d.nz * (STEP_OUT_M - out)];
  }
  return [x, z];
}

function placeSpot(world: World, i: number, { cat, x, z, yaw }: PlannedSpot): LootSpot {
  if (cat === "roof") {
    const y = roofTop(world, x, z);
    if (y === null) audit.dead++;
    return { i, cat, x, y: y ?? world.heightAt(x, z), z, yaw, roof: true, ...(y === null ? { dead: true } : {}) };
  }
  const free = clearSpot(world, ...offSteps(world, x, z));
  if (!free) audit.dead++;
  else if (free[0] !== x || free[1] !== z) audit.moved++;
  const [nx, nz] = free ?? [x, z];
  const y = world.heightAt(nx, nz) + (world.snowBankAt?.(nx, nz) ?? 0);
  return { i, cat, x: nx, y, z: nz, yaw, ...(free ? {} : { dead: true }) };
}

export function planSpots(world: World): PlannedSpot[] {
  const f = world.features;
  const sp = f.spawns.find((q) => q.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 };
  let seed = 48271;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const near = (x: number, z: number, r = RANGE) => Math.hypot(x - sp.x, z - sp.z) < r;
  const out: PlannedSpot[] = [];
  const counts: Partial<Record<SpotCat, number>> = {};
  const add = (cat: SpotCat, x: number, z: number, yaw: number, cap: number) => {
    if ((counts[cat] ?? 0) >= cap || !Number.isFinite(x + z)) return;
    counts[cat] = (counts[cat] ?? 0) + 1;
    out.push({ cat, x, z, yaw });
  };
  const c: SpotCtx = { world, f, rnd, near, add };
  addFireSpots(c);
  addVenueSpots(c);
  addLiftSpots(c);
  addLakeSpots(c);
  addRoadSpots(c);
  addCabinSpots(c);
  addRoofSpots(c);
  addForestSpots(c);
  return out;
}

/** A spot's number is its line in the pack's loot.json: friends and saves name it, so only ever add lines at the end. */
export const FIXED_SPOTS = pack.spots as readonly PlannedSpot[];

export function lootSpots(world: World, fixed = FIXED_SPOTS): LootSpot[] {
  audit.moved = audit.dead = 0;
  const plan = fixed.length ? fixed : planSpots(world);
  return plan.slice(0, MAX_SPOTS).map((q, i) => placeSpot(world, i, q));
}

export { hashStr };
const mix = (a: number, b: number, c: number): number => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ Math.imul(c + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
};

export interface Stocked {
  kind: LootKind;
  owner: number;
}

export function stock(sp: LootSpot, room: number, day: number): Stocked | null {
  if (sp.dead) return null;
  const c = CAT[sp.cat];
  if (mix(room, day, sp.i * 3 + 1) >= c.p) return null;
  let tot = 0;
  for (const [, w] of c.items) tot += w;
  let r = mix(room, day, sp.i * 3 + 2) * tot;
  let kind = c.items[0][0];
  for (const [k, w] of c.items) {
    if ((r -= w) < 0) {
      kind = k;
      break;
    }
  }
  return { kind, owner: Math.floor(mix(room, day, sp.i * 3 + 3) * WALLET_OWNERS.length) };
}
