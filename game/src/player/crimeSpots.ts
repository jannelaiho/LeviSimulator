/**
 * Where the crime / odd-job things are (deterministic from the world data, no saving needed):
 * improvised weapons lying about (shovels by doors, terrace chairs by bars, ski poles and a lost ski at
 * lift bottoms, frozen fish at the ice-fishing camps, day-old baguettes by cafés, rubber chickens in
 * the shop's bargain bin), empty cans for the pantti, driveways that need shovelling, busking spots and
 * the shady ski fence behind the shop.
 */
import * as THREE from "three";
import type { WeaponId } from "../combat/weapons";
import { iceField } from "../sim/iceField";
import type { VenueData, World } from "../types";

export interface WeaponSpot {
  key: string;
  w: WeaponId;
  x: number;
  z: number;
  yaw: number;
  /** buying instead of taking */
  price?: number;
  /** "the bargain bin at K-Shop" */
  where?: string;
  /** respawn, game minutes */
  respawn: number;
}
export interface Spot {
  key: string;
  x: number;
  z: number;
  yaw: number;
  name: string;
}

export interface CrimeSpots {
  weapons: WeaponSpot[];
  litter: Spot[];
  driveways: Spot[];
  busk: Spot[];
  fence: Spot | null;
  /** village centre */
  cx: number;
  cz: number;
}

const RANGE = 1400;

