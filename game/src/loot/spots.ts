/**
 * (loot) Where things can turn up: a fixed list of candidate spots derived from the world data only (fire sites,
 * cabins' woodpiles, the back of bars, lift huts top and bottom, the ice-fishing camps and lakes, the roadside,
 * rental shops, a few flat roofs and spots in the forest). Every client builds the same list in the same order
 * (indices are the room relay's spot ids, src/loot/net.ts), so nothing here may depend on runtime state: a spot
 * that would end up inside something is nudged with world.collide but never dropped.
 *
 * Which spots are stocked today and with what is decided per room + world day (stock()).
 */
import * as THREE from "three";
import type { World } from "../types";
import { iceField } from "../sim/iceField";
import { heatSources } from "../world/heat";
import { TOURS_ENABLED } from "../flags";
import { tourSites } from "../tours/sites";
import { xcNet } from "../sim/xcTrack";
import { XC_ENABLED } from "../flags";
import { SLEDHILL_ENABLED } from "../flags";
import { FIRE as SLED_FIRE, toWorld as sledAt } from "../sledhill/site";
import { CK, type ClimbShape } from "../sim/climbShape";
import { CAT, WALLET_OWNERS, type LootKind, type SpotCat } from "./defs";

export interface LootSpot {
  i: number;
  cat: SpotCat;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** up on a roof (hidden; the climb reward) */
  roof?: boolean;
  /** (loot) no clear room around it: never stocked (kept so every client numbers the spots the same) */
  dead?: boolean;
}

/** the relay roster carries 6 masks of 23 bits (src/loot/net.ts ROSTER_SPOTS) */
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

/** (loot) last build: spots moved clear of a wall, spots with no room at all (dead) */
export const audit = { moved: 0, dead: 0 };

export function lootSpots(world: World): LootSpot[] {
  const f = world.features;
  const sp = f.spawns.find((q) => q.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 };
  let seed = 48271;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const probe = new THREE.Vector3();
  // (loot) a spot must have room around it (CLEAR m: nothing pushes a circle that size, so you can walk up to it):
  // try it where it is, else the nearest clear point on rings around it; nothing clear within 3.2 m = a dead spot
  // (kept in the list so the indices stay the same for everyone, never stocked)
  const CLEAR = 0.6;
  const clear = (x: number, z: number): boolean => {
    probe.set(x, 0, z);
    world.collide(probe, CLEAR);
    return Math.hypot(probe.x - x, probe.z - z) < 0.02;
  };
  const nudge = (x: number, z: number): [number, number] | null => {
    if (clear(x, z)) return [x, z];
    for (const d of [0.8, 1.6, 2.4, 3.2])
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const cx = x + Math.sin(a) * d,
          cz = z + Math.cos(a) * d;
        if (clear(cx, cz)) return [cx, cz];
      }
    return null;
  };
  const near = (x: number, z: number, r = RANGE) => Math.hypot(x - sp.x, z - sp.z) < r;
  const out: LootSpot[] = [];
  audit.moved = audit.dead = 0;
  const counts: Partial<Record<SpotCat, number>> = {};
  const add = (cat: SpotCat, x: number, z: number, yaw: number, cap: number, roofY?: number) => {
    if ((counts[cat] ?? 0) >= cap || !Number.isFinite(x + z)) return;
    counts[cat] = (counts[cat] ?? 0) + 1;
    const q = roofY === undefined ? nudge(x, z) : [x, z];
    const [nx, nz] = q ?? [x, z];
    if (roofY === undefined) {
      if (!q) audit.dead++;
      else if (nx !== x || nz !== z) audit.moved++;
    }
    const y = roofY ?? world.heightAt(nx, nz) + (world.snowBankAt?.(nx, nz) ?? 0);
    out.push({ i: 0, cat, x: nx, y, z: nz, yaw, ...(roofY !== undefined ? { roof: true } : {}), ...(q ? {} : { dead: true }) });
  };

  // fire sites: the tour kota / lean-to, the XC kota, the sled hill fire, fire baskets outside venues
  const fires: [number, number][] = [];
  if (TOURS_ENABLED) {
    const t = tourSites(f);
    fires.push([t.reindeer.kota.x, t.reindeer.kota.z], [t.safari.fire[0], t.safari.fire[1]]);
  }
  if (XC_ENABLED) {
    const k = xcNet(f).kota;
    if (k) fires.push([k.x, k.z]);
  }
  if (SLEDHILL_ENABLED) {
    const q = sledAt(SLED_FIRE.s, SLED_FIRE.u);
    fires.push([q.x, q.z]);
  }
  for (const h of heatSources()) if (h.kind === "basket" && near(h.x, h.z, 1600)) fires.push([h.x, h.z]);
  for (const [x, z] of fires) {
    const a = rnd() * 6.28;
    add("fire", x + Math.sin(a) * 2.4, z + Math.cos(a) * 2.4, a, 12);
  }

  // venues: behind bars / clubs, rental shops, café / hotel / shop doors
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

  // lift huts: bottom (beside the queue) and top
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

  // ice: around the fishing camps, then out on the bigger lakes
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

  // roadside: cones and odd things along the main roads / streets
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

  // cabins: by the woodpile at a gable end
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

  // roofs: a few low buildings in the village you can climb (flat tops first, else the ridge)
  if (world.climbShapes) {
    const shapes: ClimbShape[] = [];
    for (const b of f.buildings) {
      if (b.height < 3 || b.height > 12 || b.points.length < 3 || rnd() > 0.12) continue;
      let cx = 0,
        cz = 0;
      for (const [x, z] of b.points) (cx += x), (cz += z);
      cx /= b.points.length;
      cz /= b.points.length;
      if (!near(cx, cz, 1300) || !pointIn(cx, cz, b.points)) continue;
      shapes.length = 0;
      const n = world.climbShapes(cx, cz, 1, shapes);
      let top = -Infinity;
      for (let k = 0; k < n; k++) {
        const s = shapes[k];
        if (s.ck !== CK.building || !s.poly) continue;
        const poly: [number, number][] = [];
        for (let q = 0; q + 1 < s.poly.length; q += 2) poly.push([s.poly[q], s.poly[q + 1]]);
        if (!pointIn(cx, cz, poly)) continue;
        top = Math.max(top, s.base + s.h + (s.rise ?? 0));
      }
      if (Number.isFinite(top)) add("roof", cx, cz, rnd() * 6.28, 14, top);
    }
  }

  // forest: off to the side of the lift lines, among the trees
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

  out.length = Math.min(out.length, MAX_SPOTS);
  out.forEach((q, i) => (q.i = i));
  return out;
}

// ---------------------------------------------------------------- today's stock

/** 32-bit string hash (FNV-1a) */
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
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
  /** wallet owner (WALLET_OWNERS index) */
  owner: number;
}

/** What spot `sp` holds on world day `day` in room `room` (null = nothing today). Same for every client. */
export function stock(sp: LootSpot, room: number, day: number): Stocked | null {
  if (sp.dead) return null; // (loot)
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