export function crimeSpots(world: World): CrimeSpots {
  const f = world.features;
  const sp = f.spawns.find((q) => q.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 };
  const probe = new THREE.Vector3();
  let seed = 9173;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  /** push a point out of buildings; null if it ends up far away (inside a big block) */
  const free = (x: number, z: number, r = 0.5): [number, number] | null => {
    probe.set(x, 0, z);
    world.collide(probe, r);
    world.collide(probe, r);
    if (Math.hypot(probe.x - x, probe.z - z) > 3) return null;
    return [probe.x, probe.z];
  };
  const near = (v: { x: number; z: number }) => Math.hypot(v.x - sp.x, v.z - sp.z) < RANGE;
  const frame = (v: VenueData) => {
    let ox = v.door[0] - v.x,
      oz = v.door[1] - v.z;
    const l = Math.hypot(ox, oz) || 1;
    ox /= l;
    oz /= l;
    return { ox, oz, sx: -oz, sz: ox, depth: l };
  };
  const venues = f.venues.filter(near).sort((a, b) => Math.hypot(a.x - sp.x, a.z - sp.z) - Math.hypot(b.x - sp.x, b.z - sp.z));
  const weapons: WeaponSpot[] = [];
  const add = (key: string, w: WeaponId, x: number, z: number, yaw: number, respawn: number, price?: number, where?: string) => {
    const q = free(x, z);
    if (q) weapons.push({ key, w, x: q[0], z: q[1], yaw, respawn, price, where });
  };
  let shovels = 0,
    chairs = 0,
    bread = 0,
    chickens = 0;
  for (const v of venues) {
    const fr = frame(v);
    const yaw = Math.atan2(-fr.ox, -fr.oz);
    const at = (side: number, out: number): [number, number] => [v.door[0] + fr.sx * side + fr.ox * out, v.door[1] + fr.sz * side + fr.oz * out];
    if ((v.kind === "hotel" || v.kind === "shop" || v.kind === "restaurant" || v.kind === "rental") && shovels < 26) {
      shovels++;
      const [x, z] = at(1.7, 0.5);
      add(`w:shovel:${v.id}`, "shovel", x, z, yaw, 300);
    }
    if ((v.kind === "bar" || v.kind === "club") && chairs < 16) {
      chairs++;
      const [x, z] = at(-2.6, 1.6);
      add(`w:chair:${v.id}`, "chair", x, z, yaw + 0.4, 240);
    }
    if ((v.kind === "cafe" || v.kind === "restaurant") && bread < 10) {
      bread++;
      const [x, z] = at(-1.8, 0.8);
      add(`w:baguette:${v.id}`, "baguette", x, z, yaw, 180);
    }
    if (v.kind === "shop" && chickens < 6) {
      chickens++;
      const [x, z] = at(-2, 1);
      add(`w:chicken:${v.id}`, "chicken", x, z, yaw, 20, 4, `the bargain bin at ${v.name}`);
    }
  }
  for (const l of f.lifts) {
    const b = l.points[0];
    if (!b || !near({ x: b[0], z: b[1] })) continue;
    const n = l.points[1] ?? b;
    let dx = n[0] - b[0],
      dz = n[1] - b[1];
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    // poles stuck in the snowbank beside the queue, a lost ski a bit further down
    add(`w:pole:${l.id}`, "pole", b[0] - dx * 9 + dz * 5, b[1] - dz * 9 - dx * 5, Math.atan2(dx, dz), 200);
    if (rnd() < 0.6) add(`w:ski:${l.id}`, "ski", b[0] - dx * 14 - dz * 6, b[1] - dz * 14 + dx * 6, Math.atan2(dz, -dx), 300);
  }
  for (const L of iceField(f).lakes) {
    const c = L.camp;
    if (!c) continue;
    const ox = Math.sin(c.yaw),
      oz = Math.cos(c.yaw);
    weapons.push({
      key: `w:fish:${Math.round(c.x)}:${Math.round(c.z)}`,
      w: "fish",
      x: c.x + ox * 1.6 + oz * 1.1,
      z: c.z + oz * 1.6 - ox * 1.1,
      yaw: c.yaw + 1.2,
      respawn: 60,
    });
  }

  // empty cans / bottles: outside bars, clubs, the shop, a few by the hotels
  const litter: Spot[] = [];
  let li = 0;
  for (const v of venues) {
    if (litter.length > 46) break;
    const n = v.kind === "bar" || v.kind === "club" ? 3 : v.kind === "shop" || v.kind === "hotel" ? 1 : 0;
    const fr = frame(v);
    for (let i = 0; i < n; i++) {
      const side = (rnd() - 0.5) * 9,
        out = 2 + rnd() * 6;
      const q = free(v.door[0] + fr.sx * side + fr.ox * out, v.door[1] + fr.sz * side + fr.oz * out, 0.3);
      if (q && !litter.some((l) => Math.hypot(l.x - q[0], l.z - q[1]) < 2.5))
        litter.push({ key: `can:${li++}`, x: q[0], z: q[1], yaw: rnd() * 6.28, name: rnd() < 0.5 ? "can" : "bottle" });
    }
  }

  // driveways / steps to shovel: in front of hotels and a few restaurants
  const driveways: Spot[] = [];
  for (const v of venues) {
    if (driveways.length >= 14) break;
    if (v.kind !== "hotel" && v.kind !== "restaurant" && v.kind !== "cafe") continue;
    const fr = frame(v);
    const q = free(v.door[0] + fr.ox * 4.5, v.door[1] + fr.oz * 4.5, 1.2);
    if (!q) continue;
    if (driveways.some((d) => Math.hypot(d.x - q[0], d.z - q[1]) < 12)) continue;
    driveways.push({ key: `drive:${v.id}`, x: q[0], z: q[1], yaw: Math.atan2(-fr.ox, -fr.oz), name: v.name });
  }

  // busking: the street outside the three busiest bars
  const busk: Spot[] = [];
  for (const v of venues) {
    if (busk.length >= 3) break;
    if (v.kind !== "bar" && v.kind !== "club") continue;
    const fr = frame(v);
    // on the pavement by the wall, not in the street
    let q: [number, number] | null = null;
    for (const [out, side] of [
      [2.2, 3.5],
      [2.2, -3.5],
      [3.5, 4.5],
      [1.6, 5],
    ]) {
      const c = free(v.door[0] + fr.ox * out + fr.sx * side, v.door[1] + fr.oz * out + fr.sz * side, 0.8);
      if (c && !world.isOnRoad(c[0], c[1])) {
        q = c;
        break;
      }
    }
    if (!q || busk.some((b) => Math.hypot(b.x - q![0], b.z - q![1]) < 20)) continue;
    busk.push({ key: `busk:${v.id}`, x: q[0], z: q[1], yaw: Math.atan2(-fr.ox, -fr.oz), name: v.name });
  }

  // the fence: behind the shop nearest to the village (round the back, by the bins)
  let fence: Spot | null = null;
  for (const v of venues) {
    if (v.kind !== "shop") continue;
    const fr = frame(v);
    for (const back of [fr.depth + 3, fr.depth + 6, fr.depth + 10]) {
      const q = free(v.x - fr.ox * back + fr.sx * 2, v.z - fr.oz * back + fr.sz * 2, 0.6);
      if (q) {
        fence = { key: "fence", x: q[0], z: q[1], yaw: Math.atan2(fr.ox, fr.oz), name: v.name };
        break;
      }
    }
    if (fence) break;
  }
  return { weapons, litter, driveways, busk, fence, cx: sp.x, cz: sp.z };
}
